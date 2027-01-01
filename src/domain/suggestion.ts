/**
 * An actionable recommendation attached to an analysis.
 * Single source of truth; `cli/analyzer` and `types` re-export it.
 */
export interface Suggestion {
  category: "performance" | "reliability" | "security";
  severity: "high" | "medium" | "low";
  title: string;
  description: string;
  actionItems: string[];
}
