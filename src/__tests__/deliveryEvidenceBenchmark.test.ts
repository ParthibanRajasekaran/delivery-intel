/**
 * Synthetic comparative benchmark: known deployment observations vs PR and CI proxies.
 * No API calls, personal data, clock or external service.
 */
import { describe, expect, it } from "vitest";
import type { EvidenceEvent } from "../domain/evidence";
import type { RepoEvidenceProfile } from "../domain/repoProfile";
import { computeDeploymentFrequency } from "../metrics/deploymentFrequency";
import { computeChangeLeadTime } from "../metrics/changeLeadTime";
import { computeChangeFailRate } from "../metrics/changeFailRate";
import { computePipelineFailureRate } from "../metrics/pipelineFailureRate";
import { computeFailedDeploymentRecoveryTime } from "../metrics/failedDeploymentRecoveryTime";

const at = (hour: number) => new Date(Date.UTC(2027, 0, 1) + hour * 3_600_000).toISOString();
const sha = (id: number) => id.toString(16).padStart(40, "0");
const prs: EvidenceEvent[] = Array.from({ length: 6 }, (_, i) => ({
  type: "PullRequestMerged",
  at: at(12 + i * 24),
  openedAt: at(10 + i * 24),
  prNumber: i + 1,
  title: "Synthetic change",
  labels: [],
}));
const deployments: EvidenceEvent[] = [0, 1, 2].flatMap((i) => {
  const success = 72 + i * 72;
  return [
    { type: "CommitObserved", at: at(success - 48), sha: sha(i + 1), message: "Synthetic change" },
    {
      type: "DeploymentObserved",
      at: at(success - 1),
      deploymentId: i + 1,
      environment: "production",
      ref: "main",
      sha: sha(i + 1),
    },
    {
      type: "DeploymentStatusObserved",
      at: at(success),
      deploymentId: i + 1,
      environment: "production",
      state: "success",
    },
  ] satisfies EvidenceEvent[];
});
const runs: EvidenceEvent[] = Array.from({ length: 5 }, (_, i) => ({
  type: "WorkflowRunObserved",
  at: at(i * 24),
  runId: i + 1,
  workflowName: "CI",
  event: "push",
  status: "completed",
  conclusion: i < 2 ? "failure" : "success",
  headSha: sha(i + 1),
}));
const full: RepoEvidenceProfile = {
  hasDeploymentsApiData: true,
  hasDeploymentStatuses: true,
  hasProductionDeployments: true,
  hasActionsRuns: true,
  hasMergedPrHistory: true,
  hasCommitHistory: true,
  hasDependencyManifest: false,
  hasSufficientHistory: false,
  productionSignalStrength: "high",
};
const proxy: RepoEvidenceProfile = {
  ...full,
  hasDeploymentsApiData: false,
  hasDeploymentStatuses: false,
  hasProductionDeployments: false,
  hasCommitHistory: false,
  productionSignalStrength: "low",
};
const noEvidence: RepoEvidenceProfile = {
  ...proxy,
  hasActionsRuns: false,
  hasMergedPrHistory: false,
  productionSignalStrength: "none",
};

describe("synthetic delivery evidence benchmark", () => {
  it("separates batched production releases from merge flow", () => {
    const primary = computeDeploymentFrequency([...prs, ...deployments, ...runs], full);
    const fallback = computeDeploymentFrequency([...prs, ...runs], proxy);
    expect(primary.value).toEqual({ deploymentsPerWeek: 3.5, signalType: "deployment_statuses" });
    expect(primary.coverage).toEqual({ sampleSize: 3, windowDays: 6 });
    expect(fallback.value).toEqual({ deploymentsPerWeek: 8.4, signalType: "merged_prs" });
    expect(fallback.coverage).toEqual({ sampleSize: 6, windowDays: 5 });
    expect(fallback.confidence).toBe("low");
    expect(fallback.isInferred).toBe(true);
    // Fixed 14-day reference: 3 deployments / 2 weeks versus 6 merges / 2 weeks.
    // Current engine uses event span, not that fixed observation window (#81).
  });

  it("does not call fast PR flow commit-to-production lead time", () => {
    const primary = computeChangeLeadTime([...prs, ...deployments], full);
    const fallback = computeChangeLeadTime(prs, proxy);
    expect(primary.value).toEqual({
      commitToDeployMedianHours: 48,
      prFlowMedianHours: 2,
      primarySignal: "commit_to_deploy",
    });
    expect(fallback.value).toEqual({
      commitToDeployMedianHours: null,
      prFlowMedianHours: 2,
      primarySignal: "pr_flow",
    });
    expect(fallback.confidence).toBe("low");
  });

  it("distinguishes a deployed head from the commits included in its batch", () => {
    // Three pairs: an earlier change at t=0 and the head at t=24, deployed at t=48.
    // A graph-aware reference would see [48, 24] hours per batch, with median 36h.
    // The current normalized event contract has no ancestry edges.
    const events: EvidenceEvent[] = Array.from({ length: 3 }, (_, i) => {
      const base = i * 72;
      const head = sha(100 + i);
      return [
        { type: "CommitObserved", at: at(base), sha: sha(200 + i), message: "Earlier change" },
        { type: "CommitObserved", at: at(base + 24), sha: head, message: "Batch head" },
        {
          type: "DeploymentObserved",
          at: at(base + 47),
          deploymentId: i + 1,
          environment: "production",
          ref: "main",
          sha: head,
        },
        {
          type: "DeploymentStatusObserved",
          at: at(base + 48),
          deploymentId: i + 1,
          environment: "production",
          state: "success",
        },
      ] satisfies EvidenceEvent[];
    }).flat();
    const result = computeChangeLeadTime(events, full);
    expect(result.value?.commitToDeployMedianHours).toBe(24);
    expect(result.coverage.sampleSize).toBe(3);
    // Not equivalent to the six-commit reference population (36h median).
    expect(result.value?.commitToDeployMedianHours).not.toBe(36);
  });

  it("does not count a failed CI run as a failed production deployment", () => {
    const change = computeChangeFailRate([...deployments, ...runs], full);
    const pipeline = computePipelineFailureRate(runs, full);
    expect(change.value).toEqual({ percentage: 0, reworkCount: 0, totalDeployments: 3 });
    expect(pipeline.value).toEqual({ percentage: 40, failedRuns: 2, totalRuns: 5 });
    expect(computeChangeFailRate(runs, proxy).value).toBeNull();
  });

  it("does not interpret absent telemetry as healthy", () => {
    const frequency = computeDeploymentFrequency([], noEvidence);
    expect(frequency.tier).toBe("Unknown");
    expect(frequency.confidence).toBe("unknown");
    expect(computeChangeLeadTime([], noEvidence).value?.commitToDeployMedianHours).toBeNull();
    expect(computeChangeFailRate([], noEvidence).value).toBeNull();
    expect(computeFailedDeploymentRecoveryTime([], noEvidence).value).toBeNull();
  });
});
