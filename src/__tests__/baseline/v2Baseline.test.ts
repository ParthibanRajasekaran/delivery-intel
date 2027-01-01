// ============================================================================
// v2 baseline characterization (R0-01)
// ============================================================================
// Records what v1.8.6 produces for a fixed set of synthetic repositories:
// the v2 JSON result, the policy result, the PR comment and the terminal
// verdict. It must stay green on unmodified product code, and any later diff
// in these snapshots has to be justified by a row in the behaviour-change
// register (docs/behaviour-changes.md).
//
// Known defects are recorded as they are today, not fixed. In particular the
// `statuses-403` and `endpoints-403` scenarios document issue #78: partial API
// failure does not lower confidence. The release that fixes it updates these
// snapshots in the same PR that carries the register row.
// ============================================================================

import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import type * as githubShared from "../../shared/github.js";
import { BASELINE_NOW, buildScenarios } from "./support/scenarios";
import { createFakeOctokit, createFakeOsvFetch } from "./support/fakeOctokit";

let activeOctokit: ReturnType<typeof createFakeOctokit>["client"];

vi.mock("../../shared/github.js", async (importOriginal) => {
  const actual = await importOriginal<typeof githubShared>();
  return { ...actual, createOctokit: () => activeOctokit };
});

import { analyzeV2 } from "../../cli/analyzerV2";
import { renderPRComment } from "../../cli/prCommentRenderer";
import { renderVerdict } from "../../cli/verdictRenderer";
import { DEFAULT_THRESHOLDS, evaluatePolicies } from "../../domain/policy";

// eslint-disable-next-line no-control-regex -- strips terminal colour codes
const ANSI = /\u001B\[[0-9;]*m/g;

describe("v2 baseline at v1.8.6", () => {
  const realFetch = globalThis.fetch;

  beforeAll(() => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date(BASELINE_NOW));
  });

  afterAll(() => {
    vi.useRealTimers();
    globalThis.fetch = realFetch;
  });

  for (const scenario of buildScenarios()) {
    describe(scenario.id, () => {
      it(`records result, policy, PR comment and verdict (${scenario.describes})`, async () => {
        const fake = createFakeOctokit(scenario);
        activeOctokit = fake.client;
        const osvCalls: string[] = [];
        globalThis.fetch = createFakeOsvFetch(scenario, osvCalls);

        const result = await analyzeV2(`fixture-org/${scenario.id}`, undefined, { mode: null });
        const policy = evaluatePolicies(
          result.metrics,
          result.vulnerabilities,
          result.scores.delivery,
          DEFAULT_THRESHOLDS,
          false,
        );

        expect(result.fetchedAt).toBe(BASELINE_NOW);
        expect(JSON.stringify({ ...result, policy }, null, 2)).toMatchSnapshot("json");
        expect(renderPRComment(result, policy)).toMatchSnapshot("pr-comment");
        // The renderer prints the fetch time in the machine locale; keep the snapshot host-independent.
        const verdict = renderVerdict(result, policy)
          .replace(ANSI, "")
          .replace(/Fetched at .*?( {2}·)/, "Fetched at <time>$1");
        expect(verdict).toMatchSnapshot("verdict");

        // Request budget today, so later pagination work shows up as a diff.
        expect({ github: fake.calls, osv: osvCalls.length }).toMatchSnapshot("requests");

        // Must never reach a real network host.
        for (const url of osvCalls) {
          expect(url.startsWith("https://api.osv.dev/")).toBe(true);
        }
      });
    });
  }
});
