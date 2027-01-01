// @vitest-environment node
import { describe, it, expect, afterEach } from "vitest";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { resolve } from "node:path";
import { Octokit } from "@octokit/rest";
import { startGithubStub, paginate, type GithubStub } from "./support/githubStub.js";

const run = promisify(execFile);
const root = resolve(__dirname, "../..");
let stub: GithubStub | undefined;

afterEach(async () => {
  await stub?.close();
  stub = undefined;
});

const client = (s: GithubStub) => new Octokit({ baseUrl: s.url, request: { retries: 0 } as never });

describe("github stub", () => {
  it("serves a route and counts requests", async () => {
    stub = await startGithubStub({
      "GET /repos/:o/:r/releases": { body: [{ id: 1 }] },
    });
    const { data } = await client(stub).repos.listReleases({ owner: "a", repo: "b" });
    expect(data).toEqual([{ id: 1 }]);
    expect(stub.count("GET /repos/:o/:r/releases")).toBe(1);
    expect(stub.requests).toHaveLength(1);
  });

  it("paginates with Link headers that Octokit follows", async () => {
    const items = Array.from({ length: 5 }, (_, i) => ({ id: i }));
    stub = await startGithubStub();
    const s = stub;
    s.route("GET /repos/:o/:r/deployments", (req) => {
      const p = paginate(items, req, s.url);
      return { body: p.body, headers: p.headers };
    });
    const all = await client(s).paginate(client(s).repos.listDeployments, {
      owner: "a",
      repo: "b",
      per_page: 2,
    });
    expect(all).toHaveLength(5);
    expect(s.count("GET /repos/:o/:r/deployments")).toBe(3);
  });

  it("returns injected statuses and rate-limit headers", async () => {
    stub = await startGithubStub({
      "GET /repos/:o/:r/commits": {
        status: 403,
        headers: { "x-ratelimit-remaining": "0" },
        body: { message: "rate limited" },
      },
    });
    await expect(client(stub).repos.listCommits({ owner: "a", repo: "b" })).rejects.toMatchObject({
      status: 403,
      response: { headers: { "x-ratelimit-remaining": "0" } },
    });
  });

  it("varies by call number", async () => {
    stub = await startGithubStub({
      "GET /repos/:o/:r/releases": (_r, n) => (n === 1 ? { status: 500 } : { body: [] }),
    });
    const c = client(stub);
    await expect(c.repos.listReleases({ owner: "a", repo: "b" })).rejects.toMatchObject({
      status: 500,
    });
    const { data } = await c.repos.listReleases({ owner: "a", repo: "b" });
    expect(data).toEqual([]);
  });

  it("answers GraphQL on /graphql", async () => {
    stub = await startGithubStub({
      "POST /graphql": { body: { data: { viewer: { login: "x" } } } },
    });
    const res = await client(stub).graphql("query { viewer { login } }");
    expect(res).toEqual({ viewer: { login: "x" } });
  });

  it("applies latency", async () => {
    stub = await startGithubStub({ "GET /zen": { latencyMs: 60, body: "ok" } });
    const t = Date.now();
    await fetch(`${stub.url}/zen`);
    expect(Date.now() - t).toBeGreaterThanOrEqual(50);
  });

  it("records unmatched requests and answers 404", async () => {
    stub = await startGithubStub();
    const res = await fetch(`${stub.url}/nope`);
    expect(res.status).toBe(404);
    expect(stub.requests[0].matched).toBe(false);
  });
});

describe("preloads", () => {
  it("stub-fetch redirects GitHub and OSV hosts to the stub", async () => {
    stub = await startGithubStub({
      "GET /repos/x/y": { body: { via: "stub" } },
      "POST /v1/query": { body: { vulns: [] } },
    });
    const script =
      "Promise.all([fetch('https://api.github.com/repos/x/y').then(r=>r.json())," +
      "fetch('https://api.osv.dev/v1/query',{method:'POST',body:'{}'}).then(r=>r.json())])" +
      ".then(r=>console.log(JSON.stringify(r)))";
    const { stdout } = await run(
      process.execPath,
      ["--import", resolve(root, "tools/stub-fetch.mjs"), "-e", script],
      { env: { ...process.env, DELIVERY_INTEL_STUB_URL: stub.url } },
    );
    expect(JSON.parse(stdout)).toEqual([{ via: "stub" }, { vulns: [] }]);
    expect(stub.requests.every((r) => r.matched)).toBe(true);
  });

  it("egress-guard blocks non-loopback connections and allows loopback", async () => {
    stub = await startGithubStub({ "GET /ok": { body: { ok: true } } });
    const script =
      `fetch('https://example.com').then(()=>console.log('LEAK'),()=>console.log('BLOCKED'))` +
      `.then(()=>fetch('${stub.url}/ok')).then(r=>r.json()).then(j=>console.log(JSON.stringify(j)))`;
    const { stdout } = await run(
      process.execPath,
      ["--require", resolve(root, "tools/egress-guard.cjs"), "-e", script],
      { timeout: 20000 },
    );
    expect(stdout).toContain("BLOCKED");
    expect(stdout).not.toContain("LEAK");
    expect(stdout).toContain('{"ok":true}');
  });
});
