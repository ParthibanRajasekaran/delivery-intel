import { describe, it, expect } from "vitest";
import { capConfidence } from "../../domain/confidence.js";
import type { CollectionReport, SourceCollection } from "../../domain/collection.js";
import { SOURCE_IDS, COLLECTION_STATES } from "../../domain/collection.js";
import { hasValue, METRIC_STATES } from "../../domain/evidenceState.js";
import { METHODOLOGY_VERSION } from "../../domain/methodology.js";

const src = (
  source: SourceCollection["source"],
  state: SourceCollection["state"],
): SourceCollection => ({ source, state, reasons: [] });

describe("capConfidence", () => {
  it("leaves confidence unchanged when nothing is reported", () => {
    expect(capConfidence("high", ["deployments"], {})).toBe("high");
  });

  it("does not cap a complete source", () => {
    const c: CollectionReport = { deployments: src("deployments", "complete") };
    expect(capConfidence("high", ["deployments"], c)).toBe("high");
  });

  it("caps a partial source at medium", () => {
    const c: CollectionReport = { deployments: src("deployments", "partial") };
    expect(capConfidence("high", ["deployments"], c)).toBe("medium");
    expect(capConfidence("low", ["deployments"], c)).toBe("low");
  });

  it("drops an unavailable source to unknown", () => {
    const c: CollectionReport = { deployments: src("deployments", "unavailable") };
    expect(capConfidence("high", ["deployments"], c)).toBe("unknown");
  });

  it("uses the weakest of several required sources", () => {
    const c: CollectionReport = {
      deployments: src("deployments", "partial"),
      workflowRuns: src("workflowRuns", "unavailable"),
    };
    expect(capConfidence("high", ["deployments", "workflowRuns"], c)).toBe("unknown");
  });

  it("ignores sources the metric does not require", () => {
    const c: CollectionReport = { commits: src("commits", "unavailable") };
    expect(capConfidence("high", ["deployments"], c)).toBe("high");
  });
});

describe("vocabulary", () => {
  it("has the documented closed sets", () => {
    expect(SOURCE_IDS).toHaveLength(12);
    expect([...COLLECTION_STATES]).toEqual(["complete", "partial", "unavailable"]);
    expect([...METRIC_STATES]).toContain("withheld");
  });

  it("only a measured metric has a value", () => {
    expect(METRIC_STATES.filter(hasValue)).toEqual(["measured"]);
  });
});

describe("methodology", () => {
  it("has a non-empty version string that bumps only on methodology changes", () => {
    expect(METHODOLOGY_VERSION).toMatch(/^\d+$/);
  });
});
