// Scope policy for pull requests.
// Pure logic in evaluate(); the CLI at the bottom talks to the GitHub API.
// Runs from the base branch in CI, downloaded from the default branch, never from PR code.
//
// Every PR declares its scope by ticking boxes in its description. The gate
// then checks the declaration against the files the PR really changes, and
// enforces what each area owes (code changes travel with a test change).

const isTest = (name, config) => config.testPaths.some((p) => name.startsWith(p));

/** First matching area wins, so order in the JSON matters. */
export function classify(filename, config) {
  return (
    config.areas.find((a) => a.paths.some((p) => filename === p || filename.startsWith(p))) ?? null
  );
}

/** Labels of the boxes ticked under the description, lower-cased. */
export function declaredLabels(body) {
  const ticked = [];
  for (const line of String(body ?? "").split(/\r?\n/)) {
    const m = /^\s*[-*]\s+\[[xX]\]\s+(.+?)\s*$/.exec(line);
    if (m) {
      ticked.push(m[1].toLowerCase());
    }
  }
  return ticked;
}

/**
 * @param {{files:{filename:string,status:string}[], labels:string[], body:string, author:string}} pr
 * @param {object} config parsed tools/pr-scope.json
 * @returns {{failures:string[], notes:string[], detected:string[]}}
 */
export function evaluate(pr, config) {
  const failures = [];
  const notes = [];
  const touched = new Map();
  for (const f of pr.files) {
    const area = classify(f.filename, config);
    if (area) {
      touched.set(area.id, [...(touched.get(area.id) ?? []), f]);
    }
  }
  const detected = config.areas.filter((a) => touched.has(a.id));

  const isBot = /\[bot\]$/.test(pr.author ?? "");
  const ticked = declaredLabels(pr.body);
  const declared = config.areas.filter((a) => ticked.includes(a.label.toLowerCase()));
  const declaredAny = declared.length > 0 || ticked.some((t) => t.startsWith("no code change"));

  if (!isBot) {
    if (!declaredAny) {
      failures.push(
        'scope: the description does not declare a scope. Tick at least one box under "Scope" ' +
          "in the pull request template.",
      );
    } else {
      const missing = detected.filter((a) => a.declare && !declared.includes(a));
      for (const a of missing) {
        failures.push(
          `scope: this PR changes ${a.id} files (${touched
            .get(a.id)
            .map((f) => f.filename)
            .slice(0, 3)
            .join(", ")}) but the description does not tick "${a.label}".`,
        );
      }
      for (const a of declared.filter((d) => d.declare && !touched.has(d.id))) {
        notes.push(`scope: "${a.label}" is ticked but no such file changed`);
      }
    }
  }

  const exempt = pr.labels.includes(config.exemptLabel);
  const testChanged = pr.files.some((f) => f.status !== "removed" && isTest(f.filename, config));
  for (const a of detected.filter((d) => d.needsTests)) {
    if (testChanged) {
      continue;
    }
    if (exempt) {
      notes.push(`tests: ${a.id} changed without a test, "${config.exemptLabel}" label accepted`);
    } else {
      failures.push(
        `tests: this PR changes ${a.id} files but no test file. Change behaviour and tests ` +
          `together. If no test can apply (for example a pure reformat), a maintainer can ` +
          `apply the "${config.exemptLabel}" label.`,
      );
    }
  }

  return { failures, notes, detected: detected.map((a) => a.id) };
}

async function main() {
  const { readFileSync, appendFileSync } = await import("node:fs");
  const event = JSON.parse(readFileSync(process.env.GITHUB_EVENT_PATH, "utf8"));
  const pr = event.pull_request;
  const repo = process.env.GITHUB_REPOSITORY;
  const headers = {
    authorization: `Bearer ${process.env.GITHUB_TOKEN}`,
    accept: "application/vnd.github+json",
  };
  const files = [];
  for (let page = 1; ; page++) {
    const res = await fetch(
      `https://api.github.com/repos/${repo}/pulls/${pr.number}/files?per_page=100&page=${page}`,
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
  // Body and labels come from the live PR so a re-run sees edits made after the event.
  const live = await (
    await fetch(`https://api.github.com/repos/${repo}/pulls/${pr.number}`, { headers })
  ).json();
  const config = JSON.parse(readFileSync(new URL("./pr-scope.json", import.meta.url), "utf8"));
  const result = evaluate(
    {
      files,
      labels: live.labels.map((l) => l.name),
      body: live.body ?? "",
      author: live.user?.login ?? "",
    },
    config,
  );

  const summary = [
    "### PR scope",
    "",
    `Detected areas: ${result.detected.join(", ") || "none"}`,
    "",
    ...result.notes.map((n) => `- ${n}`),
    ...result.failures.map((f) => `- FAIL ${f}`),
  ].join("\n");
  if (process.env.GITHUB_STEP_SUMMARY) {
    appendFileSync(process.env.GITHUB_STEP_SUMMARY, `${summary}\n`);
  }
  for (const n of result.notes) {
    console.log(`note: ${n}`);
  }
  for (const f of result.failures) {
    console.error(`::error::${f}`);
  }
  if (result.failures.length) {
    process.exit(1);
  }
  console.log(`pr-scope: ok (areas: ${result.detected.join(", ") || "none"})`);
}

if (process.argv[1] && import.meta.url === new URL(`file://${process.argv[1]}`).href) {
  try {
    await main();
  } catch (e) {
    console.error(`::error::pr-scope failed to run: ${e.message}`);
    process.exit(1);
  }
}
