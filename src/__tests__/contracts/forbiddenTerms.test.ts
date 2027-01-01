import { describe, it, expect } from "vitest";
import { collectKeys, tokenizeKey } from "./keyTokenizer.js";
import { forbiddenKeys, forbiddenPhrases, leakedValues } from "./forbiddenTerms.js";

describe("tokenizeKey", () => {
  it("splits camel, snake and kebab case", () => {
    expect(tokenizeKey("topContributor")).toEqual(["top", "contributor"]);
    expect(tokenizeKey("top_contributor")).toEqual(["top", "contributor"]);
    expect(tokenizeKey("ai-authorship-pct")).toEqual(["ai", "authorship", "pct"]);
  });
});

describe("collectKeys", () => {
  it("walks nested objects and arrays", () => {
    const keys = collectKeys({ a: [{ b: 1 }], c: { d: 2 } }).map((k) => k.path);
    expect(keys).toEqual(["a", "a[].b", "c", "c.d"]);
  });
});

describe("forbiddenKeys", () => {
  it("flags person and profiling keys at any depth", () => {
    expect(forbiddenKeys({ x: { topContributorLogin: "a" } })).toEqual(["x.topContributorLogin"]);
    expect(forbiddenKeys({ ai_authorship_pct: 3 })).toEqual(["ai_authorship_pct"]);
    expect(forbiddenKeys({ reviews: [{ email: "e" }] })).toEqual(["reviews[].email"]);
  });

  it("does not flag team-level keys that only share letters with a forbidden token", () => {
    expect(forbiddenKeys({ deploymentFrequency: 1, authority: 2, sentimental: 1 })).toEqual([]);
  });
});

describe("forbiddenPhrases", () => {
  it("flags ranking and profiling language", () => {
    expect(forbiddenPhrases("See the Leaderboard")).toEqual(["leaderboard"]);
    expect(forbiddenPhrases("Top contributor this week")).toEqual(["top contributor"]);
  });

  it("does not flag ordinary words", () => {
    expect(forbiddenPhrases("lazy loading is ranked by size")).toEqual([]);
    expect(forbiddenPhrases("Deployment frequency is low")).toEqual([]);
  });
});

describe("leakedValues", () => {
  it("reports values found in text", () => {
    expect(leakedValues("by contributor-a", ["contributor-a", "other"])).toEqual(["contributor-a"]);
    expect(leakedValues("nothing", ["contributor-a"])).toEqual([]);
  });
});
