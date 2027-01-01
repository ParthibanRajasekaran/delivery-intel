// Scan every tracked file for credential-shaped strings and private keys.
// Usage: node tools/scan-secrets.mjs [root]
// A CI backstop for the cases push protection misses. It reports the file and
// rule, never the matched value.
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const root = process.argv[2] ?? process.cwd();

const RULES = [
  { id: "github-token", re: /\b(gh[pousr]_[A-Za-z0-9]{30,}|github_pat_\w{30,})\b/ },
  { id: "npm-token", re: /\bnpm_[A-Za-z0-9]{30,}\b/ },
  { id: "aws-access-key", re: /\b(AKIA|ASIA)[0-9A-Z]{16}\b/ },
  { id: "private-key", re: /-----BEGIN (RSA |EC |OPENSSH |DSA |PGP )?PRIVATE KEY( BLOCK)?-----/ },
  { id: "slack-token", re: /\bxox[abprs]-[A-Za-z0-9-]{20,}\b/ },
  { id: "anthropic-key", re: /\bsk-ant-[A-Za-z0-9_-]{20,}\b/ },
  { id: "openai-key", re: /\bsk-(proj-)?[A-Za-z0-9_-]{32,}\b/ },
  { id: "google-api-key", re: /\bAIza[0-9A-Za-z_-]{35}\b/ },
  { id: "bearer-header", re: /Authorization:\s*Bearer\s+[A-Za-z0-9._~+/-]{30,}/i },
];

const tracked = execFileSync("git", ["ls-files", "-z"], { cwd: root, encoding: "utf8" })
  .split("\0")
  .filter(Boolean);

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
