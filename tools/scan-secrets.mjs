// Scan every file for credential-shaped strings and private keys.
// Usage: node tools/scan-secrets.mjs   (from the repository root)
// A CI backstop for the cases push protection misses. It reports the file and
// rule, never the matched value.
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";

// Walks the current directory. No arguments and no subprocesses, so there is
// nothing to inject into. Run it from the repository root.
const SKIP_DIRS = new Set(["node_modules", ".git", ".next", "dist", "coverage"]);

const RULES = [
  { id: "github-token", re: /\b(gh[pousr]_[A-Za-z0-9]{30,}|github_pat_\w{30,})\b/ },
  { id: "npm-token", re: /\bnpm_[A-Za-z0-9]{30,}\b/ },
  { id: "aws-access-key", re: /\b(AKIA|ASIA)[0-9A-Z]{16}\b/ },
  { id: "private-key", re: /-----BEGIN (RSA |EC |OPENSSH |DSA |PGP )?PRIVATE KEY( BLOCK)?-----/ },
  { id: "slack-token", re: /\bxox[abprs]-[A-Za-z0-9-]{20,}\b/ },
  { id: "anthropic-key", re: /\bsk-ant-[\w-]{20,}\b/ },
  { id: "openai-key", re: /\bsk-(proj-)?[\w-]{32,}\b/ },
  { id: "google-api-key", re: /\bAIza[\w-]{35}\b/ },
  { id: "bearer-header", re: /Authorization:\s*Bearer\s+[\w.~+/-]{30,}/i },
];

function* walk(dir) {
  for (const name of readdirSync(dir)) {
    if (SKIP_DIRS.has(name) || name.startsWith(".env")) {
      continue;
    }
    const path = join(dir, name);
    if (statSync(path).isDirectory()) {
      yield* walk(path);
    } else {
      yield path;
    }
  }
}

const root = process.cwd();
const tracked = [...walk(root)].map((p) => p.slice(root.length + 1));

const findings = [];
for (const rel of tracked) {
  let text;
  try {
    text = readFileSync(join(root, rel), "utf8");
  } catch {
    continue;
  }
  if (text.includes("\u0000")) {
    continue; // binary
  }
  for (const rule of RULES) {
    if (rule.re.test(text)) {
      findings.push({ rel, id: rule.id });
    }
  }
}

for (const { rel, id } of findings) {
  console.error(
    `scan-secrets: ${rel} matches "${id}".\n` +
      "  If it is a real credential: revoke it now, then remove it from the file and the history.\n" +
      "  If it is a test value: build it at runtime (see src/__tests__/support/hostileText.ts).",
  );
}
if (findings.length > 0) {
  process.exit(1);
}
console.log(`scan-secrets: ${tracked.length} tracked files, no findings`);
