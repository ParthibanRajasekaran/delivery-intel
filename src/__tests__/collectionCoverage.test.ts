import { describe, it, expect } from "vitest";
import {
  METRIC_SOURCES,
  applyCollection,
  type CoveredMetricKey,
} from "../metrics/collectionCoverage.js";
import { computeDeploymentFrequency } from "../metrics/deploymentFrequency.js";
import { computeChangeLeadTime } from "../metrics/changeLeadTime.js";
import { computeFailedDeploymentRecoveryTime } from "../metrics/failedDeploymentRecoveryTime.js";
import { computeChangeFailRate } from "../metrics/changeFailRate.js";
import { computePipelineFailureRate } from "../metrics/pipelineFailureRate.js";
import { computeDeploymentReworkRate } from "../metrics/deploymentReworkRate.js";
import { buildRepoEvidenceProfile } from "../domain/repoProfile.js";
import type { CollectionReport, SourceCollection, SourceId } from "../domain/collection.js";
import type { MetricResult } from "../domain/metrics.js";
import { mergeCollections } from "../collectors/github/result.js";
import type { RawEvidenceBag } from "../domain/evidence.js";

const EMPTY_BAG: RawEvidenceBag = {
  deployments: [],
  deploymentStatuses: new Map(),
  workflowRuns: [],
  pullRequests: [],
  commits: [],
  manifestFiles: new Map(),
  releases: [],
  issues: [],
  contributors: [],
  branchProtection: null,
};
const profile = buildRepoEvidenceProfile(EMPTY_BAG);

const COMPUTE: Record<CoveredMetricKey, () => MetricResult<unknown>> = {
  deploymentFrequency: () => computeDeploymentFrequency([], profile),
  changeLeadTime: () => computeChangeLeadTime([], profile),
  failedDeploymentRecoveryTime: () => computeFailedDeploymentRecoveryTime([], profile),
  changeFailRate: () => computeChangeFailRate([], profile),
  pipelineFailureRate: () => computePipelineFailureRate([], profile),
  deploymentReworkRate: () => computeDeploymentReworkRate([], profile),
};

const gap = (
  source: SourceId,
  state: "partial" | "unavailable",
  extra: Partial<SourceCollection> = {},
): SourceCollection => ({
  source,
  state,
  reasons: [],
  ...(state === "unavailable" ? { errorKind: "forbidden" as const } : {}),
  ...extra,
});

/** Phrases that assert nothing exists. A failed read must never produce them. */
const ABSENCE = /\b(no|not)\b[^.]*\b(found|available)\b|\binsufficient\b|\bmissing\b/i;

const KEYS = Object.keys(METRIC_SOURCES) as CoveredMetricKey[];
const CASES = KEYS.flatMap((key) =>
  METRIC_SOURCES[key].flatMap((source) =>
    (["partial", "unavailable"] as const).map((state) => ({ key, source, state })),
  ),
);

describe("every metric x every failed source (ADR-002)", () => {
  it("covers every metric in the suite", () => {
    expect(KEYS.sort()).toEqual(Object.keys(COMPUTE).sort());
  });

  it.each(CASES)(
    "$key with $source $state and no evidence: not determined, never an absence claim",
    ({ key, source, state }) => {
      const base = COMPUTE[key]();
      const report: CollectionReport = { [source]: gap(source, state) };
      const out = applyCollection(base, key, report);
      expect(out.value).toBeNull();
      expect(out.tier).toBe("Unknown");
      expect(out.confidence).toBe("unknown");
      expect(out.caveats.join(" ")).toMatch(/^Not determined:/);
      expect(out.caveats.join(" ")).not.toMatch(ABSENCE);
    },
  );

  it.each(KEYS)("%s is untouched when every source is complete or the report is absent", (key) => {
    const base = COMPUTE[key]();
    expect(applyCollection(base, key, undefined)).toBe(base);
    const complete: CollectionReport = {};
    for (const s of METRIC_SOURCES[key]) {
      complete[s] = { source: s, state: "complete", reasons: [] };
    }
    expect(applyCollection(base, key, complete)).toBe(base);
  });
});

describe("a measured metric", () => {
  const measured: MetricResult<{ n: number }> = {
    key: "pipelineFailureRate",
    value: { n: 3 },
    tier: "High",
    confidence: "high",
    evidenceSources: ["GitHub Actions Workflow Runs"],
    caveats: ["existing caveat"],
    isInferred: false,
    coverage: { sampleSize: 30, windowDays: 30 },
    assumptions: [],
    howToImproveAccuracy: [],
  };

  it("is capped at medium by a partial source it used, and keeps its value", () => {
    const out = applyCollection(measured, "pipelineFailureRate", {
      workflowRuns: gap("workflowRuns", "partial", { truncated: true, reasons: ["TRUNCATED"] }),
    });
    expect(out.value).toEqual({ n: 3 });
    expect(out.confidence).toBe("medium");
    expect(out.caveats[0]).toBe("existing caveat");
    expect(out.caveats.join(" ")).toMatch(/only the most recent workflow runs were read/);
  });

  it("is not affected by a gap in a source it did not use", () => {
    const out = applyCollection(measured, "changeLeadTime" as CoveredMetricKey, {
      pullRequests: gap("pullRequests", "unavailable"),
    });
    expect(out).toBe(measured);
  });

  it("names the read count when known", () => {
    const out = applyCollection(measured, "pipelineFailureRate", {
      workflowRuns: gap("workflowRuns", "partial", {
        errorKind: "forbidden",
        reasons: ["FORBIDDEN"],
        fetched: 13,
        requested: 100,
      }),
    });
    expect(out.caveats.join(" ")).toMatch(/access was denied, 13 of 100 read/);
    expect(out.howToImproveAccuracy.join(" ")).toMatch(/token that can read/);
  });

  it.each([
    ["rate_limited", /rate limit/, /rate limit resets/],
    ["network", /could not be reached/, /reachable/],
  ] as const)("explains %s", (errorKind, why, fix) => {
    const out = applyCollection(measured, "pipelineFailureRate", {
      workflowRuns: gap("workflowRuns", "unavailable", { errorKind }),
    });
    expect(out.caveats.join(" ")).toMatch(why);
    expect(out.howToImproveAccuracy.join(" ")).toMatch(fix);
  });
});

describe("mergeCollections", () => {
  it("is as bad as the worse side and keeps the cause", () => {
    const a: SourceCollection = { source: "deployments", state: "complete", reasons: [] };
    const b = gap("deployments", "partial", { errorKind: "forbidden", reasons: ["FORBIDDEN"] });
    expect(mergeCollections(a, b)).toMatchObject({ state: "partial", errorKind: "forbidden" });
    expect(mergeCollections(b, a)).toMatchObject({ state: "partial", errorKind: "forbidden" });
  });

  it("keeps truncation from either side", () => {
    const a = gap("deployments", "partial", { truncated: true, reasons: ["TRUNCATED"] });
    const b = gap("deployments", "unavailable");
    expect(mergeCollections(a, b)).toMatchObject({ state: "unavailable", truncated: true });
  });
});
