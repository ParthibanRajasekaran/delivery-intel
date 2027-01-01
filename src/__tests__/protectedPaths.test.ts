// @vitest-environment node
import { describe, it, expect } from "vitest";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { startGithubStub } from "./support/githubStub.js";
import { evaluate } from "../../tools/protected-paths.mjs";

const config = JSON.parse(
  readFileSync(resolve(__dirname, "../../tools/protected-paths.json"), "utf8"),
);
const f = (filename: string, status = "modified") => ({ filename, status });
const run = (files: ReturnType<typeof f>[], labels: string[] = []) =>
  evaluate(files, labels, config) as { failures: string[]; notes: string[] };

describe("protected paths policy", () => {
  it("allows an ordinary source change with no label", () => {
    expect(run([f("src/metrics/x.ts")]).failures).toEqual([]);
  });

  it.each([
    ".github/workflows/ci.yml",
    "eslint.config.mjs",
    ".dependency-cruiser.cjs",
    "tools/protected-paths.json",
    "AGENTS.md",
    "src/__tests__/contracts/repoOutput.test.ts",
    "vitest.config.ts",
  ])("requires protected-change for %s", (file) => {
    expect(run([f(file)]).failures).toHaveLength(1);
    expect(run([f(file)], ["protected-change"]).failures).toEqual([]);
  });

  it("requires a dependency label for package.json and accepts dependabot's label", () => {
    expect(run([f("package.json")]).failures).toHaveLength(1);
    expect(run([f("package-lock.json")], ["dependencies"]).failures).toEqual([]);
    expect(run([f("package.json")], ["dependency-change"]).failures).toEqual([]);
  });

  it("does not let the wrong label satisfy a rule", () => {
    expect(run([f("package.json")], ["protected-change"]).failures).toHaveLength(1);
  });

  it("requires a register row when snapshots change, even with a label", () => {
    const snap = f("src/__tests__/baseline/__snapshots__/a.snap");
    expect(run([snap], ["protected-change"]).failures).toHaveLength(1);
    expect(run([snap, f("docs/behaviour-changes.md")]).failures).toEqual([]);
  });

  it("does not require a register row for a newly added snapshot", () => {
    expect(run([f("src/__tests__/x/__snapshots__/new.snap", "added")]).failures).toEqual([]);
  });

  it("requires a label to delete a test file", () => {
    const gone = f("src/__tests__/foo.test.ts", "removed");
    expect(run([gone]).failures).toHaveLength(1);
    expect(run([gone], ["protected-change"]).failures).toEqual([]);
  });

  it("reports every violated rule", () => {
    const r = run([f(".github/workflows/x.yml"), f("package.json")]);
    expect(r.failures).toHaveLength(2);
  });
});

describe("protected-paths CLI against a stubbed GitHub API", () => {
  const script = resolve(__dirname, "../../tools/protected-paths.mjs");
  const preload = resolve(__dirname, "../../tools/stub-fetch.mjs");

  async function runCli(files: string[], labels: string[]) {
    const stub = await startGithubStub({
      "GET /repos/o/r/pulls/5/files": (req) => {
        const page = Number(req.query.get("page") ?? 1);
        return {
          body: page === 1 ? files.map((filename) => ({ filename, status: "modified" })) : [],
        };
      },
      "GET /repos/o/r/pulls/5": { body: { labels: labels.map((name) => ({ name })) } },
    });
    const dir = mkdtempSync(join(tmpdir(), "pp-"));
    const eventPath = join(dir, "event.json");
    writeFileSync(eventPath, JSON.stringify({ pull_request: { number: 5 } }));
    try {
      await promisify(execFile)(process.execPath, ["--import", preload, script], {
        env: {
          ...process.env,
          DELIVERY_INTEL_STUB_URL: stub.url,
          GITHUB_EVENT_PATH: eventPath,
          GITHUB_REPOSITORY: "o/r",
          GITHUB_TOKEN: "t",
        },
      });
      return 0;
    } catch (e) {
      return (e as { code: number }).code;
    } finally {
      await stub.close();
      rmSync(dir, { recursive: true, force: true });
    }
  }

  it("passes an ordinary PR", async () => {
    expect(await runCli(["src/a.ts"], [])).toBe(0);
  });

  it("fails a workflow change without the label and passes with it", async () => {
    expect(await runCli([".github/workflows/ci.yml"], [])).toBe(1);
    expect(await runCli([".github/workflows/ci.yml"], ["protected-change"])).toBe(0);
  });
});
