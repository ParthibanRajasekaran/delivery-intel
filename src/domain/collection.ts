/**
 * Collection vocabulary: did we get the data, and if not, why not.
 *
 * Closed enums shared by collectors (which produce them), metrics (which
 * read them to cap confidence) and renderers (which explain them).
 * See docs/glossary.md and ADR-002, ADR-003, ADR-004.
 */

/** Every evidence source a metric can depend on. */
export const SOURCE_IDS = [
  "deployments",
  "workflowRuns",
  "pullRequests",
  "prFlow",
  "commits",
  "vulnerabilities",
  "repoMeta",
  "prFacts",
  "releases",
  "issues",
  "contributors",
  "manifests",
] as const;
export type SourceId = (typeof SOURCE_IDS)[number];

/** Did we get the data? */
export const COLLECTION_STATES = ["complete", "partial", "unavailable"] as const;
export type CollectionState = (typeof COLLECTION_STATES)[number];

/** Why a request failed, as a closed set. Never free text. */
export const ERROR_KINDS = [
  "forbidden",
  "not_found",
  "rate_limited",
  "network",
  "timeout",
  "schema",
  "consent",
  "unknown",
] as const;
export type ErrorKind = (typeof ERROR_KINDS)[number];

/** Machine-readable reason attached to a degraded source or metric. */
export const REASON_CODES = [
  "RATE_LIMITED",
  "FORBIDDEN",
  "TRUNCATED",
  "BELOW_MIN_SAMPLE",
  "PRIVACY_FLOOR",
  "NO_SOURCE",
  "BUDGET_SKIPPED",
  "CONSENT",
] as const;
export type ReasonCode = (typeof REASON_CODES)[number];

/** Outcome of collecting one source. */
export interface SourceCollection {
  source: SourceId;
  state: CollectionState;
  /** Set when state is not "complete". */
  errorKind?: ErrorKind;
  reasons: ReasonCode[];
  /** True when pagination or a cap stopped early. Implies state "partial". */
  truncated?: boolean;
  /** Items fetched versus requested, when the collector knows both. */
  fetched?: number;
  requested?: number;
}

/** Result of one collector: data plus how complete it is. */
export interface CollectorResult<T> {
  data: T;
  collection: SourceCollection;
}

/** The set of collection outcomes for one run, keyed by source. */
export type CollectionReport = Partial<Record<SourceId, SourceCollection>>;
