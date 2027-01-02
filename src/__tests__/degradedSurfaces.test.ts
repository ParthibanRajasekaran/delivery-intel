import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import type * as githubShared from "../shared/github.js";
import { BASELINE_NOW, buildScenarios } from "./baseline/support/scenarios";
import { createFakeOctokit, createFakeOsvFetch } from "./baseline/support/fakeOctokit";

let activeOctokit: ReturnType<typeof createFakeOctokit>["client"];

vi.mock("../shared/github.js", async (importOriginal) => {
  const actual = await importOriginal<typeof githubShared>();
  return { ...actual, createOctokit: () => activeOctokit };
});

import { analyzeV2, type AnalysisResultV2 } from "../cli/analyzerV2";
import { renderPRComment } from "../cli/prCommentRenderer";
import { renderVerdict } from "../cli/verdictRenderer";
import { DEFAULT_THRESHOLDS, evaluatePolicies } from "../domain/policy";
import {
  SOURCE_IDS,
  type CollectionReport,
  type SourceCollection,
  type SourceId,
} from "../domain/collection";
import {
  NOT_RELIABLY_EVALUATED,
  coverageExitCode,
  describeGap,
  summarizeCoverage,
} from "../domain/coverageSummary";

// eslint-disable-next-line no-control-regex -- strips terminal colour codes
const ANSI = /\u001B\[[0-9;]*m/g;

const gap = (source: SourceCollection["source"], state: "partial" | "unavailable") =>
  ({ source, state, errorKind: "forbidden", reasons: ["FORBIDDEN"] }) as SourceCollection;

describe("summarizeCoverage", () => {
  it("is not degraded when nothing was reported or everything is complete", () => {
    expect(summarizeCoverage(undefined)).toEqual({ degraded: false, sources: [] });
    expect(summarizeCoverage({})).toEqual({ degraded: false, sources: [] });
    const all: CollectionReport = Object.fromEntries(
      SOURCE_IDS.map((s) => [s, { source: s, state: "complete", reasons: [] }]),
    );
    expect(summarizeCoverage(all).degraded).toBe(false);
  });

  it.each(
    SOURCE_IDS.flatMap((s) =>
      (["partial", "unavailable"] as const).map((st): [SourceId, "partial" | "unavailable"] => [
        s,
        st,
      ]),
    ),
  )("%s %s marks the run degraded and is listed", (source, state) => {
    const summary = summarizeCoverage({ [source]: gap(source, state) });
    expect(summary.degraded).toBe(true);
    expect(summary.sources.map((c) => c.source)).toEqual([source]);
  });

  it("lists gaps in the fixed source order, whatever order they were reported in", () => {
    const summary = summarizeCoverage({
      manifests: gap("manifests", "partial"),
      deployments: gap("deployments", "partial"),
    });
    expect(summary.sources.map((c) => c.source)).toEqual(["deployments", "manifests"]);
  });
});

describe("describeGap", () => {
  it("names the cause and the read count, and never prints free text from the source", () => {
    const text = describeGap({ ...gap("deployments", "partial"), fetched: 13, requested: 100 });
    expect(text).toBe("deployments partly read (access denied, 13 of 100 read)");
    expect(describeGap(gap("pullRequests", "unavailable"))).toBe(
      "pull requests unavailable (access denied)",
    );
  });
});

describe("coverageExitCode", () => {
  const degraded = summarizeCoverage({ commits: gap("commits", "partial") });
  const clean = summarizeCoverage({});
  it("is 3 only when strict and degraded", () => {
    expect(coverageExitCode(true, degraded)).toBe(3);
    expect(coverageExitCode(false, degraded)).toBe(0);
    expect(coverageExitCode(true, clean)).toBe(0);
    expect(coverageExitCode(false, clean)).toBe(0);
  });
});

describe("renderers on a real analysis", () => {
  const realFetch = globalThis.fetch;
  const results = new Map<string, AnalysisResultV2>();

  beforeAll(async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date(BASELINE_NOW));
    for (const scenario of buildScenarios().filter((s) =>
      ["healthy-oss", "statuses-403"].includes(s.id),
    )) {
      activeOctokit = createFakeOctokit(scenario).client;
      globalThis.fetch = createFakeOsvFetch(scenario, []);
      results.set(scenario.id, await analyzeV2(`fixture-org/${scenario.id}`, undefined));
    }
  });

  afterAll(() => {
    vi.useRealTimers();
    globalThis.fetch = realFetch;
  });

  const policyFor = (r: AnalysisResultV2, block = false) =>
    evaluatePolicies(
      r.metrics,
      r.vulnerabilities,
      r.scores.delivery,
      block ? { ...DEFAULT_THRESHOLDS, blockBelowScore: 101 } : DEFAULT_THRESHOLDS,
      block,
    );

  it("reports a fully read repo as not degraded and prints no banner anywhere", () => {
    const r = results.get("healthy-oss")!;
    expect(r.coverage).toEqual({ degraded: false, sources: [] });
    expect(renderPRComment(r, policyFor(r))).not.toContain(NOT_RELIABLY_EVALUATED);
    expect(renderVerdict(r, policyFor(r))).not.toContain(NOT_RELIABLY_EVALUATED);
  });

  it("reports the partial read in JSON, the terminal and the PR comment", () => {
    const r = results.get("statuses-403")!;
    expect(r.coverage.degraded).toBe(true);
    const terminal = renderVerdict(r, policyFor(r)).replace(ANSI, "");
    const comment = renderPRComment(r, policyFor(r));
    for (const text of [terminal, comment]) {
      expect(text).toContain(NOT_RELIABLY_EVALUATED);
      expect(text).toContain("deployments partly read");
    }
    // The banner leads: it comes before any policy section in the terminal.
    expect(terminal.indexOf(NOT_RELIABLY_EVALUATED)).toBeLessThan(terminal.indexOf("POLICY"));
    // A green "stable" claim must not survive a partial read.
    expect(comment).not.toContain("Delivery health is stable");
  });

  it("keeps BLOCKED as the verdict when a rule blocks, and still lists the gaps", () => {
    const r = results.get("statuses-403")!;
    const comment = renderPRComment(r, policyFor(r, true));
    expect(comment).toContain("BLOCKED");
    expect(comment).toContain("deployments partly read");
  });

  it("gives no number or tier for a metric that could not be determined", () => {
    const r = results.get("statuses-403")!;
    const undetermined = Object.values(r.metrics).filter((m) => m.value === null);
    expect(undetermined.length).toBeGreaterThan(0);
    for (const m of undetermined) {
      expect(m.confidence).toBe("unknown");
    }
  });
});
