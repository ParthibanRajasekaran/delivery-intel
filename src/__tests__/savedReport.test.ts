import { describe, it, expect } from "vitest";
import { mkdtempSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import fixture from "../../docs/examples/delivery-intel-2026-12-25.json";
import { loadSavedReport, parseSavedReport, MAX_REPORT_BYTES } from "../cli/savedReport.js";
import { DEFAULT_THRESHOLDS } from "../domain/policy.js";

function sample() {
  return structuredClone(fixture);
}
describe("saved report boundary", () => {
  it("reads the real published v2 shape and keeps legacy metadata absent", () => {
    const report = parseSavedReport(sample());
    expect(report.schemaVersion).toBe(2);
    expect(report.score.score).toBe(63);
    expect(report.metrics.deploymentFrequency.value).toBe(0.59);
    expect(report.provenance).toBeUndefined();
  });
  it.each([null, [], {}, { schemaVersion: 1 }])(
    "rejects malformed/unsupported report %#",
    (input) => {
      expect(() => parseSavedReport(input)).toThrow("Invalid saved report");
    },
  );
  it.each([NaN, Infinity, -1, 101, "63"])("rejects invalid score %s", (score) => {
    const data = sample();
    Object.assign(data.scores.delivery, { score });
    expect(() => parseSavedReport(data)).toThrow("scores.delivery.score");
  });
  it.each(["2026-02-30T00:00:00Z", "not a date", "2026-01-01", "2026-01-01T00:00:00+01:00"])(
    "rejects invalid/noncanonical timestamp %s",
    (fetchedAt) => {
      expect(() => parseSavedReport({ ...sample(), fetchedAt })).toThrow("fetchedAt");
    },
  );
  it("normalizes and deduplicates manifest paths using stable code-unit ordering", () => {
    const data = {
      ...sample(),
      scannedManifests: ["z.json", "a.json", "Z.json", "a.json", "10.json", "2.json"],
    };
    expect(parseSavedReport(data).scannedManifests).toEqual([
      "10.json",
      "2.json",
      "Z.json",
      "a.json",
      "z.json",
    ]);
  });
  it("rejects control characters in printable identifiers", () => {
    const data = sample();
    data.repo.owner = "owner\x1b[0m";
    expect(() => parseSavedReport(data)).toThrow();
  });
  it("rejects accessor properties without executing them", () => {
    let calls = 0;
    const data = sample();
    Object.defineProperty(data, "schemaVersion", {
      get() {
        calls++;
        return 2;
      },
    });
    expect(() => parseSavedReport(data)).toThrow("report");
    expect(calls).toBe(0);
  });
  it("validates nullable metrics without coercing missing information to zero", () => {
    const data = sample();
    data.metrics.changeLeadTime.value = null as never;
    const report = parseSavedReport(data);
    expect(report.metrics.changeLeadTime.value).toBeNull();
    delete (data.metrics as Record<string, unknown>).deploymentFrequency;
    expect(() => parseSavedReport(data)).toThrow("deploymentFrequency");
  });
  it("validates metric types, signal enums and counts", () => {
    const invalid = [
      { confidence: "certain" },
      { isInferred: "false" },
      { coverage: { sampleSize: 1.5, windowDays: 30 } },
      { value: { deploymentsPerWeek: 1, signalType: "anything" } },
      { value: { deploymentsPerWeek: -1, signalType: "merged_prs" } },
      { evidenceSources: ["x\nspoof"] },
    ];
    for (const patch of invalid) {
      const data = sample();
      Object.assign(data.metrics.deploymentFrequency, patch);
      expect(() => parseSavedReport(data)).toThrow();
    }
    const data = sample();
    data.metrics.pipelineFailureRate.value.failedRuns =
      data.metrics.pipelineFailureRate.value.totalRuns + 1;
    expect(() => parseSavedReport(data)).toThrow("counts");
  });
  it("rejects invalid finding identity, aliases and severity", () => {
    for (const patch of [
      { packageName: "" },
      { vulnId: "" },
      { currentVersion: "" },
      { severity: "severe" },
      { aliases: "CVE-1" },
      { aliases: ["\x1b"] },
    ]) {
      const data = {
        ...sample(),
        vulnerabilities: [
          {
            packageName: "a",
            vulnId: "CVE-1",
            currentVersion: "1",
            severity: "high",
            aliases: [],
            ...patch,
          },
        ],
      };
      expect(() => parseSavedReport(data)).toThrow();
    }
  });
  it("validates additive effective provenance and does not fill missing effective fields", () => {
    const provenance = {
      tool: { name: "delivery-intel", version: "1.9.0" },
      scoringModel: "delivery-v1",
      mode: "oss",
      policy: { ...DEFAULT_THRESHOLDS },
      blockingEnabled: false,
    };
    expect(parseSavedReport({ ...sample(), provenance }).provenance).toEqual(provenance);
    expect(() =>
      parseSavedReport({ ...sample(), provenance: { ...provenance, policy: {} } }),
    ).toThrow("provenance.policy");
    expect(() =>
      parseSavedReport({ ...sample(), provenance: { ...provenance, mode: "unrecognised" } }),
    ).toThrow();
  });
  it("requires internally consistent scan completeness metadata", () => {
    const valid = {
      status: "complete",
      totalDependencies: 2,
      queriedDependencies: 2,
      failedQueries: 0,
    };
    expect(parseSavedReport({ ...sample(), vulnerabilityScan: valid }).vulnerabilityScan).toEqual(
      valid,
    );
    for (const patch of [
      { failedQueries: 1 },
      { queriedDependencies: 1.2 },
      { totalDependencies: -1 },
      { status: "partial" },
      { status: "unavailable" },
      { status: "success" },
    ]) {
      expect(() =>
        parseSavedReport({ ...sample(), vulnerabilityScan: { ...valid, ...patch } }),
      ).toThrow();
    }
    expect(
      parseSavedReport({
        ...sample(),
        vulnerabilityScan: {
          status: "partial",
          totalDependencies: 2,
          queriedDependencies: 1,
          failedQueries: 1,
        },
      }).vulnerabilityScan?.status,
    ).toBe("partial");
  });
  it("reads only bounded regular JSON files and sanitizes parse errors", () => {
    const dir = mkdtempSync(join(tmpdir(), "saved-report-test-"));
    try {
      const path = join(dir, "report.json");
      writeFileSync(path, JSON.stringify(sample()));
      expect(loadSavedReport(path).schemaVersion).toBe(2);
      writeFileSync(path, "{secret-token");
      expect(() => loadSavedReport(path)).toThrow("readable regular JSON");
      expect(() => loadSavedReport(dir)).toThrow("readable regular JSON");
      expect(() => loadSavedReport(join(dir, "missing"))).toThrow("readable regular JSON");
      writeFileSync(path, " ".repeat(MAX_REPORT_BYTES + 1));
      expect(() => loadSavedReport(path)).toThrow("10 MiB");
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
  it("accepts zero-input unavailable scans, never zero-input complete scans", () => {
    const vulnerabilityScan = {
      status: "unavailable",
      totalDependencies: 0,
      queriedDependencies: 0,
      failedQueries: 0,
    };
    expect(parseSavedReport({ ...sample(), vulnerabilityScan }).vulnerabilityScan).toEqual(
      vulnerabilityScan,
    );
    expect(() =>
      parseSavedReport({
        ...sample(),
        vulnerabilityScan: { ...vulnerabilityScan, status: "complete" },
      }),
    ).toThrow("counts/status");
  });
});
