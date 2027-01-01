// @vitest-environment node
// Workflow guardrails. Fails when a workflow weakens supply-chain hygiene,
// whoever (or whatever) wrote the change.
import { describe, it, expect } from "vitest";
import { readdirSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";

const dir = resolve(__dirname, "../../.github/workflows");
const files = readdirSync(dir).filter((f) => f.endsWith(".yml"));
const read = (f: string) => readFileSync(join(dir, f), "utf8");

describe("workflows", () => {
  it("finds workflows to check", () => {
    expect(files.length).toBeGreaterThanOrEqual(5);
  });

  it.each(files)("%s pins every action to a full commit SHA", (f) => {
    const uses = [...read(f).matchAll(/^\s*-?\s*uses:\s*(\S+)/gm)].map((m) => m[1]);
    for (const u of uses) {
      if (u.startsWith("./")) {
        continue;
      }
      expect(u, `${f}: ${u} must be pinned with @<40 hex chars>`).toMatch(/@[0-9a-f]{40}$/);
    }
  });

  it.each(files)("%s declares top-level permissions", (f) => {
    expect(read(f), f).toMatch(/^permissions:/m);
  });

  it.each(files)("%s never checks out PR head code under pull_request_target", (f) => {
    const s = read(f);
    if (/pull_request_target/.test(s)) {
      expect(s, f).not.toMatch(/github\.event\.pull_request\.head\.(sha|ref)/);
      expect(s, f).not.toMatch(/github\.head_ref/);
    }
  });

  it.each(files)("%s does not interpolate untrusted event text into shell", (f) => {
    const s = read(f);
    expect(s, f).not.toMatch(
      /\$\{\{\s*github\.event\.(pull_request\.(title|body|head\.ref)|issue\.(title|body)|comment\.body|head_commit\.message)\s*\}\}/,
    );
  });

  it.each(files)("%s installs dependencies without running lifecycle scripts", (f) => {
    const installs = [...read(f).matchAll(/npm ci[^\n]*/g)].map((m) => m[0]);
    for (const line of installs) {
      expect(line, `${f}: "${line}" must use --ignore-scripts`).toContain("--ignore-scripts");
    }
  });

  it.each(files)("%s checkouts do not persist credentials", (f) => {
    const s = read(f);
    const checkouts = (s.match(/uses:\s*actions\/checkout@/g) ?? []).length;
    const safe = (s.match(/persist-credentials:\s*false/g) ?? []).length;
    expect(safe, f).toBeGreaterThanOrEqual(checkouts);
  });
});
