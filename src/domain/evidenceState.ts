/**
 * Metric-level evidence vocabulary: is there enough, and is it direct.
 * See docs/glossary.md.
 */

/** Is there enough? `value` is null unless the state is "measured". */
export const METRIC_STATES = [
  "measured",
  "insufficient_sample",
  "unavailable",
  "not_applicable",
  "withheld",
] as const;
export type MetricState = (typeof METRIC_STATES)[number];

/** Proxy or direct measurement. Never called "grade". */
export const EVIDENCE_BASES = ["direct", "proxy"] as const;
export type EvidenceBasis = (typeof EVIDENCE_BASES)[number];

/** Only a measured metric carries a value. */
export function hasValue(state: MetricState): boolean {
  return state === "measured";
}
