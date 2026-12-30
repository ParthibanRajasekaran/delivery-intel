import { closeSync, constants, fstatSync, openSync, readSync } from "node:fs";
import type { MetricConfidence } from "../domain/metrics.js";
import type { ReportProvenance } from "./reportProvenance.js";
import { parsePolicyConfig, resolvePolicyThresholds } from "./policyConfig.js";

export const MAX_REPORT_BYTES = 10 * 1024 * 1024;
export const METRIC_KEYS = [
  "deploymentFrequency",
  "changeLeadTime",
  "failedDeploymentRecoveryTime",
  "changeFailRate",
  "pipelineFailureRate",
  "deploymentReworkRate",
] as const;
export type Severity = "unknown" | "low" | "medium" | "high" | "critical";
export interface ComparableMetric {
  value: number | null;
  confidence: MetricConfidence;
  evidenceSources: string[];
  isInferred: boolean;
  coverage: { sampleSize: number; windowDays: number };
  signal: string | null;
}
export interface SavedVulnerability {
  packageName: string;
  currentVersion: string;
  vulnId: string;
  severity: Severity;
  aliases: string[];
}
export interface VulnerabilityScan {
  status: "complete" | "partial" | "unavailable";
  totalDependencies: number;
  queriedDependencies: number;
  failedQueries: number;
}
export interface SavedReport {
  schemaVersion: 2;
  repo: { owner: string; repo: string };
  fetchedAt: string;
  score: { score: number; confidence: MetricConfidence };
  metrics: Record<string, ComparableMetric>;
  vulnerabilities: SavedVulnerability[];
  scannedManifests: string[];
  provenance?: ReportProvenance;
  vulnerabilityScan?: VulnerabilityScan;
}

function invalid(field: string): never {
  throw new Error(`Invalid saved report field: ${field}.`);
}
function object(value: unknown, field: string): Record<string, unknown> {
  if (value === null || typeof value !== "object" || Array.isArray(value)) {
    return invalid(field);
  }
  const proto = Object.getPrototypeOf(value);
  if (proto !== Object.prototype && proto !== null) {
    return invalid(field);
  }
  const fields: Record<string, unknown> = Object.create(null);
  for (const key of Reflect.ownKeys(value)) {
    const descriptor = Object.getOwnPropertyDescriptor(value, key);
    if (typeof key !== "string" || !descriptor || !("value" in descriptor)) {
      return invalid(field);
    }
    fields[key] = descriptor.value;
  }
  return fields;
}
function text(value: unknown, field: string, max = 4096): string {
  if (typeof value !== "string" || !value.trim() || value.length > max || /\p{Cc}/u.test(value)) {
    return invalid(field);
  }
  return value;
}
function number(value: unknown, field: string, max = 1e9, integer = false): number {
  if (
    typeof value !== "number" ||
    !Number.isFinite(value) ||
    value < 0 ||
    value > max ||
    (integer && !Number.isInteger(value))
  ) {
    return invalid(field);
  }
  return value;
}
function choice<T extends string>(value: unknown, options: readonly T[], field: string): T {
  if (typeof value !== "string" || !options.includes(value as T)) {
    return invalid(field);
  }
  return value as T;
}
/** Stable UTF-16 code-unit ordering, independent of the host locale. */
export function compareReportStrings(a: string, b: string): number {
  if (a === b) {
    return 0;
  }
  return a < b ? -1 : 1;
}

function strings(value: unknown, field: string, max = 1000): string[] {
  if (!Array.isArray(value) || value.length > max) {
    return invalid(field);
  }
  return [...new Set(value.map((entry) => text(entry, field)))].sort(compareReportStrings);
}
function confidence(value: unknown, field: string): MetricConfidence {
  return choice(value, ["high", "medium", "low", "unknown"], field);
}
function timestamp(value: unknown): string {
  const date = text(value, "fetchedAt", 40);
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?Z$/u.test(date)) {
    return invalid("fetchedAt");
  }
  const time = new Date(date);
  if (!Number.isFinite(time.getTime()) || time.toISOString().slice(0, 19) !== date.slice(0, 19)) {
    return invalid("fetchedAt");
  }
  return date;
}
function metric(value: unknown, key: (typeof METRIC_KEYS)[number]): ComparableMetric {
  const raw = object(value, `metrics.${key}`);
  const coverage = object(raw.coverage, `${key}.coverage`);
  if (typeof raw.isInferred !== "boolean") {
    return invalid(`${key}.isInferred`);
  }
  const result: ComparableMetric = {
    value: null,
    confidence: confidence(raw.confidence, `${key}.confidence`),
    evidenceSources: strings(raw.evidenceSources, `${key}.evidenceSources`, 50),
    isInferred: raw.isInferred,
    coverage: {
      sampleSize: number(coverage.sampleSize, `${key}.sampleSize`, 1e9, true),
      windowDays: number(coverage.windowDays, `${key}.windowDays`, 1e6),
    },
    signal: null,
  };
  if (raw.value === null) {
    return result;
  }
  const v = object(raw.value, `${key}.value`);
  if (key === "deploymentFrequency") {
    result.value = number(v.deploymentsPerWeek, `${key}.deploymentsPerWeek`);
    result.signal = choice(
      v.signalType,
      ["deployment_statuses", "deployments_api", "workflow_runs", "merged_prs", "insufficient"],
      `${key}.signalType`,
    );
  } else if (key === "changeLeadTime") {
    result.signal = choice(
      v.primarySignal,
      ["commit_to_deploy", "pr_flow", "insufficient"],
      `${key}.primarySignal`,
    );
    const commit =
      v.commitToDeployMedianHours === null
        ? null
        : number(v.commitToDeployMedianHours, `${key}.commitToDeployMedianHours`);
    const pr =
      v.prFlowMedianHours === null ? null : number(v.prFlowMedianHours, `${key}.prFlowMedianHours`);
    result.value =
      result.signal === "commit_to_deploy" ? commit : result.signal === "pr_flow" ? pr : null;
    if (result.signal !== "insufficient" && result.value === null) {
      return invalid(`${key}.primarySignal value`);
    }
  } else if (key === "failedDeploymentRecoveryTime") {
    result.value = number(v.medianHours, `${key}.medianHours`);
    number(v.p75Hours, `${key}.p75Hours`);
    number(v.sampleSize, `${key}.sampleSize`, 1e9, true);
  } else {
    result.value = number(v.percentage, `${key}.percentage`, 100);
    const failed = key === "pipelineFailureRate" ? "failedRuns" : "reworkCount";
    const total = key === "pipelineFailureRate" ? "totalRuns" : "totalDeployments";
    const n = number(v[failed], `${key}.${failed}`, 1e9, true);
    const d = number(v[total], `${key}.${total}`, 1e9, true);
    if (n > d) {
      return invalid(`${key} counts`);
    }
  }
  return result;
}
function provenance(value: unknown): ReportProvenance {
  const p = object(value, "provenance");
  const tool = object(p.tool, "provenance.tool");
  if (
    tool.name !== "delivery-intel" ||
    p.scoringModel !== "delivery-v1" ||
    typeof p.blockingEnabled !== "boolean"
  ) {
    return invalid("provenance");
  }
  const version = text(tool.version, "provenance.tool.version", 100);
  if (!/^\d+\.\d+\.\d+(?:[-+][a-zA-Z0-9.-]+)?$/u.test(version)) {
    return invalid("provenance.tool.version");
  }
  const mode = choice(p.mode, ["oss", "adopt", "pr", "exec", "platform"], "provenance.mode");
  const config = parsePolicyConfig({ schemaVersion: 1, policy: p.policy });
  const resolved = resolvePolicyThresholds(config);
  // Provenance records effective settings, not a partial config that could acquire new defaults.
  if (!p.policy || Object.keys(resolved).some((key) => !Object.hasOwn(p.policy as object, key))) {
    return invalid("provenance.policy");
  }
  return {
    tool: { name: "delivery-intel", version },
    scoringModel: "delivery-v1",
    mode,
    policy: resolved,
    blockingEnabled: p.blockingEnabled,
  };
}
function scan(value: unknown): VulnerabilityScan {
  const raw = object(value, "vulnerabilityScan");
  const status = choice(
    raw.status,
    ["complete", "partial", "unavailable"],
    "vulnerabilityScan.status",
  );
  const totalDependencies = number(
    raw.totalDependencies,
    "vulnerabilityScan.totalDependencies",
    1e6,
    true,
  );
  const queriedDependencies = number(
    raw.queriedDependencies,
    "vulnerabilityScan.queriedDependencies",
    1e6,
    true,
  );
  const failedQueries = number(raw.failedQueries, "vulnerabilityScan.failedQueries", 1e6, true);
  if (
    queriedDependencies + failedQueries !== totalDependencies ||
    (status === "complete" && (failedQueries !== 0 || totalDependencies === 0)) ||
    (status === "partial" && (failedQueries === 0 || queriedDependencies === 0)) ||
    (status === "unavailable" && queriedDependencies !== 0)
  ) {
    return invalid("vulnerabilityScan counts/status");
  }
  return { status, totalDependencies, queriedDependencies, failedQueries };
}

export function parseSavedReport(value: unknown): SavedReport {
  const raw = object(value, "report");
  if (raw.schemaVersion !== 2) {
    return invalid("schemaVersion (expected 2)");
  }
  const repo = object(raw.repo, "repo");
  const owner = text(repo.owner, "repo.owner", 100);
  const name = text(repo.repo, "repo.repo", 100);
  if (!/^[a-zA-Z0-9_-]+$/u.test(owner) || !/^[a-zA-Z0-9_.-]+$/u.test(name)) {
    return invalid("repo slug");
  }
  const scores = object(raw.scores, "scores");
  const score = object(scores.delivery, "scores.delivery");
  const metrics = object(raw.metrics, "metrics");
  if (!Array.isArray(raw.vulnerabilities) || raw.vulnerabilities.length > 20000) {
    return invalid("vulnerabilities");
  }
  const vulnerabilities = raw.vulnerabilities.map((entry: unknown) => {
    const v = object(entry, "vulnerability");
    return {
      packageName: text(v.packageName, "vulnerability.packageName", 512),
      currentVersion: text(v.currentVersion, "vulnerability.currentVersion", 256),
      vulnId: text(v.vulnId, "vulnerability.vulnId", 256),
      severity: choice(
        v.severity,
        ["unknown", "low", "medium", "high", "critical"],
        "vulnerability.severity",
      ),
      aliases: strings(v.aliases, "vulnerability.aliases", 100),
    };
  });
  return {
    schemaVersion: 2,
    repo: { owner, repo: name },
    fetchedAt: timestamp(raw.fetchedAt),
    score: {
      score: number(score.score, "scores.delivery.score", 100),
      confidence: confidence(score.confidence, "scores.delivery.confidence"),
    },
    metrics: Object.fromEntries(METRIC_KEYS.map((key) => [key, metric(metrics[key], key)])),
    vulnerabilities,
    scannedManifests: strings(raw.scannedManifests, "scannedManifests", 1000),
    ...(raw.provenance === undefined ? {} : { provenance: provenance(raw.provenance) }),
    ...(raw.vulnerabilityScan === undefined
      ? {}
      : { vulnerabilityScan: scan(raw.vulnerabilityScan) }),
  };
}

export function loadSavedReport(path: string): SavedReport {
  let input: unknown;
  try {
    // Open nonblocking so a FIFO cannot hang the CLI. Check and read the same
    // descriptor, and cap the read even if the file grows after fstat.
    const descriptor = openSync(path, constants.O_RDONLY | constants.O_NONBLOCK);
    try {
      const stats = fstatSync(descriptor);
      if (!stats.isFile() || stats.size > MAX_REPORT_BYTES) {
        throw new Error("size");
      }
      const contents = Buffer.alloc(MAX_REPORT_BYTES + 1);
      let length = 0;
      while (length < contents.length) {
        const count = readSync(descriptor, contents, length, contents.length - length, null);
        if (count === 0) {
          break;
        }
        length += count;
      }
      if (length > MAX_REPORT_BYTES) {
        throw new Error("size");
      }
      input = JSON.parse(contents.subarray(0, length).toString("utf8"));
    } finally {
      closeSync(descriptor);
    }
  } catch {
    throw new Error(
      "Cannot read saved report: expected a readable regular JSON file no larger than 10 MiB.",
    );
  }
  return parseSavedReport(input);
}
