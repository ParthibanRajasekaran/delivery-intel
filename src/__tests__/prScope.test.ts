// @vitest-environment node
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { classify, declaredLabels, evaluate } from "../../tools/pr-scope.mjs";

const root = resolve(__dirname, "../..");
const config = JSON.parse(readFileSync(resolve(root, "tools/pr-scope.json"), "utf8"));
const f = (filename: string, status = "modified") => ({ filename, status });
const label = (id: string) => config.areas.find((a: { id: string }) => a.id === id).label as string;
const body = (...ids: string[]) => ids.map((id) => `- [x] ${label(id)}`).join("\n");

type Result = { failures: string[]; notes: string[]; detected: string[] };
const run = (
  files: ReturnType<typeof f>[],
  prBody: string,
  labels: string[] = [],
  author = "person",
) => evaluate({ files, labels, body: prBody, author }, config) as Result;

describe("pr scope policy", () => {
  it("classifies files by first matching area", () => {
    expect(classify("src/metrics/a.ts", config)?.id).toBe("measurement");
    expect(classify("src/cli/index.ts", config)?.id).toBe("output");
    expect(classify(".github/workflows/ci.yml", config)?.id).toBe("tooling");
    expect(classify("docs/glossary.md", config)?.id).toBe("docs");
    expect(classify("unknown/file.txt", config)).toBeNull();
  });

  it("reads only ticked boxes", () => {
    expect(declaredLabels("- [x] A\n- [ ] B\n* [X] C")).toEqual(["a", "c"]);
  });

  it("fails a description that declares nothing", () => {
    const r = run([f("docs/x.md")], "just words");
    expect(r.failures[0]).toContain("does not declare a scope");
  });

  it("passes when the declaration matches and a test travels with the code", () => {
    const files = [f("src/metrics/a.ts"), f("src/__tests__/a.test.ts")];
    expect(run(files, body("measurement")).failures).toEqual([]);
  });

  it("catches an agent that under-reports what it touched", () => {
    const files = [
      f("src/metrics/a.ts"),
      f(".github/workflows/ci.yml"),
      f("src/__tests__/a.test.ts"),
    ];
    const r = run(files, body("measurement"));
    expect(r.failures).toHaveLength(1);
    expect(r.failures[0]).toContain("tooling");
  });

  it("requires a test change for code areas unless a maintainer exempts it", () => {
    const files = [f("src/collectors/github/x.ts")];
    expect(run(files, body("collection")).failures[0]).toContain("no test file");
    expect(run(files, body("collection"), ["tests-exempt"]).failures).toEqual([]);
  });

  it("does not count a deleted test as a test change", () => {
    const files = [f("src/scoring/a.ts"), f("src/__tests__/a.test.ts", "removed")];
    expect(run(files, body("measurement")).failures[0]).toContain("no test file");
  });

  it("needs no declaration for docs or tests alone, but still for tooling", () => {
    expect(run([f("docs/a.md")], body("tooling")).failures).toEqual([]);
    expect(
      run([f("docs/a.md")], "- [x] No code change (description or issue text only)").failures,
    ).toEqual([]);
  });

  it("does not ask bots for a description", () => {
    const r = run([f("package-lock.json")], "", [], "dependabot[bot]");
    expect(r.failures).toEqual([]);
    expect(r.detected).toEqual(["dependencies"]);
  });

  it("asks people for a description even on dependency changes", () => {
    expect(run([f("package.json")], "").failures).toHaveLength(1);
  });

  it("lists every declarable area in the pull request template", () => {
    const template = readFileSync(resolve(root, ".github/PULL_REQUEST_TEMPLATE.md"), "utf8");
    for (const a of config.areas.filter((x: { declare: boolean }) => x.declare)) {
      expect(template).toContain(`- [ ] ${a.label}`);
    }
  });
});
