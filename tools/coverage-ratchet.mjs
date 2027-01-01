// Coverage ratchet: coverage may rise, never fall.
//
//   node tools/coverage-ratchet.mjs check  [--base-baseline <file>] [--new-files <file>]
//   node tools/coverage-ratchet.mjs update
//
// Reads coverage/coverage-summary.json (vitest json-summary) and
// coverage-baseline.json. In CI the script and --base-baseline come from the
// base branch, so a PR cannot lower its own floor.
import { existsSync, readFileSync, readdirSync, statSync, writeFileSync } from "node:fs";
import { join, relative } from "node:path";

const METRICS = ["statements", "branches", "functions", "lines"];
const TOLERANCE = 0.05; // percentage points, absorbs rounding only
const NEW_FILE_LINE_FLOOR = 80;
const IGNORE_RE = /\b(v8|istanbul|c8) ignore\b/;

const round = (n) => Math.round(n * 100) / 100;

/**
 * Pure evaluation. Returns failures; empty means pass.
 * @param {{summary: any, baseline: any, baseBaseline?: any, ignoreCount: number, newFiles: string[], cwd?: string}} input
 * @returns {string[]}
 */
export function evaluate({
  summary,
  baseline,
  baseBaseline = null,
  ignoreCount,
  newFiles,
  cwd = "",
}) {
  const failures = [];
  const total = summary.total;

  for (const m of METRICS) {
    const actual = total[m].pct;
    if (actual + TOLERANCE < baseline.floors[m]) {
      failures.push(
        `coverage: ${m} is ${actual}%, below the floor of ${baseline.floors[m]}%. ` +
          "Add tests for the code you changed. Do not exclude files or add ignore comments.",
      );
    }
    if (baseBaseline && baseline.floors[m] + TOLERANCE < baseBaseline.floors[m]) {
      failures.push(
        `floor: ${m} floor was lowered from ${baseBaseline.floors[m]}% to ${baseline.floors[m]}%. ` +
          "Floors only go up; a maintainer must approve any exception.",
      );
    }
  }

  if (ignoreCount > baseline.ignoreComments) {
    failures.push(
      `ignores: ${ignoreCount} coverage-ignore comments, baseline allows ${baseline.ignoreComments}. ` +
        "Write the test instead of hiding the code.",
    );
  }
  if (baseBaseline && baseline.ignoreComments > baseBaseline.ignoreComments) {
    failures.push("ignores: the allowed ignore-comment count was raised in this PR.");
  }

  const files = Object.keys(summary).filter((k) => k !== "total").length;
  if (baseBaseline && files < baseBaseline.files * 0.9) {
    failures.push(
      `scope: only ${files} files are measured, the base measured ${baseBaseline.files}. ` +
        "Shrinking the measured set hides untested code.",
    );
  }

  for (const file of newFiles) {
    const entry = Object.entries(summary).find(([k]) => k !== "total" && relative(cwd, k) === file);
    if (entry && entry[1].lines.pct < NEW_FILE_LINE_FLOOR) {
      failures.push(
        `new file: ${file} has ${entry[1].lines.pct}% line coverage, new files need ${NEW_FILE_LINE_FLOOR}%.`,
      );
    }
  }
  return failures;
}

function* walk(dir) {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) {
      if (name !== "__tests__") {
        yield* walk(p);
      }
    } else if (/\.(ts|tsx)$/.test(name) && !/\.(test|spec)\./.test(name)) {
      yield p;
    }
  }
}

export function countIgnores(srcDir) {
  let n = 0;
  for (const f of walk(srcDir)) {
    n += readFileSync(f, "utf8")
      .split("\n")
      .filter((l) => IGNORE_RE.test(l)).length;
  }
  return n;
}

function arg(name) {
  const i = process.argv.indexOf(name);
  return i > 0 ? process.argv[i + 1] : undefined;
}

function main() {
  const cmd = process.argv[2];
  const summary = JSON.parse(readFileSync("coverage/coverage-summary.json", "utf8"));
  const ignoreCount = countIgnores("src");
  const files = Object.keys(summary).filter((k) => k !== "total").length;

  if (cmd === "update") {
    const floors = Object.fromEntries(METRICS.map((m) => [m, round(summary.total[m].pct)]));
    const baseline = {
      comment: "Coverage floors. Only tools/coverage-ratchet.mjs update should edit this.",
      floors,
      ignoreComments: ignoreCount,
      files,
    };
    writeFileSync("coverage-baseline.json", JSON.stringify(baseline, null, 2) + "\n");
    console.log("coverage-ratchet: baseline updated", JSON.stringify(floors));
    return;
  }
  if (cmd !== "check") {
    console.error("usage: coverage-ratchet.mjs check|update");
    process.exit(2);
  }
  const baseline = JSON.parse(readFileSync("coverage-baseline.json", "utf8"));
  const baseFile = arg("--base-baseline");
  const baseBaseline =
    baseFile && existsSync(baseFile) ? JSON.parse(readFileSync(baseFile, "utf8")) : null;
  if (baseFile && !baseBaseline) {
    console.log("note: no baseline on the base branch yet; skipping the lowered-floor check");
  }

  // Files added by the PR, one path per line, computed by the workflow with git.
  const newFilesPath = arg("--new-files");
  const newFiles =
    newFilesPath && existsSync(newFilesPath)
      ? readFileSync(newFilesPath, "utf8")
          .split("\n")
          .filter((f) => /^src\/.*\.tsx?$/.test(f) && !/__tests__|\.test\./.test(f))
      : [];
  const failures = evaluate({
    summary,
    baseline,
    baseBaseline,
    ignoreCount,
    newFiles,
    cwd: process.cwd(),
  });
  for (const f of failures) {
    console.error(`::error::${f}`);
  }
  if (failures.length) {
    process.exit(1);
  }
  const shown = METRICS.map((m) => `${m} ${summary.total[m].pct}%`).join(", ");
  console.log(`coverage-ratchet: ok ${shown}`);
}

if (process.argv[1] && import.meta.url === new URL(`file://${process.argv[1]}`).href) {
  main();
}
