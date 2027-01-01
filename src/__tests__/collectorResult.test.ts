// @vitest-environment node
import { describe, it, expect, afterEach } from "vitest";
import { Octokit } from "@octokit/rest";
import { startGithubStub, paginate, type GithubStub } from "./support/githubStub.js";
import { collectWorkflowRuns } from "../collectors/github/workflowRuns.js";
import { collectPullRequests } from "../collectors/github/pullRequests.js";
import { collectDeployments, collectDeploymentStatuses } from "../collectors/github/deployments.js";
import { collectBranchProtection } from "../collectors/github/repoMeta.js";
import { classifyError } from "../collectors/github/result.js";

const id = { owner: "o", repo: "r" };
let stub: GithubStub | undefined;

afterEach(async () => {
  await stub?.close();
  stub = undefined;
});

const client = (s: GithubStub) => new Octokit({ baseUrl: s.url, request: { retries: 0 } as never });

const RUN = {
  id: 1,
  name: "ci",
  workflow_id: 2,
  event: "push",
  status: "completed",
  conclusion: "success",
  head_sha: "abc",
  created_at: "2026-01-01T00:00:00Z",
  updated_at: "2026-01-01T00:01:00Z",
  run_attempt: 1,
};
const PR = {
  number: 1,
  title: "t",
  created_at: "2026-01-01T00:00:00Z",
  merged_at: null,
  closed_at: null,
  head: { sha: "abc" },
  labels: [],
};
const DEP = {
  id: 1,
  sha: "abc",
  ref: "main",
  environment: "production",
  created_at: "2026-01-01T00:00:00Z",
  updated_at: "2026-01-01T00:00:00Z",
  description: null,
};

/** Failure modes every collector must report as a value, never as an empty list. */
const FAILURES = [
  {
    name: "403",
    res: { status: 403, body: { message: "Forbidden" } },
    kind: "forbidden",
    reasons: ["FORBIDDEN"],
  },
  {
    name: "404",
    res: { status: 404, body: { message: "Not Found" } },
    kind: "not_found",
    reasons: [],
  },
  {
    name: "429",
    res: { status: 429, headers: { "retry-after": "1" }, body: { message: "slow down" } },
    kind: "rate_limited",
    reasons: ["RATE_LIMITED"],
  },
  {
    name: "403 with exhausted quota",
    res: { status: 403, headers: { "x-ratelimit-remaining": "0" }, body: { message: "limit" } },
    kind: "rate_limited",
    reasons: ["RATE_LIMITED"],
  },
  { name: "network", res: { dropConnection: true }, kind: "network", reasons: [] },
] as const;

const SOURCES = [
  {
    source: "workflowRuns",
    route: "GET /repos/:o/:r/actions/runs",
    okBody: { total_count: 1, workflow_runs: [RUN] },
    run: (o: Octokit) => collectWorkflowRuns(o, id),
  },
  {
    source: "pullRequests",
    route: "GET /repos/:o/:r/pulls",
    okBody: [PR],
    run: (o: Octokit) => collectPullRequests(o, id),
  },
  {
    source: "deployments",
    route: "GET /repos/:o/:r/deployments",
    okBody: [DEP],
    run: (o: Octokit) => collectDeployments(o, id),
  },
] as const;

describe.each(SOURCES)("$source collector", ({ source, route, okBody, run }) => {
  it("reports a complete source when everything arrived", async () => {
    stub = await startGithubStub({ [route]: { body: okBody } });
    const r = await run(client(stub));
    expect(r.data).toHaveLength(1);
    expect(r.collection).toMatchObject({ source, state: "complete", reasons: [], fetched: 1 });
  });

  it.each(FAILURES)("reports $name as unavailable with a closed error kind", async (f) => {
    stub = await startGithubStub({ [route]: f.res });
    const r = await run(client(stub));
    expect(r.data).toEqual([]);
    expect(r.collection.state).toBe("unavailable");
    expect(r.collection.errorKind).toBe(f.kind);
    expect(r.collection.reasons).toEqual(f.reasons);
  });
});

describe("truncation", () => {
  it("workflow runs: total_count beyond the page is partial", async () => {
    stub = await startGithubStub({
      "GET /repos/:o/:r/actions/runs": { body: { total_count: 250, workflow_runs: [RUN] } },
    });
    const r = await collectWorkflowRuns(client(stub), id);
    expect(r.collection).toMatchObject({
      state: "partial",
      truncated: true,
      reasons: ["TRUNCATED"],
      fetched: 1,
      requested: 250,
    });
    expect(r.data).toHaveLength(1);
  });

  it("pull requests: a next page is partial", async () => {
    const items = Array.from({ length: 5 }, (_, i) => ({ ...PR, number: i + 1 }));
    stub = await startGithubStub();
    const s = stub;
    s.route("GET /repos/:o/:r/pulls", (req) => paginate(items, req, s.url));
    const r = await collectPullRequests(client(s), id, 2);
    expect(r.data).toHaveLength(2);
    expect(r.collection).toMatchObject({
      state: "partial",
      truncated: true,
      reasons: ["TRUNCATED"],
    });
  });

  it("deployments: a next page is partial", async () => {
    const items = Array.from({ length: 5 }, (_, i) => ({ ...DEP, id: i + 1 }));
    stub = await startGithubStub();
    const s = stub;
    s.route("GET /repos/:o/:r/deployments", (req) => paginate(items, req, s.url));
    const r = await collectDeployments(client(s), id, 3);
    expect(r.data).toHaveLength(3);
    expect(r.collection).toMatchObject({ state: "partial", truncated: true });
  });
});

describe("deployment statuses", () => {
  const STATUS = {
    id: 9,
    state: "success",
    environment: "production",
    created_at: "2026-01-01T00:00:00Z",
  };

  it("is complete when every deployment answered", async () => {
    stub = await startGithubStub({
      "GET /repos/:o/:r/deployments/:d/statuses": { body: [STATUS] },
    });
    const r = await collectDeploymentStatuses(client(stub), id, [1, 2]);
    expect(r.data.size).toBe(2);
    expect(r.collection).toMatchObject({ source: "deployments", state: "complete", fetched: 2 });
  });

  it("keeps failed and requested statuses verbatim", async () => {
    stub = await startGithubStub({
      "GET /repos/:o/:r/deployments/:d/statuses": {
        body: [
          { ...STATUS, id: 1, state: "failure" },
          { ...STATUS, id: 2, state: "in_progress" },
        ],
      },
    });
    const r = await collectDeploymentStatuses(client(stub), id, [7]);
    expect(r.data.get(7)?.map((s) => s.state)).toEqual(["failure", "in_progress"]);
  });

  it("is partial when some deployments fail, and the gap is visible", async () => {
    stub = await startGithubStub({
      "GET /repos/:o/:r/deployments/:d/statuses": (req) =>
        req.path.includes("/deployments/2/")
          ? { status: 403, body: { message: "no" } }
          : { body: [STATUS] },
    });
    const r = await collectDeploymentStatuses(client(stub), id, [1, 2, 3]);
    expect(r.data.has(2)).toBe(false);
    expect(r.collection).toMatchObject({
      state: "partial",
      errorKind: "forbidden",
      reasons: ["FORBIDDEN"],
      fetched: 2,
      requested: 3,
    });
  });

  it("is unavailable when every deployment fails", async () => {
    stub = await startGithubStub({
      "GET /repos/:o/:r/deployments/:d/statuses": { status: 403, body: { message: "no" } },
    });
    const r = await collectDeploymentStatuses(client(stub), id, [1, 2]);
    expect(r.collection).toMatchObject({ state: "unavailable", errorKind: "forbidden" });
  });

  it("is complete and empty when there are no deployments", async () => {
    stub = await startGithubStub();
    const r = await collectDeploymentStatuses(client(stub), id, []);
    expect(r.collection.state).toBe("complete");
  });
});

describe("branch protection", () => {
  const route = "GET /repos/:o/:r/branches/:b/protection";

  it("is complete with data when readable", async () => {
    stub = await startGithubStub({
      [route]: {
        body: { required_status_checks: { strict: true }, enforce_admins: { enabled: true } },
      },
    });
    const r = await collectBranchProtection(client(stub), id);
    expect(r.data).toMatchObject({
      protected: true,
      requireStatusChecks: true,
      enforceAdmins: true,
    });
    expect(r.collection.state).toBe("complete");
  });

  it("treats 404 as a complete answer of none", async () => {
    stub = await startGithubStub({
      [route]: { status: 404, body: { message: "Branch not protected" } },
    });
    const r = await collectBranchProtection(client(stub), id);
    expect(r.data).toBeNull();
    expect(r.collection).toMatchObject({ state: "complete", reasons: [] });
  });

  it("treats 403 as partial: unknown, not none", async () => {
    stub = await startGithubStub({ [route]: { status: 403, body: { message: "Forbidden" } } });
    const r = await collectBranchProtection(client(stub), id);
    expect(r.data).toBeNull();
    expect(r.collection).toMatchObject({
      state: "partial",
      errorKind: "forbidden",
      reasons: ["FORBIDDEN"],
    });
  });

  it("reports 429 and network failures as unavailable", async () => {
    stub = await startGithubStub({
      [route]: { status: 429, headers: { "retry-after": "1" }, body: { message: "slow" } },
    });
    const limited = await collectBranchProtection(client(stub), id);
    expect(limited.collection).toMatchObject({ state: "unavailable", errorKind: "rate_limited" });
    stub.route(route, { dropConnection: true });
    const down = await collectBranchProtection(client(stub), id);
    expect(down.collection).toMatchObject({ state: "unavailable", errorKind: "network" });
  });
});

describe("classifyError", () => {
  it.each([
    [{ status: 401 }, "forbidden"],
    [{ status: 422 }, "unknown"],
    [{ status: 502 }, "network"],
    [{ name: "TimeoutError" }, "timeout"],
    [{ code: "ETIMEDOUT" }, "timeout"],
    [new Error("boom"), "network"],
    ["not an object", "network"],
    [null, "network"],
  ])("%j -> %s", (err, kind) => {
    expect(classifyError(err)).toBe(kind);
  });
});

describe("no silent swallowing", () => {
  it("collectors under src/collectors/github/ used by R1-02 have no bare catch", async () => {
    const { readFileSync } = await import("node:fs");
    for (const f of ["workflowRuns", "pullRequests", "deployments"]) {
      const src = readFileSync(new URL(`../collectors/github/${f}.ts`, import.meta.url), "utf8");
      expect(src, f).not.toMatch(/catch\s*\{/);
    }
  });
});
