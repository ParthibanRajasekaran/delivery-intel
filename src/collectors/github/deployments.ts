// ============================================================================
// Collector: GitHub Deployments + Deployment Statuses
// ============================================================================

import type { Octokit } from "@octokit/rest";
import type { RepoIdentifier } from "../../shared/github.js";
import type { RawDeployment, RawDeploymentStatus } from "../../domain/evidence.js";
import type { CollectorResult, ErrorKind } from "../../domain/collection.js";
import {
  classifyError,
  complete,
  hasNextPage,
  partial,
  truncated,
  unavailable,
  unavailableAs,
} from "./result.js";

export async function collectDeployments(
  octokit: Octokit,
  id: RepoIdentifier,
  perPage = 100,
): Promise<CollectorResult<RawDeployment[]>> {
  try {
    const { data, headers } = await octokit.repos.listDeployments({
      owner: id.owner,
      repo: id.repo,
      per_page: perPage,
    });
    const deployments: RawDeployment[] = data.map((d) => ({
      id: d.id,
      sha: d.sha,
      ref: d.ref,
      environment: d.environment,
      created_at: d.created_at,
      updated_at: d.updated_at,
      description: d.description ?? null,
    }));
    return hasNextPage(headers)
      ? truncated("deployments", deployments, deployments.length)
      : complete("deployments", deployments, deployments.length);
  } catch (err) {
    return unavailable("deployments", [], err);
  }
}

export async function collectDeploymentStatuses(
  octokit: Octokit,
  id: RepoIdentifier,
  deploymentIds: number[],
): Promise<CollectorResult<Map<number, RawDeploymentStatus[]>>> {
  const result = new Map<number, RawDeploymentStatus[]>();
  let failures = 0;
  let firstFailure: ErrorKind | undefined;
  // Fetch statuses for all deployments in parallel (max 20 concurrent)
  const chunks: number[][] = [];
  for (let i = 0; i < deploymentIds.length; i += 20) {
    chunks.push(deploymentIds.slice(i, i + 20));
  }
  for (const chunk of chunks) {
    await Promise.all(
      chunk.map(async (deploymentId) => {
        try {
          const { data } = await octokit.repos.listDeploymentStatuses({
            owner: id.owner,
            repo: id.repo,
            deployment_id: deploymentId,
            per_page: 10,
          });
          result.set(
            deploymentId,
            data.map((s) => ({
              id: s.id,
              deploymentId,
              state: s.state,
              environment: s.environment ?? null,
              created_at: s.created_at,
            })),
          );
        } catch (err) {
          failures += 1;
          firstFailure ??= classifyError(err);
        }
      }),
    );
  }
  const fetched = deploymentIds.length - failures;
  if (failures === 0) {
    return complete("deployments", result, fetched);
  }
  if (fetched === 0) {
    return unavailableAs("deployments", result, firstFailure ?? "unknown");
  }
  return partial("deployments", result, firstFailure ?? "unknown", fetched, deploymentIds.length);
}
