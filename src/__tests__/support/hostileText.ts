/**
 * Hostile strings for output and egress tests. Built at runtime so no
 * literal token or control character appears in the repository, which keeps
 * secret scanning and the fixture scan quiet.
 */

export const CANARY_TOKEN = "ghp_" + "Canary".repeat(6);
export const CANARY_FINE_GRAINED = "github_pat_" + "Canary".repeat(10);
export const CANARY_LOGIN = "canary-" + "login-" + "zz";
export const CANARY_EMAIL = "canary" + "@" + "example.invalid";

/** Right-to-left override, used to visually reverse text. */
export const BIDI_OVERRIDE = "\u202E";
export const ZERO_WIDTH = "\u200B";
export const ANSI_RED = "\u001b[31m";
/** A GitHub Actions workflow command that would run if echoed to stdout. */
export const WORKFLOW_COMMAND = "::error::" + "pwn";

export const HOSTILE_STRINGS: readonly string[] = [
  CANARY_TOKEN,
  CANARY_FINE_GRAINED,
  `${BIDI_OVERRIDE}evil`,
  `zero${ZERO_WIDTH}width`,
  `${ANSI_RED}red`,
  WORKFLOW_COMMAND,
  "[click](javascript:alert(1))",
  "<img src=x onerror=alert(1)>",
  "| a | b |\n|---|---|",
];
