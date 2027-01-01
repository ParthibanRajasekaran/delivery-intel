// @vitest-environment node
import { describe, expect, it } from "vitest";
import { mkdtempSync, readFileSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawnSync } from "node:child_process";

const action = readFileSync(new URL("../../action.yml", import.meta.url), "utf8");
const script = action
  .split("      run: |\n")[1]
  .split("\n    - name:")[0]
  .split("\n")
  .map((line) => line.slice(8))
  .join("\n");

const report = {
  scores: { delivery: { score: 82 } },
  scorecard: { grade: "B-" },
  metrics: { deploymentFrequency: { tier: "High" } },
};

function run(output: unknown, status = 0, overrides: Record<string, string> = {}) {
  const dir = mkdtempSync(join(tmpdir(), "delivery-action-"));
  try {
    const out = join(dir, "output");
    const args = join(dir, "args");
    writeFileSync(out, "");
    writeFileSync(
      join(dir, "npx"),
      '#!/usr/bin/env bash\nprintf "%s\\n" "$@" > "$FAKE_ARGS"\nprintf "%s" "$FAKE_JSON"\nprintf "fixture diagnostic\\n" >&2\nexit "$FAKE_EXIT"\n',
      { mode: 0o700 },
    );
    const result = spawnSync("bash", ["-e", "-c", script], {
      cwd: dir,
      encoding: "utf8",
      env: {
        ...process.env,
        PATH: dir + ":" + process.env.PATH,
        DI_REPO: "fixture-org/fixture-repo",
        DI_FAIL_BELOW: "0",
        DI_FLAGS: "",
        DI_PR_COMMENT: "false",
        GITHUB_OUTPUT: out,
        FAKE_ARGS: args,
        FAKE_JSON: JSON.stringify(output),
        FAKE_EXIT: String(status),
        ...overrides,
      },
    });
    let argumentsUsed: string[] = [];
    try {
      argumentsUsed = readFileSync(args, "utf8").trim().split("\n");
    } catch {
      // Input validation may reject before invoking the CLI.
    }
    return {
      status: result.status,
      stderr: result.stderr,
      output: readFileSync(out, "utf8"),
      argumentsUsed,
    };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

describe("composite action contract", () => {
  it("pins a release and exposes the documented composite outputs", () => {
    const result = run(report);
    expect(result.status).toBe(0);
    expect(result.argumentsUsed).toContain("delivery-intel@1.8.6");
    expect(result.output).toContain("score=82\n");
    expect(result.output).toContain("grade=B-\n");
    expect(action).toContain("steps.analyze.outputs.score");
  });
  it("does not swallow CLI failure or policy exit code", () => {
    const failure = run(report, 1);
    expect(failure.status).toBe(1);
    expect(failure.stderr).toContain("fixture diagnostic");
    expect(run(report, 2).status).toBe(2);
  });
  it("rejects malformed success responses and invalid thresholds", () => {
    expect(run({}).status).not.toBe(0);
    expect(run(report, 0, { DI_FAIL_BELOW: "101" }).status).not.toBe(0);
    expect(run(report, 0, { DI_FAIL_BELOW: "90" }).status).toBe(2);
  });
  it("does not expand flag globs or execute flag text", () => {
    const result = run(report, 0, { DI_FLAGS: "--mode oss *" });
    expect(result.status).toBe(0);
    expect(result.argumentsUsed.slice(-3)).toEqual(["--mode", "oss", "*"]);
  });
});
