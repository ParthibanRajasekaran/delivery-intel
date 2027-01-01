// @vitest-environment node
import { describe, it, expect } from "vitest";
import { ESLint } from "eslint";

const lint = async (code: string, filePath: string) => {
  const eslint = new ESLint({ cwd: process.cwd() });
  const [res] = await eslint.lintText(code, { filePath });
  return res.messages.filter((m) => m.severity === 2).map((m) => m.message);
};

const BARE = `export async function f(): Promise<number[]> {
  try { return [1]; } catch { return [2]; }
}`;
const EMPTY = `export async function f(): Promise<number[]> {
  try { return [1]; } catch (err) { void err; return []; }
}`;
const GOOD = `export async function f(): Promise<number[]> {
  try { return [1]; } catch (err) { throw new Error("x", { cause: err }); }
}`;
const UNUSED = `export async function f(): Promise<number[]> {
  try { return [1]; } catch (err) { throw new Error("x"); }
}`;

describe("collector lint rules (ADR-002)", () => {
  const inCollector = "src/collectors/github/sample.ts";

  it("rejects a bare catch", async () => {
    expect((await lint(BARE, inCollector)).join("\n")).toMatch(/Bind the error/);
  });

  it("rejects turning a failure into an empty list", async () => {
    expect((await lint(EMPTY, inCollector)).join("\n")).toMatch(/empty list/);
  });

  it("rejects a caught error that is never used", async () => {
    expect((await lint(UNUSED, inCollector)).join("\n")).toMatch(/'err' is defined but never used/);
  });

  it("accepts a catch that uses the error", async () => {
    expect(await lint(GOOD, inCollector)).toEqual([]);
  });

  it("does not apply outside collectors", async () => {
    expect(await lint(BARE, "src/lib/sample.ts")).toEqual([]);
  });
});
