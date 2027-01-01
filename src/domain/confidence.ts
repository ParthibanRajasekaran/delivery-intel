/**
 * The one place that turns collection coverage into a confidence ceiling.
 * See ADR-003.
 */
import type { CollectionReport, SourceId } from "./collection.js";
import type { MetricConfidence } from "./metrics.js";

const ORDER: readonly MetricConfidence[] = ["unknown", "low", "medium", "high"];

function lower(a: MetricConfidence, b: MetricConfidence): MetricConfidence {
  return ORDER.indexOf(a) <= ORDER.indexOf(b) ? a : b;
}

/**
 * Cap a metric's base confidence by how completely its required sources
 * were collected.
 *
 * - a required source that is missing from the report: no cap (unchanged
 *   behaviour until collectors report coverage)
 * - "complete": no cap
 * - "partial": at most "medium"
 * - "unavailable": "unknown"
 */
export function capConfidence(
  base: MetricConfidence,
  requiredSources: readonly SourceId[],
  collection: CollectionReport,
): MetricConfidence {
  let result = base;
  for (const id of requiredSources) {
    const state = collection[id]?.state;
    if (state === "partial") {
      result = lower(result, "medium");
    } else if (state === "unavailable") {
      result = lower(result, "unknown");
    }
  }
  return result;
}
