// Protected-path policy for pull requests.
// Pure logic in evaluate(); the CLI at the bottom talks to the GitHub API.
// Runs from the base branch in CI, downloaded from the default branch, never from PR code.

/**
 * @param {{filename:string,status:string}[]} files
 * @param {string[]} labels
 * @param {object} config parsed tools/protected-paths.json
 * @returns {{failures:string[], notes:string[]}}
 */
export function evaluate(files, labels, config) {
  const has = (...names) => names.some((n) => labels.includes(n));
  const failures = [];
  const notes = [];

  for (const rule of config.rules) {
    const hit = files.filter((f) =>
      rule.paths.some((p) => f.filename === p || f.filename.startsWith(p)),
    );
    if (hit.length === 0) {
      continue;
    }
    const ok = has(rule.label, ...(rule.alsoAccepted ?? []));
    const list = hit.map((f) => f.filename).join(", ");
    if (ok) {
      notes.push(`${rule.id}: ${hit.length} protected file(s) changed, label accepted (${list})`);
    } else {
      failures.push(
        `${rule.id}: this PR changes protected file(s): ${list}. ${rule.reason} ` +
          `A maintainer must review them and apply the "${rule.label}" label.`,
      );
    }
  }

  // New snapshots record behaviour for the first time; only edits and deletions change it.
  const snaps = files.filter(
    (f) => f.filename.includes(config.snapshotPathFragment) && f.status !== "added",
  );
  if (snaps.length && !files.some((f) => f.filename === config.registerPath)) {
    failures.push(
      `snapshots: ${snaps.length} snapshot file(s) changed without a row in ${config.registerPath}. ` +
        "Every change to recorded behaviour must be explained in the behaviour-change register.",
    );
  }

  const removedTests = files.filter(
    (f) => f.status === "removed" && /\.test\.tsx?$/.test(f.filename),
  );
  if (removedTests.length && !has(config.deletedTestLabel)) {
    failures.push(
      `tests: this PR deletes test file(s): ${removedTests.map((f) => f.filename).join(", ")}. ` +
        `Deleting tests needs a maintainer-applied "${config.deletedTestLabel}" label.`,
    );
  }

  return { failures, notes };
}

/**
 * Reads the pull request this CI run is for: its changed files, and the live
 * labels, body and author (live, so a re-run sees edits made after the event).
 * Shared with pr-scope.mjs.
 */
export async function loadPullRequest() {
  const { readFileSync } = await import("node:fs");
  const event = JSON.parse(readFileSync(process.env.GITHUB_EVENT_PATH, "utf8"));
  const number = event.pull_request.number;
  const repo = process.env.GITHUB_REPOSITORY;
  const headers = {
    authorization: `Bearer ${process.env.GITHUB_TOKEN}`,
    accept: "application/vnd.github+json",
  };
  const files = [];
  for (let page = 1; ; page++) {
    const res = await fetch(
      `https://api.github.com/repos/${repo}/pulls/${number}/files?per_page=100&page=${page}`,
      { headers },
    );
    if (!res.ok) {
      throw new Error(`files API returned ${res.status}`);
    }
    const batch = await res.json();
    files.push(...batch.map((f) => ({ filename: f.filename, status: f.status })));
    if (batch.length < 100) {
      break;
    }
  }
  const live = await (
    await fetch(`https://api.github.com/repos/${repo}/pulls/${number}`, { headers })
  ).json();
  return {
    files,
    labels: live.labels.map((l) => l.name),
    body: live.body ?? "",
    author: live.user?.login ?? "",
  };
}

async function main() {
  const { readFileSync } = await import("node:fs");
  const { files, labels } = await loadPullRequest();
  const config = JSON.parse(
    readFileSync(new URL("./protected-paths.json", import.meta.url), "utf8"),
  );
  const { failures, notes } = evaluate(files, labels, config);
  for (const n of notes) {
    console.log(`note: ${n}`);
  }
  for (const f of failures) {
    console.error(`::error::${f}`);
  }
  if (failures.length) {
    process.exit(1);
  }
  console.log(
    `protected-paths: ok (${files.length} files, labels: ${labels.join(", ") || "none"})`,
  );
}

if (process.argv[1] && import.meta.url === new URL(`file://${process.argv[1]}`).href) {
  try {
    await main();
  } catch (e) {
    console.error(`::error::protected-paths failed to run: ${e.message}`);
    process.exit(1);
  }
}
