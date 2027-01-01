import type { SourceCollection } from "./collection.js";
import type { MetricState } from "./evidenceState.js";

const WEEK_MS = 7 * 24 * 60 * 60 * 1000;

export interface ObservationWindow {
  startMs: number;
  endMs: number;
}

/** A canonical successful deployment or merged PR; repeated records share an ID. */
export interface Occurrence {
  id: number;
  atMs: number;
}

export interface ObservationRate {
  state: MetricState;
  perWeek: number | null;
  count: number | null;
}

const unavailable = (): ObservationRate => ({
  state: "unavailable",
  perWeek: null,
  count: null,
});

/**
 * Measure distinct occurrences in the half-open interval [start, end).
 * Callers must establish that collection covers the authoritative source and full
 * interval. Presence of events alone does not establish visibility or completeness.
 * A duplicate ID is counted at its earliest observed occurrence across the input.
 */
export function computeObservationRate(
  occurrences: readonly Occurrence[],
  window: ObservationWindow,
  collection: SourceCollection | undefined,
  authoritativeForWindow: boolean,
): ObservationRate {
  const duration = window.endMs - window.startMs;
  if (
    !Number.isFinite(window.startMs) ||
    !Number.isFinite(window.endMs) ||
    !Number.isFinite(duration) ||
    duration <= 0 ||
    !authoritativeForWindow ||
    collection?.state !== "complete" ||
    collection.truncated ||
    (collection.fetched !== undefined &&
      collection.requested !== undefined &&
      collection.fetched < collection.requested)
  ) {
    return unavailable();
  }

  const earliest = new Map<number, number>();
  for (const { id, atMs } of occurrences) {
    if (!Number.isSafeInteger(id) || id <= 0 || !Number.isFinite(atMs)) {
      return unavailable();
    }
    earliest.set(id, Math.min(earliest.get(id) ?? atMs, atMs));
  }
  const count = [...earliest.values()].filter(
    (atMs) => atMs >= window.startMs && atMs < window.endMs,
  ).length;
  const perWeek = count / (duration / WEEK_MS);
  if (!Number.isFinite(perWeek)) {
    return unavailable();
  }
  return { state: "measured", perWeek, count };
}
