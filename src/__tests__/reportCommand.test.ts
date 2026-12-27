import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { mkdtempSync, readFileSync, writeFileSync, rmSync, linkSync, symlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { execFileSync } from "node:child_process";
import { executeReportCommand } from "../cli/reportCommand";
import baseline from "../../examples/offline/baseline.json";
import current from "../../examples/offline/current.json";
import unchanged from "../../examples/offline/unchanged.json";

let directory: string;
function file(name: string, value: unknown): string {
  const path = join(directory, name);
  writeFileSync(path, JSON.stringify(value));
  return path;
}
beforeEach(() => {
  directory = mkdtempSync(join(tmpdir(), "delivery-report-command-"));
});
afterEach(() => {
  vi.unstubAllGlobals();
  rmSync(directory, { recursive: true, force: true });
});

describe("offline report command", () => {
  it("prints help without files, credentials or network", () => {
    const fetch = vi.fn(() => {
      throw new Error("network forbidden");
    });
    vi.stubGlobal("fetch", fetch);
    expect(executeReportCommand(["--help"]).output).toContain("no authentication");
    expect(fetch).not.toHaveBeenCalled();
  });
  it("compares aliases/version changes and returns JSON with no requests or input mutation", () => {
    const fetch = vi.fn(() => {
      throw new Error("network forbidden");
    });
    vi.stubGlobal("fetch", fetch);
    const old = file("old.json", baseline),
      next = file("next.json", unchanged);
    const before = readFileSync(old, "utf8");
    const output = join(directory, "diff.json");
    const result = executeReportCommand([
      next,
      "--baseline",
      old,
      "--json",
      "--fail-on-regression",
      "--output",
      output,
    ]);
    expect(result.exitCode).toBe(0);
    expect(JSON.parse(result.output).gate.status).toBe("pass");
    expect(JSON.parse(readFileSync(output, "utf8"))).toEqual(JSON.parse(result.output));
    expect(readFileSync(old, "utf8")).toBe(before);
    expect(fetch).not.toHaveBeenCalled();
  });
  it("fails only the opt-in regression gate, preserving machine-readable output", () => {
    const old = file("old.json", baseline),
      next = file("next.json", current);
    const args = [next, "--baseline", old, "--json"];
    expect(executeReportCommand(args).exitCode).toBe(0);
    const result = executeReportCommand([...args, "--fail-on-regression"]);
    expect(result.exitCode).toBe(2);
    expect(JSON.parse(result.output).findings.added).toHaveLength(1);
  });
  it("applies config regression settings and explains that live policy is not replayed", () => {
    const old = file("old.json", baseline),
      next = file("next.json", current);
    const config = file("config.json", {
      schemaVersion: 1,
      policy: { warnRecoveryHours: 1 },
      regression: { minimumSeverity: "critical" },
    });
    const result = executeReportCommand([
      next,
      "--baseline",
      old,
      "--config",
      config,
      "--fail-on-regression",
      "--json",
    ]);
    expect(result.exitCode).toBe(0);
    expect(JSON.parse(result.output).gate.minimumSeverity).toBe("critical");
    expect(JSON.parse(result.output).warnings.join(" ")).toContain("does not re-evaluate");
  });
  it("renders a concise human result", () => {
    const result = executeReportCommand([
      file("new.json", current),
      "--baseline",
      file("old.json", baseline),
    ]);
    expect(result.output).toContain("1 added");
    expect(result.output).toContain("DISABLED");
  });
  it.each([
    [],
    ["current"],
    ["a", "b", "--baseline", "c"],
    ["a", "--baseline"],
    ["a", "--baseline", "b", "--output"],
    ["a", "--baseline", "b", "--json", "--json"],
    ["a", "--baseline", "b", "--token", "secret"],
    ["a", "--baseline", "b", "--unknown\u001b[31m"],
  ])("rejects malformed arguments %j before I/O", (...args: string[]) => {
    expect(() => executeReportCommand(args)).toThrow();
  });
  it("does not echo unknown option control characters", () => {
    expect(() => executeReportCommand(["x", "--bad\u001b[31m"])).toThrow("Unknown report option.");
  });
  it.each(["direct", "hardlink", "symlink"])("preserves report input through %s alias", (kind) => {
    const old = file("old.json", baseline),
      next = file("new.json", current);
    let output = old;
    if (kind !== "direct") {
      output = join(directory, "alias.json");
      if (kind === "hardlink") {
        linkSync(old, output);
      } else {
        symlinkSync(old, output);
      }
    }
    const before = readFileSync(old, "utf8");
    expect(() => executeReportCommand([next, "--baseline", old, "--output", output])).toThrow(
      "must not overwrite",
    );
    expect(readFileSync(old, "utf8")).toBe(before);
  });
  it("protects configuration input from overwrite", () => {
    const config = file("config.json", { schemaVersion: 1 });
    expect(() =>
      executeReportCommand([
        file("new.json", current),
        "--baseline",
        file("old.json", baseline),
        "--config",
        config,
        "--output",
        config,
      ]),
    ).toThrow("must not overwrite");
  });
  it("rejects nonregular output without blocking", () => {
    const fifo = join(directory, "output-fifo");
    execFileSync("/usr/bin/mkfifo", [fifo]);
    expect(() =>
      executeReportCommand([
        file("new.json", current),
        "--baseline",
        file("old.json", baseline),
        "--output",
        fifo,
      ]),
    ).toThrow();
  });
});
