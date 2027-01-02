import { describe, it, expect } from "vitest";
import { undeterminedSignals } from "../scoring/forensicCoverage.js";
import { FORENSIC_SOURCES, FORENSIC_LABEL } from "../domain/forensics.js";
import type { ForensicSignal, ForensicSignalId } from "../domain/forensics.js";
import type { CollectionReport, SourceId } from "../domain/collection.js";

const ids = Object.keys(FORENSIC_SOURCES) as ForensicSignalId[];
const signal = (id: ForensicSignalId): ForensicSignal => ({
  id,
  title: id,
  severity: "info",
  evidence: "e",
  metric: null,
  threshold: 0,
  recommendation: "r",
});
const report = (
  source: SourceId,
  state: "complete" | "partial" | "unavailable",
): CollectionReport => ({
  [source]: { source, state, reasons: [] },
});

describe("undeterminedSignals", () => {
  it("has a source list and a label for every detector", () => {
    expect(Object.keys(FORENSIC_LABEL).sort()).toEqual([...ids].sort());
    for (const id of ids) {
      expect(FORENSIC_SOURCES[id].length).toBeGreaterThan(0);
    }
  });

  it("is empty without a report", () => {
    expect(undeterminedSignals([], undefined)).toEqual([]);
  });

  const cases = ids.flatMap((id) =>
    FORENSIC_SOURCES[id].flatMap((source) =>
      (["partial", "unavailable"] as const).map((state) => ({ id, source, state })),
    ),
  );

  it.each(cases)(
    "$id is undetermined when $source is $state and it emitted nothing",
    ({ id, source, state }) => {
      expect(undeterminedSignals([], report(source, state))).toContain(id);
    },
  );

  it.each(ids)("%s is determined when it emitted a signal, whatever the report", (id) => {
    const source = FORENSIC_SOURCES[id][0];
    expect(undeterminedSignals([signal(id)], report(source, "unavailable"))).not.toContain(id);
  });

  it.each(ids)("%s is determined when every source is complete", (id) => {
    const source = FORENSIC_SOURCES[id][0];
    expect(undeterminedSignals([], report(source, "complete"))).not.toContain(id);
  });
});
