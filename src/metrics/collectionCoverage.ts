// ============================================================================
// Collection coverage for metrics (ADR-002, ADR-003)
// ============================================================================
// A metric computed from an incomplete source must not read as "no data" or
// "all good". This is the one place that turns the collection report into:
//   - a withheld result when nothing was measured and a source was not fully
//     read (absence cannot be claimed), and
//   - a confidence ceiling when something was measured from partial data.
// ============================================================================

import type {
  CollectionReport,
  ErrorKind,
  SourceCollection,
  SourceId,
} from "../domain/collection.js";
import { capConfidence } from "../domain/confidence.js";
import type { MetricResult } from "../domain/metrics.js";

/**
 * Sources each metric can draw on. A metric may fall back between them, so
 * these are any-of, not all-of.
 */
export const METRIC_SOURCES = {
  deploymentFrequency: ["deployments", "workflowRuns", "pullRequests"],
  changeLeadTime: ["deployments", "pullRequests", "commits"],
  failedDeploymentRecoveryTime: ["deployments", "workflowRuns"],
  changeFailRate: ["deployments", "pullRequests"],
  pipelineFailureRate: ["workflowRuns"],
  deploymentReworkRate: ["deployments", "pullRequests"],
} as const satisfies Record<string, readonly SourceId[]>;

export type CoveredMetricKey = keyof typeof METRIC_SOURCES;

const SOURCE_LABEL: Record<string, string> = {
  deployments: "deployments",
  workflowRuns: "workflow runs",
  pullRequests: "pull requests",
  commits: "commits",
};

/** How a metric's evidenceSources text names each source. */
const USED_BY_LABEL: Partial<Record<SourceId, RegExp>> = {
  deployments: /deployment/i,
  workflowRuns: /workflow runs/i,
  pullRequests: /pull requests/i,
  commits: /commits/i,
};

function usedBy(result: { evidenceSources: string[] }, id: SourceId): boolean {
  const pattern = USED_BY_LABEL[id];
  return pattern ? result.evidenceSources.some((e) => pattern.test(e)) : false;
}

function describeGap(id: SourceId, c: SourceCollection): string {
  const label = SOURCE_LABEL[id] ?? id;
  if (c.truncated) {
    return `only the most recent ${label} were read`;
  }
  const causes: Partial<Record<ErrorKind, string>> = {
    forbidden: "access was denied",
    rate_limited: "the GitHub rate limit was hit",
    not_found: "it was not found",
    network: "GitHub could not be reached",
    timeout: "the request timed out",
  };
  const why = c.errorKind ? (causes[c.errorKind] ?? "the request failed") : "it was incomplete";
  const count =
    c.fetched !== undefined && c.requested !== undefined
      ? `, ${c.fetched} of ${c.requested} read`
      : "";
  return `${label} could not be fully read (${why}${count})`;
}

function advice(gaps: SourceCollection[]): string[] {
  const out = new Set<string>();
  for (const g of gaps) {
    if (g.truncated) {
      out.add("Only the most recent items were read. Older history is not reflected.");
    } else if (g.errorKind === "rate_limited") {
      out.add("Re-run with a GitHub token, or after the rate limit resets.");
    } else if (g.errorKind === "forbidden") {
      out.add(
        "Use a token that can read this repository's Actions, Deployments and Pull requests.",
      );
    } else {
      out.add("Re-run when GitHub is reachable.");
    }
  }
  return [...out];
}

/**
 * Apply the collection report to one metric result.
 *
 * - every source complete (or no report): returned unchanged
 * - nothing was measured and a source was not fully read: a "not determined"
 *   result, never an absence claim
 * - something was measured from partial data: confidence is capped and the
 *   gap is named in the caveats
 */
export function applyCollection<T>(
  result: MetricResult<T>,
  key: CoveredMetricKey,
  collection: CollectionReport | undefined,
): MetricResult<T> {
  if (!collection) {
    return result;
  }
  const sources: readonly SourceId[] = METRIC_SOURCES[key];
  const gaps = sources.flatMap((id) => {
    const c = collection[id];
    return c && c.state !== "complete" ? [{ id, c }] : [];
  });
  if (gaps.length === 0) {
    return result;
  }

  const notes = gaps.map((g) => describeGap(g.id, g.c));
  const measured = result.value !== null && result.confidence !== "unknown";

  if (!measured) {
    return {
      ...result,
      value: null,
      tier: "Unknown",
      confidence: "unknown",
      caveats: [`Not determined: ${notes.join("; ")}.`],
      isInferred: false,
      coverage: { sampleSize: 0, windowDays: result.coverage.windowDays },
      assumptions: [],
      howToImproveAccuracy: advice(gaps.map((g) => g.c)),
    };
  }

  // A measured value is only weakened by gaps in the sources it used. A
  // fallback that was never needed does not matter.
  const relevant = gaps.filter((g) => usedBy(result, g.id));
  if (relevant.length === 0) {
    return result;
  }
  // Treat any gap as partial: the value exists, but the missing part could change it.
  const asPartial: CollectionReport = {};
  for (const g of relevant) {
    asPartial[g.id] = { ...g.c, state: "partial" };
  }
  return {
    ...result,
    confidence: capConfidence(result.confidence, sources, asPartial),
    caveats: [
      ...result.caveats,
      `Partial data: ${relevant.map((g) => describeGap(g.id, g.c)).join("; ")}.`,
    ],
    howToImproveAccuracy: [...result.howToImproveAccuracy, ...advice(relevant.map((g) => g.c))],
  };
}
