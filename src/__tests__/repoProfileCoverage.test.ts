import { describe, expect, it } from "vitest";
import {
  PROFILE_FLAG_SOURCES,
  buildRepoEvidenceProfile,
  type ProfileFlag,
} from "../domain/repoProfile.js";
import type { CollectionReport, SourceId } from "../domain/collection.js";
import type { RawEvidenceBag } from "../domain/evidence.js";

const bag = (collection?: CollectionReport): RawEvidenceBag => ({
  deployments: [],
  deploymentStatuses: new Map(),
  workflowRuns: [],
  pullRequests: [],
  commits: [],
  manifestFiles: new Map(),
  releases: [],
  issues: [],
  contributors: [],
  branchProtection: null,
  ...(collection ? { collection } : {}),
});

const gap = (source: SourceId, state: "partial" | "unavailable") => ({
  [source]: { source, state, reasons: [] as never[] },
});

const FLAGS = Object.keys(PROFILE_FLAG_SOURCES) as ProfileFlag[];

describe("repo profile coverage", () => {
  it("lists nothing when every source was read or no report exists", () => {
    expect(buildRepoEvidenceProfile(bag()).undetermined).toEqual([]);
    expect(buildRepoEvidenceProfile(bag({})).undetermined).toEqual([]);
  });

  it.each(
    FLAGS.flatMap((flag) =>
      PROFILE_FLAG_SOURCES[flag].flatMap((src) =>
        (["partial", "unavailable"] as const).map((st): [ProfileFlag, SourceId, string] => [
          flag,
          src,
          st,
        ]),
      ),
    ),
  )("%s is undetermined when %s is %s and the flag is false", (flag, src, state) => {
    const profile = buildRepoEvidenceProfile(bag(gap(src, state as "partial" | "unavailable")));
    expect(profile[flag]).toBe(false);
    expect(profile.undetermined).toContain(flag);
  });

  it("does not mark a flag undetermined when the data was found despite a gap", () => {
    const raw = bag(gap("commits", "partial"));
    raw.commits = [{ sha: "a", commit: { author: { date: "2026-01-01T00:00:00Z" } } }] as never;
    const profile = buildRepoEvidenceProfile(raw);
    expect(profile.hasCommitHistory).toBe(true);
    expect(profile.undetermined).not.toContain("hasCommitHistory");
  });

  it("leaves unrelated flags alone", () => {
    const profile = buildRepoEvidenceProfile(bag(gap("manifests", "unavailable")));
    expect(profile.undetermined).toEqual(["hasDependencyManifest"]);
  });
});
