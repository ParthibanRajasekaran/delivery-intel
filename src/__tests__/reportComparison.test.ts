import { describe, it, expect } from "vitest";
import fixture from "../../docs/examples/delivery-intel-2026-12-25.json";
import { parseSavedReport, type SavedVulnerability } from "../cli/savedReport.js";
import { compareSavedReports, renderReportComparison } from "../cli/reportComparison.js";
import { DEFAULT_THRESHOLDS } from "../domain/policy.js";
function report() {
  return parseSavedReport({
    ...structuredClone(fixture),
    vulnerabilities: [],
    vulnerabilityScan: {
      status: "complete",
      totalDependencies: 2,
      queriedDependencies: 2,
      failedQueries: 0,
    },
    provenance: {
      tool: { name: "delivery-intel", version: "1.9.0" },
      scoringModel: "delivery-v1",
      mode: "oss",
      policy: { ...DEFAULT_THRESHOLDS },
      blockingEnabled: false,
    },
  });
}
function vuln(patch: Partial<SavedVulnerability> = {}): SavedVulnerability {
  return {
    packageName: "pkg",
    currentVersion: "1",
    vulnId: "GHSA-1",
    aliases: ["CVE-1"],
    severity: "high",
    ...patch,
  };
}
describe("offline report comparison", () => {
  it("passes unchanged complete inputs without mutating them", () => {
    const a = report();
    a.vulnerabilities = [vuln()];
    const b = structuredClone(a);
    const original = JSON.stringify(a);
    const result = compareSavedReports(a, b, { failOnRegression: true });
    expect(result.exitCode).toBe(0);
    expect(result.gate.status).toBe("pass");
    expect(result.findings.unchanged).toHaveLength(1);
    expect(result.findings.added).toEqual([]);
    expect(JSON.stringify(a)).toBe(original);
  });
  it("defaults to descriptive-only and gates new high findings only when enabled", () => {
    const a = report(),
      b = report();
    b.vulnerabilities = [vuln()];
    expect(compareSavedReports(a, b).gate.status).toBe("disabled");
    const result = compareSavedReports(a, b, { failOnRegression: true });
    expect(result.exitCode).toBe(2);
    expect(result.findings.added).toHaveLength(1);
    expect(
      compareSavedReports(a, b, { failOnRegression: true, minimumSeverity: "critical" }).exitCode,
    ).toBe(0);
  });
  it("matches aliases, reorderings and version changes; deduplicates findings per package", () => {
    const a = report(),
      b = report();
    a.vulnerabilities = [vuln()];
    b.vulnerabilities = [
      vuln({ vulnId: "CVE-1", aliases: ["GHSA-1"], currentVersion: "2" }),
      vuln({ currentVersion: "2" }),
    ];
    const result = compareSavedReports(a, b, { failOnRegression: true });
    expect(result.findings.added).toHaveLength(0);
    expect(result.findings.resolved).toHaveLength(0);
    expect(result.findings.unchanged).toHaveLength(1);
    expect(result.findings.unchanged[0].versions).toEqual(["2"]);
    b.vulnerabilities.push(vuln({ packageName: "different-package" }));
    expect(compareSavedReports(a, b).findings.added).toHaveLength(1);
  });
  it("merges transitive alias groups deterministically regardless of order", () => {
    const a = report(),
      b = report();
    a.vulnerabilities = [vuln({ vulnId: "A", aliases: ["B"] }), vuln({ vulnId: "D", aliases: [] })];
    b.vulnerabilities = [
      vuln({ vulnId: "B", aliases: ["C"] }),
      vuln({ vulnId: "D", aliases: ["C"] }),
    ];
    const first = compareSavedReports(a, b);
    a.vulnerabilities.reverse();
    b.vulnerabilities.reverse();
    expect(compareSavedReports(a, b)).toEqual(first);
    expect(first.findings.unchanged).toHaveLength(1);
  });
  it("detects severity escalation instead of introducing a duplicate identity", () => {
    const a = report(),
      b = report();
    a.vulnerabilities = [vuln({ severity: "medium" })];
    b.vulnerabilities = [vuln()];
    const result = compareSavedReports(a, b, { failOnRegression: true });
    expect(result.findings.added).toEqual([]);
    expect(result.findings.escalated[0].baselineSeverity).toBe("medium");
    expect(result.exitCode).toBe(2);
  });
  it("reports disappeared advisories without asserting security", () => {
    const a = report(),
      b = report();
    a.vulnerabilities = [vuln()];
    expect(compareSavedReports(a, b).findings.resolved).toHaveLength(1);
  });
  it("refuses cross-repository and reversed chronology, permits slug case differences", () => {
    const a = report(),
      b = report();
    b.repo.repo = "other";
    expect(() => compareSavedReports(a, b)).toThrow("different repositories");
    b.repo.repo = a.repo.repo.toUpperCase();
    expect(() => compareSavedReports(a, b)).not.toThrow();
    b.fetchedAt = "2020-01-01T00:00:00Z";
    expect(() => compareSavedReports(a, b)).toThrow("capture time");
  });
  it.each(["legacy", "partial", "manifests", "empty"])(
    "does not green uncertain scan basis: %s",
    (scenario) => {
      const a = report(),
        b = report();
      if (scenario === "legacy") {
        delete b.vulnerabilityScan;
        delete b.provenance;
      }
      if (scenario === "partial") {
        b.vulnerabilityScan = {
          status: "partial",
          totalDependencies: 2,
          queriedDependencies: 1,
          failedQueries: 1,
        };
      }
      if (scenario === "manifests") {
        b.scannedManifests = ["different"];
      }
      if (scenario === "empty") {
        a.scannedManifests = [];
        b.scannedManifests = [];
      }
      const result = compareSavedReports(a, b, { failOnRegression: true });
      expect(result.gate.status).toBe("inconclusive");
      expect(result.exitCode).toBe(1);
      expect(compareSavedReports(a, b).exitCode).toBe(0);
    },
  );
  it("does not green newly introduced unknown severity", () => {
    const a = report(),
      b = report();
    b.vulnerabilities = [vuln({ severity: "unknown" })];
    expect(compareSavedReports(a, b, { failOnRegression: true }).gate.status).toBe("inconclusive");
    b.vulnerabilities.push(vuln({ vulnId: "GHSA-2", aliases: [] }));
    expect(compareSavedReports(a, b, { failOnRegression: true }).exitCode).toBe(2);
  });
  it("keeps known regressions as failures even when incomplete coverage is flagged", () => {
    const a = report(),
      b = report();
    delete b.vulnerabilityScan;
    b.vulnerabilities = [vuln()];
    const r = compareSavedReports(a, b, { failOnRegression: true });
    expect(r.exitCode).toBe(2);
    expect(r.gate.reasons.join(" ")).toContain("coverage");
  });
  it("does not green a severity gate after an existing finding loses severity information", () => {
    const a = report(),
      b = report();
    a.vulnerabilities = [vuln({ severity: "medium" })];
    b.vulnerabilities = [vuln({ severity: "unknown" })];
    const r = compareSavedReports(a, b, { failOnRegression: true });
    expect(r.findings.unchanged).toHaveLength(1);
    expect(r.gate.status).toBe("inconclusive");
    expect(r.exitCode).toBe(1);
    expect(r.gate.reasons.join(" ")).toContain("unknown severity");
  });
  it("does not call an insufficient signal or empty evidence source comparable", () => {
    const a = report(),
      b = report();
    for (const r of [a, b]) {
      r.metrics.deploymentFrequency.signal = "insufficient";
      r.metrics.deploymentFrequency.evidenceSources = [];
    }
    const result = compareSavedReports(a, b);
    expect(result.metrics[0].comparable).toBe(false);
    expect(result.metrics[0].reasons.join(" ")).toContain("insufficient");
    expect(result.score.comparable).toBe(false);
  });
  it("shows changed basis and missing values without calling them improvements", () => {
    const a = report(),
      b = report();
    b.metrics.deploymentFrequency = {
      ...b.metrics.deploymentFrequency,
      value: null,
      confidence: "unknown",
      isInferred: !a.metrics.deploymentFrequency.isInferred,
      signal: "insufficient",
      evidenceSources: ["different"],
      coverage: { sampleSize: 0, windowDays: 2 },
    };
    b.provenance!.policy.warnRecoveryHours = 1;
    b.score.confidence = "unknown";
    const r = compareSavedReports(a, b);
    expect(r.score.comparable).toBe(false);
    expect(r.metrics[0].delta).toBeNull();
    expect(r.metrics[0].comparable).toBe(false);
    expect(r.metrics[0].reasons.length).toBeGreaterThan(5);
    expect(r.warnings.join(" ")).toContain("policy changed");
    expect(renderReportComparison(r)).toContain("changed or incomplete basis");
  });
});
