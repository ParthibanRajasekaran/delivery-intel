// @vitest-environment node
// ============================================================================
// Package and Action surface baseline at v1.8.6 (R0-01)
// ============================================================================
// What a consumer can depend on: package.json entry points, the runtime
// dependency allowlist, the library's runtime exports and the Action's
// inputs and outputs. Removing or renaming any of these is a breaking change
// and needs a row in docs/behaviour-changes.md. Adding is fine.
// ============================================================================

import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

const root = resolve(__dirname, "../../..");
const pkg = JSON.parse(readFileSync(resolve(root, "package.json"), "utf8"));

/** The only runtime dependencies. Adding one is a maintainer decision (AGENTS.md rule 8). */
const APPROVED_RUNTIME_DEPENDENCIES = [
  "@octokit/graphql",
  "@octokit/rest",
  "boxen",
  "chalk",
  "date-fns",
  "nanospinner",
];

function actionSurface() {
  const lines = readFileSync(resolve(root, "action.yml"), "utf8").split("\n");
  const section = (name: string) => {
    const start = lines.findIndex((l) => l === `${name}:`);
    const out: Record<string, { required?: string; default?: string }> = {};
    let current = "";
    for (const l of lines.slice(start + 1)) {
      if (/^\S/.test(l)) {
        break;
      }
      const key = /^ {2}([A-Za-z0-9_-]+):\s*$/.exec(l);
      if (key) {
        current = key[1];
        out[current] = {};
        continue;
      }
      const field = /^ {4}(required|default):\s*(.*)$/.exec(l);
      if (field && current) {
        (out[current] as Record<string, string>)[field[1]] = field[2].replace(/^"|"$/g, "");
      }
    }
    return out;
  };
  return { inputs: section("inputs"), outputs: Object.keys(section("outputs")).sort() };
}

describe("package surface at v1.8.6", () => {
  it("entry points and published files", () => {
    expect({
      name: pkg.name,
      type: pkg.type,
      main: pkg.main,
      types: pkg.types,
      bin: pkg.bin,
      files: pkg.files,
      exports: pkg.exports ?? null,
    }).toMatchSnapshot();
  });

  it("node engine range", () => {
    // Register row C14 changes this to >=20 in 1.9.
    expect(pkg.engines).toMatchSnapshot();
  });

  it("runtime dependencies are exactly the approved set", () => {
    expect(Object.keys(pkg.dependencies).sort()).toEqual([...APPROVED_RUNTIME_DEPENDENCIES].sort());
  });

  it("library runtime exports (main entry)", async () => {
    const mod = await import("../../cli/analyzer");
    const exports = Object.keys(mod)
      .sort()
      .map((name) => `${name}: ${typeof (mod as Record<string, unknown>)[name]}`);
    expect(exports).toMatchSnapshot();
  }, 30_000);
});

describe("action.yml surface at v1.8.6", () => {
  it("inputs, defaults and outputs", () => {
    expect(actionSurface()).toMatchSnapshot();
  });
});
