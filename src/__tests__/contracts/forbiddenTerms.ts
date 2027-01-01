import { collectKeys, tokenizeKey } from "./keyTokenizer.js";

/**
 * Team-level only: no output may carry a per-person field or language that
 * ranks or profiles individuals. These lists are the single source for every
 * contract test.
 */
export const PERSON_KEY_TOKENS = [
  "login",
  "username",
  "email",
  "avatar",
  "committer",
  "contributor",
  "contributors",
] as const;

export const PROFILING_KEY_TOKENS = ["burnout", "sentiment", "authorship"] as const;

const FORBIDDEN_KEY_TOKENS: ReadonlySet<string> = new Set([
  ...PERSON_KEY_TOKENS,
  ...PROFILING_KEY_TOKENS,
]);

/** Whole-word phrases that rank or profile people. Matched case-insensitively. */
export const FORBIDDEN_PHRASES = [
  "leaderboard",
  "top contributor",
  "burnout",
  "sentiment",
  "underperform",
  "underperformer",
  "underperforming",
  "productivity score",
] as const;

export function forbiddenKeys(json: unknown): string[] {
  return collectKeys(json)
    .filter(({ key }) => tokenizeKey(key).some((t) => FORBIDDEN_KEY_TOKENS.has(t)))
    .map(({ path }) => path);
}

export function forbiddenPhrases(text: string): string[] {
  const lower = text.toLowerCase();
  return FORBIDDEN_PHRASES.filter((p) => new RegExp(`\\b${p}\\b`).test(lower));
}

/** Literal values (for example a login) that must not appear anywhere. */
export function leakedValues(text: string, values: readonly string[]): string[] {
  return values.filter((v) => v.length > 0 && text.includes(v));
}
