/**
 * Run-level view of the collection report: was everything read, and if not,
 * which sources fell short and why. Reasons are closed codes, never free text.
 */

import {
  SOURCE_IDS,
  type CollectionReport,
  type SourceCollection,
  type SourceId,
} from "./collection.js";

export interface CoverageSummary {
  /** True when at least one source was not fully read. */
  degraded: boolean;
  /** Sources that were partial or unavailable, in a fixed order. */
  sources: SourceCollection[];
}

export function summarizeCoverage(collection: CollectionReport | undefined): CoverageSummary {
  const sources = SOURCE_IDS.flatMap((id) => {
    const c = collection?.[id];
    return c && c.state !== "complete" ? [c] : [];
  });
  return { degraded: sources.length > 0, sources };
}

const SOURCE_LABEL: Record<SourceId, string> = {
  deployments: "deployments",
  workflowRuns: "workflow runs",
  pullRequests: "pull requests",
  prFlow: "pull request flow",
  commits: "commits",
  vulnerabilities: "vulnerability data",
  repoMeta: "repository settings",
  prFacts: "pull request details",
  releases: "releases",
  issues: "issues",
  contributors: "contributors",
  manifests: "dependency manifests",
};

const CAUSE: Record<string, string> = {
  rate_limited: "rate limited",
  forbidden: "access denied",
  not_found: "not found",
  network: "network error",
  timeout: "timed out",
  schema: "unexpected response",
  consent: "no consent",
  unknown: "unknown error",
};

/** One plain-text line per degraded source, for banners in every surface. */
export function describeGap(c: SourceCollection): string {
  const label = SOURCE_LABEL[c.source];
  const cause = c.errorKind ? CAUSE[c.errorKind] : c.truncated ? "truncated" : "incomplete";
  const count =
    c.state === "partial" && c.fetched !== undefined && c.requested !== undefined
      ? `, ${c.fetched} of ${c.requested} read`
      : "";
  return `${label} ${c.state === "unavailable" ? "unavailable" : "partly read"} (${cause}${count})`;
}

export const NOT_RELIABLY_EVALUATED = "NOT RELIABLY EVALUATED";

/** Exit code 3 only when the caller opted in and something was not fully read. */
export function coverageExitCode(strict: boolean, summary: CoverageSummary): 0 | 3 {
  return strict && summary.degraded ? 3 : 0;
}
