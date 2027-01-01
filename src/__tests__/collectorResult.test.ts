// @vitest-environment node
import { describe, it, expect, afterEach } from "vitest";
import { readFileSync, readdirSync } from "node:fs";
import { Octokit } from "@octokit/rest";
import { startGithubStub, paginate, type GithubStub } from "./support/githubStub.js";
import { collectWorkflowRuns } from "../collectors/github/workflowRuns.js";
import { collectPullRequests } from "../collectors/github/pullRequests.js";
import { collectDeployments, collectDeploymentStatuses } from "../collectors/github/deployments.js";
import { collectBranchProtection, collectContributors } from "../collectors/github/repoMeta.js";
import { collectCommits } from "../collectors/github/commits.js";
import { collectReleases } from "../collectors/github/releases.js";
import { collectIssues } from "../collectors/github/issues.js";
import { collectManifestFiles } from "../collectors/github/contents.js";
import type { CollectorResult } from "../domain/collection.js";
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

const COMMIT = {
  sha: "abc",
  commit: { message: "m", committer: { date: "2026-01-01T00:00:00Z" }, author: null },
};
const RELEASE = {
  id: 1,
  tag_name: "v1",
  name: "v1",
  created_at: "2026-01-01T00:00:00Z",
  published_at: "2026-01-01T00:00:00Z",
  prerelease: false,
  draft: false,
};
const ISSUE = {
  number: 1,
  title: "t",
  labels: ["bug"],
  state: "closed",
  created_at: "2026-01-01T00:00:00Z",
  closed_at: "2026-01-02T00:00:00Z",
};
const CONTRIB = { login: "x", contributions: 3 };

/** Failure modes every collector must report as a value, never as an empty list. */
const FAILURES = [
  {
    name: "403",
    res: { status: 403, body: { message: "no" } },
    kind: "forbidden",
    reasons: ["FORBIDDEN"],
  },
  { name: "404", res: { status: 404, body: { message: "nf" } }, kind: "not_found", reasons: [] },
  {
    name: "429",
    res: { status: 429, headers: { "retry-after": "1" }, body: { message: "slow" } },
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

type Run = (o: Octokit, perPage?: number) => Promise<CollectorResult<unknown[]>>;

/** Every list collector: where it reads, what a good page looks like, and how it paginates. */
const SOURCES: { source: string; route: string; okBody: unknown; item?: unknown; run: Run }[] = [
  {
    source: "workflowRuns",
    route: "GET /repos/:o/:r/actions/runs",
    okBody: { total_count: 1, workflow_runs: [RUN] },
    run: (o) => collectWorkflowRuns(o, id),
  },
  {
    source: "pullRequests",
    route: "GET /repos/:o/:r/pulls",
    okBody: [PR],
    item: PR,
    run: (o, n) => collectPullRequests(o, id, n),
  },
  {
    source: "deployments",
    route: "GET /repos/:o/:r/deployments",
    okBody: [DEP],
    item: DEP,
    run: (o, n) => collectDeployments(o, id, n),
  },
  {
    source: "commits",
    route: "GET /repos/:o/:r/commits",
    okBody: [COMMIT],
    item: COMMIT,
    run: (o, n) => collectCommits(o, id, n),
  },
  {
    source: "releases",
    route: "GET /repos/:o/:r/releases",
    okBody: [RELEASE],
    item: RELEASE,
    run: (o, n) => collectReleases(o, id, n),
  },
  {
    source: "issues",
    route: "GET /repos/:o/:r/issues",
    okBody: [ISSUE],
    item: ISSUE,
    run: (o, n) => collectIssues(o, id, n),
  },
  {
    source: "contributors",
    route: "GET /repos/:o/:r/contributors",
    okBody: [CONTRIB],
    run: (o) => collectContributors(o, id),
  },
];

describe.each(SOURCES)("$source collector", ({ source, route, okBody, item, run }) => {
  it("is complete when everything arrived", async () => {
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

  it.runIf(item !== undefined && source !== "contributors")(
    "is partial and truncated when another page exists",
    async () => {
      const s = (stub = await startGithubStub());
      s.route(route, (req) =>
        paginate(
          Array.from({ length: 5 }, () => item),
          req,
          s.url,
        ),
      );
      const r = await run(client(s), 2);
      expect(r.data).toHaveLength(2);
      expect(r.collection).toMatchObject({
        state: "partial",
        truncated: true,
        reasons: ["TRUNCATED"],
      });
    },
  );
});

describe("workflow runs truncation", () => {
  it("total_count beyond the page is partial", async () => {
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

describe("contributors", () => {
  it("treats a 204 empty repository as complete with no contributors", async () => {
    stub = await startGithubStub({ "GET /repos/:o/:r/contributors": { status: 204 } });
    const r = await collectContributors(client(stub), id);
    expect(r.data).toEqual([]);
    expect(r.collection.state).toBe("complete");
  });
});

describe("issues", () => {
  it("drops pull requests from the issues endpoint", async () => {
    stub = await startGithubStub({
      "GET /repos/:o/:r/issues": { body: [ISSUE, { ...ISSUE, number: 2, pull_request: {} }] },
    });
    const r = await collectIssues(client(stub), id);
    expect(r.data.map((i) => i.number)).toEqual([1]);
  });
});

describe("manifest files", () => {
  const file = (text: string) => ({ body: { content: Buffer.from(text).toString("base64") } });

  it("treats missing files as normal: complete, with only the found files", async () => {
    stub = await startGithubStub({
      "GET /repos/:o/:r/contents/package.json": file('{"name":"x"}'),
    });
    const r = await collectManifestFiles(client(stub), id);
    expect([...r.data.keys()]).toEqual(["package.json"]);
    expect(r.collection).toMatchObject({ source: "manifests", state: "complete", fetched: 1 });
  });

  it("is partial when some reads fail for a reason other than absence", async () => {
    stub = await startGithubStub({
      "GET /repos/:o/:r/contents/package.json": file("{}"),
      "GET /repos/:o/:r/contents/go.mod": { status: 403, body: { message: "no" } },
    });
    const r = await collectManifestFiles(client(stub), id);
    expect(r.data.has("package.json")).toBe(true);
    expect(r.collection).toMatchObject({
      state: "partial",
      errorKind: "forbidden",
      reasons: ["FORBIDDEN"],
    });
    expect(r.collection.fetched).toBeLessThan(r.collection.requested ?? 0);
  });

  it("is unavailable when every read is rate limited", async () => {
    stub = await startGithubStub({
      "GET /repos/:o/:r/contents/*": {
        status: 429,
        headers: { "retry-after": "1" },
        body: { message: "slow" },
      },
    });
    const r = await collectManifestFiles(client(stub), id);
    expect(r.data.size).toBe(0);
    expect(r.collection).toMatchObject({ state: "unavailable", errorKind: "rate_limited" });
  });
});

describe("no silent swallowing", () => {
  it("no GitHub collector has a bare catch block", () => {
    const dir = new URL("../collectors/github/", import.meta.url);
    for (const f of readdirSync(dir).filter((n) => n.endsWith(".ts"))) {
      expect(readFileSync(new URL(f, dir), "utf8"), f).not.toMatch(/catch\s*\{/);
    }
  });
});
