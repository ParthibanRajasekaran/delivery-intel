// @vitest-environment node
import { describe, it, expect, afterEach } from "vitest";
import { readFileSync, readdirSync } from "node:fs";
import { Octokit } from "@octokit/rest";
import { startGithubStub, paginate, type GithubStub } from "./support/githubStub.js";
import { collectCommits } from "../collectors/github/commits.js";
import { collectReleases } from "../collectors/github/releases.js";
import { collectIssues } from "../collectors/github/issues.js";
import { collectContributors } from "../collectors/github/repoMeta.js";
import { collectManifestFiles } from "../collectors/github/contents.js";

const id = { owner: "o", repo: "r" };
let stub: GithubStub | undefined;

afterEach(async () => {
  await stub?.close();
  stub = undefined;
});

const client = (s: GithubStub) => new Octokit({ baseUrl: s.url, request: { retries: 0 } as never });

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
  { name: "network", res: { dropConnection: true }, kind: "network", reasons: [] },
] as const;

const SOURCES = [
  {
    source: "commits",
    route: "GET /repos/:o/:r/commits",
    item: COMMIT,
    run: (o: Octokit, n?: number) => collectCommits(o, id, n),
  },
  {
    source: "releases",
    route: "GET /repos/:o/:r/releases",
    item: RELEASE,
    run: (o: Octokit, n?: number) => collectReleases(o, id, n),
  },
  {
    source: "issues",
    route: "GET /repos/:o/:r/issues",
    item: ISSUE,
    run: (o: Octokit, n?: number) => collectIssues(o, id, n),
  },
  {
    source: "contributors",
    route: "GET /repos/:o/:r/contributors",
    item: CONTRIB,
    run: (o: Octokit) => collectContributors(o, id),
  },
] as const;

describe.each(SOURCES)("$source collector", ({ source, route, item, run }) => {
  it("is complete when everything arrived", async () => {
    stub = await startGithubStub({ [route]: { body: [item] } });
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

  it("is partial and truncated when another page exists", async () => {
    const items = Array.from({ length: 5 }, () => item);
    stub = await startGithubStub();
    const s = stub;
    s.route(route, (req) => paginate(items, req, s.url));
    const r = await run(client(s), 2);
    // The contributors collector always asks for 100, so it sees everything.
    if (source === "contributors") {
      expect(r.collection.state).toBe("complete");
      return;
    }
    expect(r.data).toHaveLength(2);
    expect(r.collection).toMatchObject({
      state: "partial",
      truncated: true,
      reasons: ["TRUNCATED"],
    });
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
