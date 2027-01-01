// @vitest-environment node
// ============================================================================
// CLI baseline at v1.8.6 (R0-01)
// ============================================================================
// Runs the real CLI (src/cli/index.ts via tsx) as a subprocess against a local
// GitHub/OSV stub, with every non-loopback connection blocked. Records exit
// code, channel (stdout vs stderr) and output shape for a matrix of flag
// combinations, including the `--fail-below` truth table that register row C5
// will change. A diff here needs a row in docs/behaviour-changes.md.
// ============================================================================

import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { mkdtempSync, readFileSync, rmSync, readdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { startGithubStub, type GithubStub } from "../support/githubStub";

const root = resolve(__dirname, "../../..");
const run = promisify(execFile);
const PKG_VERSION: string = JSON.parse(readFileSync(join(root, "package.json"), "utf8")).version;
/** Absolute, because the CLI runs in a temp directory where "tsx" does not resolve. */
const TSX = pathToFileURL(join(root, "node_modules/tsx/dist/loader.mjs")).href;
// eslint-disable-next-line no-control-regex -- strips terminal colour codes
const ANSI = /\u001B\[[0-9;]*m/g;

type World = "empty" | "forbidden" | "missing";

async function startWorld(world: World): Promise<GithubStub> {
  if (world === "forbidden") {
    return startGithubStub({
      "GET /*": { status: 403, body: { message: "Resource not accessible" } },
      "POST /*": { status: 403, body: { message: "Resource not accessible" } },
    });
  }
  if (world === "missing") {
    return startGithubStub({
      "GET /*": { status: 404, body: { message: "Not Found" } },
      "POST /*": { body: { results: [] } },
    });
  }
  return startGithubStub({
    "GET /repos/:o/:r/contents/*": { status: 404, body: { message: "Not Found" } },
    "GET /repos/:o/:r/branches/*": { status: 404, body: { message: "Not Found" } },
    "GET /repos/:o/:r/actions/runs": { body: { total_count: 0, workflow_runs: [] } },
    "GET /repos/:o/:r/*": { body: [] },
    "GET /repos/:o/:r": { body: { full_name: "o/r", default_branch: "main" } },
    "POST /*": { body: { results: [] } },
  });
}

interface Outcome {
  exit: number;
  stdout: string;
  stderr: string;
  files: string[];
}

async function runCli(args: string[], world: World, env: Record<string, string> = {}) {
  const stub = await startWorld(world);
  const cwd = mkdtempSync(join(tmpdir(), "cli-baseline-"));
  try {
    const { stdout, stderr } = await run(
      process.execPath,
      [
        "--require",
        join(root, "tools/egress-guard.cjs"),
        "--import",
        TSX,
        "--import",
        join(root, "tools/stub-fetch.mjs"),
        join(root, "src/cli/index.ts"),
        ...args,
      ],
      {
        cwd,
        timeout: 60_000,
        env: {
          PATH: dirname(process.execPath),
          HOME: cwd,
          NODE_ENV: "test",
          DELIVERY_INTEL_STUB_URL: stub.url,
          GITHUB_TOKEN: "stub-token",
          ...env,
        },
      },
    );
    return { exit: 0, stdout, stderr, files: readdirSync(cwd) } satisfies Outcome;
  } catch (e) {
    const x = e as { code?: number; stdout?: string; stderr?: string };
    return {
      exit: typeof x.code === "number" ? x.code : -1,
      stdout: x.stdout ?? "",
      stderr: x.stderr ?? "",
      files: readdirSync(cwd),
    } satisfies Outcome;
  } finally {
    await stub.close();
    rmSync(cwd, { recursive: true, force: true });
  }
}

/** Reduce an outcome to the stable, reviewable facts. */
function summarize(o: Outcome) {
  let shape: unknown;
  try {
    const j = JSON.parse(o.stdout);
    shape = {
      kind: "json",
      schemaVersion: j.schemaVersion ?? null,
      topLevelKeys: Object.keys(j).sort(),
      score: j.scores?.delivery?.score ?? j.overallScore ?? null,
    };
  } catch {
    const first = o.stdout
      .replace(ANSI, "")
      .split("\n")
      .map((l) => l.trim())
      .find(Boolean);
    shape = {
      kind: o.stdout.trim() ? "text" : "empty",
      firstLine: first ? first.split(PKG_VERSION).join("<version>") : null,
    };
  }
  const errLine = o.stderr
    .replace(ANSI, "")
    .split("\n")
    .map((l) => l.trim())
    .find(Boolean);
  return {
    exit: o.exit,
    stdout: shape,
    stderrFirstLine: errLine
      ? errLine.replace(/\d{4}-\d\d-\d\dT[\d:.]+Z/g, "<time>").replace(/ in \d+ms/g, " in <n>ms")
      : null,
    files: o.files,
  };
}

const MATRIX: Array<{ id: string; args: string[]; world: World }> = [
  { id: "help", args: ["--help"], world: "empty" },
  { id: "no-args", args: [], world: "empty" },
  { id: "version", args: ["--version"], world: "empty" },
  { id: "invalid-slug", args: ["not-a-repo", "--v2", "--json"], world: "empty" },
  { id: "unknown-flag", args: ["o/r", "--v2", "--json", "--frobnicate"], world: "empty" },
  { id: "v2-json", args: ["o/r", "--v2", "--json", "--no-spinner"], world: "empty" },
  {
    id: "v2-fail-below-high",
    args: ["o/r", "--v2", "--json", "--fail-below", "90"],
    world: "empty",
  },
  {
    id: "v2-fail-below-low",
    args: ["o/r", "--v2", "--json", "--fail-below", "10"],
    world: "empty",
  },
  {
    id: "v2-block",
    args: ["o/r", "--v2", "--json", "--block", "--fail-below", "10"],
    world: "empty",
  },
  { id: "v2-pr-comment", args: ["o/r", "--v2", "--json", "--pr-comment"], world: "empty" },
  { id: "classic-json", args: ["o/r", "--json"], world: "empty" },
  { id: "classic-fail-below-high", args: ["o/r", "--json", "--fail-below", "90"], world: "empty" },
  { id: "v2-all-forbidden", args: ["o/r", "--v2", "--json"], world: "forbidden" },
  { id: "classic-all-forbidden", args: ["o/r", "--json"], world: "forbidden" },
  { id: "v2-repo-missing", args: ["o/r", "--v2", "--json"], world: "missing" },
];

describe("CLI baseline at v1.8.6", () => {
  const results = new Map<string, ReturnType<typeof summarize>>();

  beforeAll(async () => {
    // A few at a time: each run is a full Node process, and saturating the CPU
    // starves other suites (flaky timeouts), which the flaky policy forbids.
    const queue = [...MATRIX];
    const worker = async () => {
      for (let m = queue.shift(); m; m = queue.shift()) {
        results.set(m.id, summarize(await runCli(m.args, m.world)));
      }
    };
    await Promise.all([worker(), worker(), worker()]);
  }, 240_000);

  afterAll(() => results.clear());

  for (const m of MATRIX) {
    it(`${m.id}: ${m.args.join(" ") || "(no arguments)"} [${m.world}]`, () => {
      expect(results.get(m.id)).toMatchSnapshot();
    });
  }

  it("harness sanity: help and a healthy v2 run really executed", () => {
    expect(results.get("help")?.exit).toBe(0);
    expect(results.get("help")?.stdout).toMatchObject({ kind: "text" });
    expect(results.get("v2-json")?.stdout).toMatchObject({ kind: "json", schemaVersion: 2 });
    // No run may have died in module loading.
    for (const [id, r] of results) {
      expect(r.stderrFirstLine ?? "", id).not.toMatch(/ERR_MODULE_NOT_FOUND|node:internal/);
    }
  });

  it("never leaves the machine (egress guard would have failed the run)", () => {
    for (const r of results.values()) {
      expect(r.stderrFirstLine ?? "").not.toMatch(/egress-guard/);
    }
  });
});
