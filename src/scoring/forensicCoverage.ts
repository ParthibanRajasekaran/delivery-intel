// ============================================================================
// Forensic coverage (ADR-002)
// ============================================================================
// A forensic detector that emits nothing is ambiguous: the repo may be fine,
// or a source it reads may not have been collected. This lists the detectors
// that could not be evaluated, so verdicts never turn "did not look" into
// "looked and found nothing".
// ============================================================================

import type { CollectionReport } from "../domain/collection.js";
import type { ForensicSignal, ForensicSignalId } from "../domain/forensics.js";
import { FORENSIC_SOURCES } from "../domain/forensics.js";

const IDS = Object.keys(FORENSIC_SOURCES) as ForensicSignalId[];

/**
 * Detectors that emitted no signal and read a source that was not fully
 * collected. A detector that did emit a signal is determined by definition.
 */
export function undeterminedSignals(
  signals: readonly ForensicSignal[],
  collection: CollectionReport | undefined,
): ForensicSignalId[] {
  if (!collection) {
    return [];
  }
  const emitted = new Set(signals.map((s) => s.id));
  return IDS.filter(
    (id) =>
      !emitted.has(id) &&
      FORENSIC_SOURCES[id].some((s) => {
        const state = collection[s]?.state;
        return state === "partial" || state === "unavailable";
      }),
  );
}
