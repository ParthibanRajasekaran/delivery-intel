// @vitest-environment node
import { describe, it, expect } from "vitest";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import manifest from "./contracts.manifest.json";

const dir = __dirname;
/** Counts `it(`/`test(` calls, including those generated inside loops once each. */
const count = (src: string) => (src.match(/^\s*(it|test)\(/gm) ?? []).length;

describe("contracts manifest", () => {
  it("lists every contract test file", () => {
    const files = readdirSync(dir).filter((f) => f.endsWith(".test.ts"));
    expect(Object.keys(manifest.minTests).sort()).toEqual(files.sort());
  });

  it("each contract file keeps at least its minimum number of tests", () => {
    for (const [file, min] of Object.entries(manifest.minTests)) {
      const n = count(readFileSync(join(dir, file), "utf8"));
      expect(n, `${file} has ${n} tests, manifest requires ${min}`).toBeGreaterThanOrEqual(min);
    }
  });

  it("contains no skipped or focused tests", () => {
    for (const file of Object.keys(manifest.minTests)) {
      const src = readFileSync(join(dir, file), "utf8");
      expect(src, file).not.toMatch(/\b(it|test|describe)\.(skip|only|todo)\(/);
    }
  });
});
