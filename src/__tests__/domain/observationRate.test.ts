import assert from "node:assert/strict";
import { describe, it } from "vitest";
import { computeObservationRate } from "../../domain/observationRate.js";
import type { SourceCollection } from "../../domain/collection.js";

const day = 86_400_000;
const startMs = Date.UTC(2026, 0, 1);
const window = { startMs, endMs: startMs + 28 * day };
const complete: SourceCollection = { source: "deployments", state: "complete", reasons: [] };
const events = [
  { id: 1, atMs: startMs },
  { id: 2, atMs: startMs + day },
  { id: 3, atMs: startMs + 2 * day },
];
const unknown = { state: "unavailable", perWeek: null, count: null };

describe("observation rate", () => {
  it("does not conflate missing evidence with confirmed zero", () => {
    assert.deepEqual(computeObservationRate([], window, undefined, true), unknown);
    assert.deepEqual(computeObservationRate([], window, complete, false), unknown);
    assert.deepEqual(computeObservationRate([], window, complete, true), {
      state: "measured",
      perWeek: 0,
      count: 0,
    });
  });

  it("uses the complete 28-day window for clustered events and a single event", () => {
    assert.equal(computeObservationRate(events, window, complete, true).perWeek, 0.75);
    assert.equal(computeObservationRate(events.slice(0, 1), window, complete, true).perWeek, 0.25);
  });

  it("measures PR flow separately from a batched deployment", () => {
    const week = { startMs, endMs: startMs + 7 * day };
    const prSource: SourceCollection = { ...complete, source: "pullRequests" };
    assert.equal(computeObservationRate(events, week, prSource, true).perWeek, 3);
    assert.equal(computeObservationRate(events.slice(0, 1), week, complete, true).perWeek, 1);
  });

  it("returns unknown for partial, capped or internally incomplete collection", () => {
    assert.deepEqual(
      computeObservationRate([], window, { ...complete, state: "partial" }, true),
      unknown,
    );
    assert.deepEqual(
      computeObservationRate([], window, { ...complete, truncated: true }, true),
      unknown,
    );
    assert.deepEqual(
      computeObservationRate([], window, { ...complete, fetched: 1, requested: 2 }, true),
      unknown,
    );
  });

  it("rejects zero-length, reversed and non-finite observation windows", () => {
    for (const endMs of [startMs, startMs - day, NaN, Infinity]) {
      assert.deepEqual(computeObservationRate(events, { startMs, endMs }, complete, true), unknown);
    }
  });

  it("uses half-open boundaries and deduplicates repeated successful status records", () => {
    const repeated = [
      { id: 1, atMs: startMs + 3 * day },
      ...events,
      { id: 4, atMs: startMs - day },
      { id: 4, atMs: startMs + day },
      { id: 5, atMs: window.endMs },
    ];
    assert.equal(computeObservationRate(repeated, window, complete, true).count, 3);
  });

  it("rejects malformed occurrence identities and times rather than manufacturing zero", () => {
    for (const invalid of [
      { id: 0, atMs: startMs },
      { id: 1, atMs: NaN },
    ]) {
      assert.deepEqual(computeObservationRate([invalid], window, complete, true), unknown);
    }
  });
});
