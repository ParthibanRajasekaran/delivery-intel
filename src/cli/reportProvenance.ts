import type { AnalysisMode } from "../domain/forensics.js";
import type { PolicyThresholds } from "../domain/policy.js";

export interface ReportProvenance {
  tool: { name: "delivery-intel"; version: string };
  scoringModel: "delivery-v1";
  mode: AnalysisMode;
  policy: PolicyThresholds;
  blockingEnabled: boolean;
}

/** Descriptive context, not a signature or proof that a report is authentic. */
export function createReportProvenance(
  version: string,
  mode: AnalysisMode,
  policy: PolicyThresholds,
  blockingEnabled: boolean,
): ReportProvenance {
  return {
    tool: { name: "delivery-intel", version },
    scoringModel: "delivery-v1",
    mode,
    policy: { ...policy },
    blockingEnabled,
  };
}
