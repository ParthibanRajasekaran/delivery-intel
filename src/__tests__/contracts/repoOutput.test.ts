// ============================================================================
// Contract: no per-person data in any repo output surface
// ============================================================================
// Runs the synthetic baseline repositories through every covered surface and
// asserts the output carries no person-identifying keys, no ranking language
// and none of the logins that the fixtures contain.
//
// KNOWN_VIOLATIONS is a ratchet. It lists what the product emits today. The
// test passes while the actual set equals the list, and fails when it grows
// (a new leak) or shrinks (a fix that forgot to update the list). R1-01 is
// expected to empty it.
// ============================================================================

import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import type * as githubShared from "../../shared/github.js";
import { BASELINE_NOW, buildScenarios } from "../baseline/support/scenarios";
import { createFakeOctokit, createFakeOsvFetch } from "../baseline/support/fakeOctokit";
import { forbiddenKeys, forbiddenPhrases, leakedValues } from "./forbiddenTerms";
import { COVERED_SURFACES } from "./surfaces";

let activeOctokit: ReturnType<typeof createFakeOctokit>["client"];

vi.mock("../../shared/github.js", async (importOriginal) => {
  const actual = await importOriginal<typeof githubShared>();
  return { ...actual, createOctokit: () => activeOctokit };
});

import { analyzeV2 } from "../../cli/analyzerV2";
import { renderPRComment } from "../../cli/prCommentRenderer";
import { renderVerdict } from "../../cli/verdictRenderer";
import { DEFAULT_THRESHOLDS, evaluatePolicies } from "../../domain/policy";

/** Logins present in the synthetic fixtures. None may reach any output. */
const FIXTURE_LOGINS = ["contributor-a", "contributor-b", "contributor-c"];

/** What the product emits today. R1-01 removes these. Format: scenario/surface/rule:detail */
const KNOWN_VIOLATIONS: readonly string[] = [
  "healthy-oss/json/phrase:top contributor",
  "healthy-oss/json/value:contributor-a",
  "healthy-oss/terminal/phrase:top contributor",
  "healthy-oss/terminal/value:contributor-a",
];

describe("no per-person data in repo output", () => {
  const realFetch = globalThis.fetch;
  const found: string[] = [];

  beforeAll(() => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date(BASELINE_NOW));
  });

  afterAll(() => {
    vi.useRealTimers();
    globalThis.fetch = realFetch;
  });

  for (const scenario of buildScenarios()) {
    it(`scans every surface for ${scenario.id}`, async () => {
      const fake = createFakeOctokit(scenario);
      activeOctokit = fake.client;
      globalThis.fetch = createFakeOsvFetch(scenario, []);
      const result = await analyzeV2(`fixture-org/${scenario.id}`, undefined, { mode: null });
      const policy = evaluatePolicies(
        result.metrics,
        result.vulnerabilities,
        result.scores.delivery,
        DEFAULT_THRESHOLDS,
        false,
      );
      const surfaces: Record<(typeof COVERED_SURFACES)[number], string> = {
        json: JSON.stringify({ ...result, policy }),
        terminal: renderVerdict(result, policy),
        "pr-comment": renderPRComment(result, policy),
      };
      expect(() => JSON.parse(surfaces.json)).not.toThrow();
      for (const name of COVERED_SURFACES) {
        const text = surfaces[name];
        const tag = `${scenario.id}/${name}`;
        if (name === "json") {
          for (const k of forbiddenKeys(JSON.parse(text))) {
            found.push(`${tag}/key:${k}`);
          }
        }
        for (const p of forbiddenPhrases(text)) {
          found.push(`${tag}/phrase:${p}`);
        }
        for (const v of leakedValues(text, FIXTURE_LOGINS)) {
          found.push(`${tag}/value:${v}`);
        }
      }
    });
  }

  it("matches the known-violations ratchet", () => {
    expect([...new Set(found)].sort()).toEqual([...KNOWN_VIOLATIONS].sort());
  });
});
