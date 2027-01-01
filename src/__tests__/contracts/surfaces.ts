/**
 * Registry of every place delivery-intel writes output a person can read or
 * a machine can parse. Contract tests iterate this list, so a new surface
 * must be added here to be covered.
 */
export const COVERED_SURFACES = ["json", "terminal", "pr-comment"] as const;
export type CoveredSurface = (typeof COVERED_SURFACES)[number];

/** Surfaces that exist but are not yet exercised, with the release that adds coverage. */
export const PENDING_SURFACES: Record<string, string> = {
  "step-summary": "R1 (classic engine only today)",
  stderr: "R1-16 egress and token-canary suite",
  debug: "R1-16 egress and token-canary suite",
  annotations: "R1",
  "llm-body": "R4",
  compare: "R2",
  ledger: "R2",
};
