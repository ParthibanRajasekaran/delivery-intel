// @vitest-environment node
// Keeps the agent instructions true. Stale instructions are worse than none:
// an agent that follows a command or path that no longer exists wastes its
// context and guesses. These checks fail the build when AGENTS.md drifts.
import { describe, it, expect } from "vitest";
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";

const root = resolve(__dirname, "../..");
const agents = readFileSync(resolve(root, "AGENTS.md"), "utf8");
const scripts: Record<string, string> = JSON.parse(
  readFileSync(resolve(root, "package.json"), "utf8"),
).scripts;
const code = [...agents.matchAll(/`([^`\n]+)`/g)].map((m) => m[1]);

describe("AGENTS.md stays accurate", () => {
  it("stays short enough to be read every time", () => {
    expect(agents.split("\n").length).toBeLessThanOrEqual(120);
  });

  it("only names npm scripts that exist", () => {
    const named = [...agents.matchAll(/npm (?:run )?([a-z][\w:-]*)/g)].map((m) => m[1]);
    expect(named.length).toBeGreaterThan(5);
    for (const name of named) {
      const exists = name === "test" || name === "ci" || name in scripts;
      expect(
        exists,
        `AGENTS.md mentions "npm run ${name}" but package.json has no such script`,
      ).toBe(true);
    }
  });

  it("only names files and folders that exist", () => {
    const paths = code.filter(
      (c) =>
        !c.startsWith("__") &&
        /^[\w./-]+$/.test(c) &&
        (c.includes("/") || /\.(md|json|mjs|cjs|ts|yml)$/.test(c)),
    );
    expect(paths.length).toBeGreaterThan(8);
    for (const p of paths) {
      expect(existsSync(resolve(root, p)), `AGENTS.md mentions "${p}" which does not exist`).toBe(
        true,
      );
    }
  });

  it("is the single source: tool-specific files only point to it", () => {
    for (const f of ["CLAUDE.md", ".github/copilot-instructions.md"]) {
      const text = readFileSync(resolve(root, f), "utf8");
      expect(text, f).toContain("AGENTS.md");
      expect(text.split("\n").length, `${f} must stay a pointer`).toBeLessThanOrEqual(5);
    }
  });
});

describe("no agent-local or secret files are tracked", () => {
  const tracked = execFileSync("git", ["ls-files"], { cwd: root, encoding: "utf8" })
    .split("\n")
    .filter(Boolean);

  const FORBIDDEN: Array<[RegExp, string]> = [
    [/(^|\/)\.env(\.(?!example$)[\w.-]+)?$/, "environment file"],
    [/(^|\/)\.claude\/settings\.local\.json$/, "local agent settings"],
    [/(^|\/)\.mcp\.json$/, "local MCP config with possible credentials"],
    [/(^|\/)\.cursor\/mcp\.json$/, "local MCP config with possible credentials"],
    [/\.(jsonl|pem|p12|pfx|key)$/, "transcript or key material"],
    [/(^|\/)id_(rsa|ed25519|ecdsa)(\.pub)?$/, "SSH key"],
    [/(^|\/)\.npmrc$/, "npm config that can hold a token"],
    [/(^|\/)(memory|transcripts?)\/.*\.(md|json)$/, "agent memory or transcript"],
  ];

  it("contains none of the forbidden file kinds", () => {
    const hits = tracked.flatMap((f) =>
      FORBIDDEN.filter(([re]) => re.test(f)).map(([, why]) => `${f} (${why})`),
    );
    expect(hits).toEqual([]);
  });
});
