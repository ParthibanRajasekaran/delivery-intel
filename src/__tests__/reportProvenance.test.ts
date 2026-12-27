import { describe, expect, it } from "vitest";
import { createReportProvenance } from "../cli/reportProvenance.js";
import { resolvePolicyThresholds } from "../cli/policyConfig.js";

describe("report provenance", () => {
  it("records tool, model, mode and effective policy without including external context", () => {
    const policy = resolvePolicyThresholds(undefined, 72);
    const provenance = createReportProvenance("1.9.0", "adopt", policy, false);
    expect(provenance).toEqual({
      tool: { name: "delivery-intel", version: "1.9.0" },
      scoringModel: "delivery-v1",
      mode: "adopt",
      policy,
      blockingEnabled: false,
    });
    expect(provenance.policy).not.toBe(policy);
    expect(provenance).not.toHaveProperty("fetchedAt");
    expect(provenance).not.toHaveProperty("token");
    expect(provenance).not.toHaveProperty("configPath");
  });

  it("keeps captured policy stable when its source object is later changed", () => {
    const policy = resolvePolicyThresholds();
    const provenance = createReportProvenance("1.9.0", "oss", policy, true);
    policy.warnRecoveryHours = 1;
    expect(provenance.policy.warnRecoveryHours).toBe(24);
    expect(provenance.blockingEnabled).toBe(true);
  });
});
