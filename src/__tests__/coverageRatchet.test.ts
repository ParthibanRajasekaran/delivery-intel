// @vitest-environment node
import { describe, it, expect } from "vitest";
// plain ESM script
import { evaluate } from "../../tools/coverage-ratchet.mjs";

const pct = (
  statements: number,
  branches = statements,
  functions = statements,
  lines = statements,
) => ({
  statements: { pct: statements },
  branches: { pct: branches },
  functions: { pct: functions },
  lines: { pct: lines },
});
const baseline = (floor: number, ignoreComments = 0, files = 0) => ({
  floors: { statements: floor, branches: floor, functions: floor, lines: floor },
  ignoreComments,
  files,
});
const summary = (total: number, extra: Record<string, unknown> = {}) => ({
  total: pct(total),
  ...extra,
});
const base = { newFiles: [] as string[], ignoreCount: 0 };

describe("coverage ratchet", () => {
  it("passes when coverage meets the floor", () => {
    expect(evaluate({ ...base, summary: summary(80), baseline: baseline(80) })).toEqual([]);
  });

  it("passes when coverage rises", () => {
    expect(evaluate({ ...base, summary: summary(90), baseline: baseline(80) })).toEqual([]);
  });

  it("absorbs rounding noise only", () => {
    expect(evaluate({ ...base, summary: summary(79.97), baseline: baseline(80) })).toEqual([]);
    expect(evaluate({ ...base, summary: summary(79.5), baseline: baseline(80) })).not.toEqual([]);
  });

  it("fails when any metric drops below its floor", () => {
    const s = { total: pct(90, 60) };
    const f = evaluate({ ...base, summary: s, baseline: baseline(80) });
    expect(f).toHaveLength(1);
    expect(f[0]).toContain("branches");
  });

  it("fails when a PR lowers the floor compared with the base", () => {
    const f = evaluate({
      ...base,
      summary: summary(90),
      baseline: baseline(70),
      baseBaseline: baseline(80),
    });
    expect(f.some((m: string) => m.startsWith("floor:"))).toBe(true);
  });

  it("allows raising the floor", () => {
    expect(
      evaluate({
        ...base,
        summary: summary(90),
        baseline: baseline(85),
        baseBaseline: baseline(80),
      }),
    ).toEqual([]);
  });

  it("fails when coverage-ignore comments grow or their allowance is raised", () => {
    expect(
      evaluate({ ...base, summary: summary(90), baseline: baseline(80, 0), ignoreCount: 1 }),
    ).toHaveLength(1);
    expect(
      evaluate({
        ...base,
        summary: summary(90),
        baseline: baseline(80, 5),
        baseBaseline: baseline(80, 0),
        ignoreCount: 5,
      }),
    ).toHaveLength(1);
  });

  it("fails when the measured file set shrinks by more than 10 percent", () => {
    const s = summary(90, { "/x/a.ts": pct(90) });
    const f = evaluate({
      ...base,
      summary: s,
      baseline: baseline(80, 0, 1),
      baseBaseline: baseline(80, 0, 20),
    });
    expect(f.some((m: string) => m.startsWith("scope:"))).toBe(true);
  });

  it("requires new files to have at least 80 percent line coverage", () => {
    const s = summary(90, { "/r/src/new.ts": pct(50) });
    const f = evaluate({
      ...base,
      summary: s,
      baseline: baseline(80),
      newFiles: ["src/new.ts"],
      cwd: "/r",
    });
    expect(f).toHaveLength(1);
    expect(f[0]).toContain("src/new.ts");
  });
});
