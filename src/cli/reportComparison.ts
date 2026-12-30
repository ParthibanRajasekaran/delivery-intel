import type { ComparableMetric, SavedReport, SavedVulnerability, Severity } from "./savedReport.js";
import { compareReportStrings, METRIC_KEYS } from "./savedReport.js";

const SEVERITY: Record<Severity, number> = { unknown: -1, low: 0, medium: 1, high: 2, critical: 3 };
export interface ComparedFinding {
  packageName: string;
  advisoryIds: string[];
  versions: string[];
  severity: Severity;
}
export interface EscalatedFinding extends ComparedFinding {
  baselineSeverity: Severity;
}
interface ComparedMetric {
  key: string;
  baseline: number | null;
  current: number | null;
  delta: number | null;
  direction: "higher-is-better" | "lower-is-better";
  comparable: boolean;
  reasons: string[];
}
export interface ReportComparison {
  schemaVersion: 1;
  repo: SavedReport["repo"];
  baseline: { fetchedAt: string; provenance?: SavedReport["provenance"] };
  current: { fetchedAt: string; provenance?: SavedReport["provenance"] };
  score: {
    baseline: number;
    current: number;
    delta: number;
    comparable: boolean;
    reasons: string[];
  };
  metrics: ComparedMetric[];
  findings: {
    added: ComparedFinding[];
    resolved: ComparedFinding[];
    unchanged: ComparedFinding[];
    escalated: EscalatedFinding[];
  };
  gate: {
    enabled: boolean;
    minimumSeverity: "high" | "critical";
    status: "disabled" | "pass" | "fail" | "inconclusive";
    reasons: string[];
  };
  warnings: string[];
  exitCode: 0 | 1 | 2;
}
function same(a: unknown, b: unknown): boolean {
  return JSON.stringify(a) === JSON.stringify(b);
}
function sorted(values: string[]): string[] {
  return [...new Set(values)].sort(compareReportStrings);
}
function metricReasons(before: ComparableMetric, after: ComparableMetric): string[] {
  const reasons: string[] = [];
  if (before.value === null || after.value === null) {
    reasons.push("Metric value unavailable.");
  }
  if (before.evidenceSources.length === 0 || after.evidenceSources.length === 0) {
    reasons.push("Metric evidence sources unavailable.");
  }
  if (before.signal === "insufficient" || after.signal === "insufficient") {
    reasons.push("Primary signal insufficient.");
  }
  if (before.confidence === "unknown" || after.confidence === "unknown") {
    reasons.push("Metric confidence unknown.");
  }
  if (before.confidence !== after.confidence) {
    reasons.push("Confidence changed.");
  }
  if (!same(before.evidenceSources, after.evidenceSources)) {
    reasons.push("Evidence sources changed.");
  }
  if (before.isInferred !== after.isInferred) {
    reasons.push("Observed/inferred basis changed.");
  }
  if (before.signal !== after.signal) {
    reasons.push("Primary signal changed.");
  }
  if (before.coverage.windowDays !== after.coverage.windowDays) {
    reasons.push("Observation window changed.");
  }
  if (before.coverage.sampleSize !== after.coverage.sampleSize) {
    reasons.push("Sample size changed.");
  }
  if (before.coverage.sampleSize === 0 || after.coverage.sampleSize === 0) {
    reasons.push("No metric samples.");
  }
  return reasons;
}

function groupedFindings(baseline: SavedVulnerability[], current: SavedVulnerability[]) {
  const parents = new Map<string, string>();
  function find(id: string): string {
    let root = id;
    while (parents.get(root) !== undefined && parents.get(root) !== root) {
      root = parents.get(root)!;
    }
    let cursor = id;
    while (parents.get(cursor) !== undefined && parents.get(cursor) !== root) {
      const next = parents.get(cursor)!;
      parents.set(cursor, root);
      cursor = next;
    }
    return root;
  }
  function token(packageName: string, id: string): string {
    return JSON.stringify([packageName, id]);
  }
  for (const v of [...baseline, ...current]) {
    const ids = sorted([v.vulnId, ...v.aliases]);
    for (const id of ids) {
      const t = token(v.packageName, id);
      if (!parents.has(t)) {
        parents.set(t, t);
      }
      const a = find(token(v.packageName, ids[0]));
      const b = find(t);
      if (a !== b) {
        parents.set(b, a);
      }
    }
  }
  function collect(vulns: SavedVulnerability[]) {
    const groups = new Map<string, ComparedFinding>();
    for (const v of vulns) {
      const key = find(token(v.packageName, v.vulnId));
      const existing = groups.get(key);
      if (existing) {
        existing.advisoryIds = sorted([...existing.advisoryIds, v.vulnId, ...v.aliases]);
        existing.versions = sorted([...existing.versions, v.currentVersion]);
        if (SEVERITY[v.severity] > SEVERITY[existing.severity]) {
          existing.severity = v.severity;
        }
      } else {
        groups.set(key, {
          packageName: v.packageName,
          advisoryIds: sorted([v.vulnId, ...v.aliases]),
          versions: [v.currentVersion],
          severity: v.severity,
        });
      }
    }
    return groups;
  }
  return [collect(baseline), collect(current)] as const;
}
function findingSort(a: ComparedFinding, b: ComparedFinding): number {
  return JSON.stringify([a.packageName, a.advisoryIds]).localeCompare(
    JSON.stringify([b.packageName, b.advisoryIds]),
    "en",
  );
}

export function compareSavedReports(
  baseline: SavedReport,
  current: SavedReport,
  options: { minimumSeverity?: "high" | "critical"; failOnRegression?: boolean } = {},
): ReportComparison {
  if (
    `${baseline.repo.owner}/${baseline.repo.repo}`.toLowerCase() !==
    `${current.repo.owner}/${current.repo.repo}`.toLowerCase()
  ) {
    throw new Error("Cannot compare reports from different repositories.");
  }
  if (Date.parse(baseline.fetchedAt) > Date.parse(current.fetchedAt)) {
    throw new Error("Baseline capture time must not be later than current capture time.");
  }
  const minimumSeverity = options.minimumSeverity ?? "high";
  const warnings: string[] = [
    "Deltas are descriptive, not evidence of causality. Finding identity is package plus shared advisory IDs/aliases, not installed version.",
  ];
  const scoreReasons: string[] = [];
  if (!baseline.provenance || !current.provenance) {
    scoreReasons.push("Legacy report: producer/policy provenance unavailable.");
  }
  if (baseline.provenance && current.provenance && !same(baseline.provenance, current.provenance)) {
    scoreReasons.push("Producer, analysis mode, scoring model, or effective policy changed.");
  }
  if (
    baseline.score.confidence !== current.score.confidence ||
    baseline.score.confidence === "unknown" ||
    current.score.confidence === "unknown"
  ) {
    scoreReasons.push("Score confidence changed or unknown.");
  }
  const metrics = METRIC_KEYS.map((key) => {
    const before = baseline.metrics[key];
    const after = current.metrics[key];
    const reasons = metricReasons(before, after);
    if (reasons.length) {
      scoreReasons.push(`${key}: ${reasons.join(" ")}`);
    }
    return {
      key,
      baseline: before.value,
      current: after.value,
      delta:
        before.value === null || after.value === null
          ? null
          : +(after.value - before.value).toFixed(6),
      direction:
        key === "deploymentFrequency"
          ? ("higher-is-better" as const)
          : ("lower-is-better" as const),
      comparable: reasons.length === 0,
      reasons,
    };
  });
  warnings.push(...scoreReasons);
  const [before, after] = groupedFindings(baseline.vulnerabilities, current.vulnerabilities);
  const findings: ReportComparison["findings"] = {
    added: [],
    resolved: [],
    unchanged: [],
    escalated: [],
  };
  for (const [key, finding] of after) {
    const old = before.get(key);
    if (!old) {
      findings.added.push(finding);
    } else if (SEVERITY[finding.severity] > SEVERITY[old.severity]) {
      findings.escalated.push({ ...finding, baselineSeverity: old.severity });
    } else {
      findings.unchanged.push(finding);
    }
  }
  for (const [key, finding] of before) {
    if (!after.has(key)) {
      findings.resolved.push(finding);
    }
  }
  Object.values(findings).forEach((group) => group.sort(findingSort));
  const gateReasons: string[] = [];
  const coverageReasons: string[] = [];
  if (
    !same(baseline.scannedManifests, current.scannedManifests) ||
    baseline.scannedManifests.length === 0
  ) {
    coverageReasons.push("Scanned manifest coverage is missing or changed.");
  }
  for (const [label, report] of [
    ["Baseline", baseline],
    ["Current", current],
  ] as const) {
    if (
      !report.vulnerabilityScan ||
      report.vulnerabilityScan.status !== "complete" ||
      report.vulnerabilityScan.totalDependencies === 0
    ) {
      coverageReasons.push(`${label} lacks completed extracted-dependency query coverage.`);
    }
  }
  warnings.push(...coverageReasons);
  const candidates = [...findings.added, ...findings.escalated];
  const regressions = candidates.filter(
    (finding) => SEVERITY[finding.severity] >= SEVERITY[minimumSeverity],
  );
  // Lost severity information for an existing identity can hide an escalation,
  // just as missing severity on a new identity can hide its threshold crossing.
  const unknownCurrent = [...after.values()].some((finding) => finding.severity === "unknown");
  const enabled = options.failOnRegression === true;
  let status: ReportComparison["gate"]["status"] = "disabled";
  let exitCode: ReportComparison["exitCode"] = 0;
  if (enabled) {
    if (regressions.length) {
      status = "fail";
      exitCode = 2;
      gateReasons.push(
        `${regressions.length} new or escalated finding(s) meet the ${minimumSeverity} threshold.`,
      );
      gateReasons.push(...coverageReasons);
    } else if (coverageReasons.length || unknownCurrent) {
      status = "inconclusive";
      exitCode = 1;
      gateReasons.push(...coverageReasons);
      if (unknownCurrent) {
        gateReasons.push("Current findings with unknown severity cannot clear a severity gate.");
      }
    } else {
      status = "pass";
      gateReasons.push(
        "No new or escalated findings meet the selected severity threshold within the scanned inputs.",
      );
    }
  }
  return {
    schemaVersion: 1,
    repo: { ...current.repo },
    baseline: {
      fetchedAt: baseline.fetchedAt,
      ...(baseline.provenance ? { provenance: baseline.provenance } : {}),
    },
    current: {
      fetchedAt: current.fetchedAt,
      ...(current.provenance ? { provenance: current.provenance } : {}),
    },
    score: {
      baseline: baseline.score.score,
      current: current.score.score,
      delta: +(current.score.score - baseline.score.score).toFixed(6),
      comparable: scoreReasons.length === 0,
      reasons: scoreReasons,
    },
    metrics,
    findings,
    gate: { enabled, minimumSeverity, status, reasons: gateReasons },
    warnings: sorted(warnings),
    exitCode,
  };
}

export function renderReportComparison(result: ReportComparison): string {
  const lines = [
    `Saved report comparison: ${result.repo.owner}/${result.repo.repo}`,
    `Baseline: ${result.baseline.fetchedAt}`,
    `Current:  ${result.current.fetchedAt}`,
    `Delivery score: ${result.score.baseline} -> ${result.score.current} (delta ${result.score.delta}; ${result.score.comparable ? "same recorded basis" : "changed or incomplete basis"})`,
    `Findings: ${result.findings.added.length} added, ${result.findings.escalated.length} escalated, ${result.findings.resolved.length} no longer reported, ${result.findings.unchanged.length} unchanged`,
    `Regression gate: ${result.gate.status.toUpperCase()} (${result.gate.minimumSeverity})`,
  ];
  for (const reason of result.gate.reasons) {
    lines.push(`  ${reason}`);
  }
  for (const finding of [...result.findings.added, ...result.findings.escalated]) {
    lines.push(`  ${finding.severity}: ${finding.packageName} ${finding.advisoryIds.join(", ")}`);
  }
  for (const warning of result.warnings) {
    lines.push(`Warning: ${warning}`);
  }
  return lines.join("\n");
}
