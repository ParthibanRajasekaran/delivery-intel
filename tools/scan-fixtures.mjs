// Scan fixtures and recorded examples for secrets, emails and control characters.
// Usage: node tools/scan-fixtures.mjs [root]
// Exit 1 with a fix hint for every finding.
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative, sep } from "node:path";

const root = process.argv[2] ?? process.cwd();
const SKIP = new Set(["node_modules", ".git", ".next", "dist", "coverage"]);

const CHECKS = [
  {
    id: "token",
    re: /\b(gh[pousr]_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,})\b/,
    why: "looks like a GitHub token",
  },
  {
    id: "email",
    re: /\b[A-Za-z0-9._%+-]+@(?!example\.(invalid|com|org)\b)[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/,
    why: "contains a real-looking email address",
  },
  {
    id: "bidi",
    re: /[\u202A-\u202E\u2066-\u2069]/,
    why: "contains a bidirectional control character",
  },
  // eslint-disable-next-line no-control-regex -- detecting ANSI escapes is the point
  { id: "ansi", re: /\u001b\[/, why: "contains an ANSI escape sequence" },
];

function isFixturePath(rel) {
  const parts = rel.split(sep);
  return parts.includes("fixtures") || rel.startsWith(join("docs", "examples") + sep);
}

function* walk(dir) {
  for (const name of readdirSync(dir)) {
    if (SKIP.has(name)) {
      continue;
    }
    const p = join(dir, name);
    const s = statSync(p);
    if (s.isDirectory()) {
      yield* walk(p);
    } else {
      yield p;
    }
  }
}

const findings = [];
for (const file of walk(root)) {
  const rel = relative(root, file);
  if (!isFixturePath(rel)) {
    continue;
  }
  const text = readFileSync(file, "utf8");
  for (const c of CHECKS) {
    if (c.re.test(text)) {
      findings.push({ rel, c });
    }
  }
}

for (const { rel, c } of findings) {
  console.error(
    `scan-fixtures: ${rel} ${c.why} (${c.id}).\n` +
      "  Fix: run the data through createSanitizer() in src/__tests__/support/sanitize.ts,\n" +
      "  or build the value at runtime from src/__tests__/support/hostileText.ts.",
  );
}
if (findings.length) {
  process.exit(1);
}
console.log("scan-fixtures: no findings");
