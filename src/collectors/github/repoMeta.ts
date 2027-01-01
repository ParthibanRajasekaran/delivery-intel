// ============================================================================
// Collector: GitHub Contributors + Branch Protection
// ============================================================================

import type { Octokit } from "@octokit/rest";
import type { RepoIdentifier } from "../../shared/github.js";
import type { RawContributor, RawBranchProtection } from "../../domain/evidence.js";
import type { CollectorResult } from "../../domain/collection.js";
import {
  classifyError,
  complete,
  hasNextPage,
  truncated,
  unavailable,
  unavailableAs,
} from "./result.js";

export async function collectContributors(
  octokit: Octokit,
  id: RepoIdentifier,
): Promise<CollectorResult<RawContributor[]>> {
  try {
    const { data, headers } = await octokit.repos.listContributors({
      owner: id.owner,
      repo: id.repo,
      per_page: 100,
    });
    // An empty repository answers 204 with no body: a complete "no contributors".
    const contributors: RawContributor[] = (Array.isArray(data) ? data : []).map((c) => ({
      login: c.login ?? "unknown",
      contributions: c.contributions,
    }));
    return hasNextPage(headers)
      ? truncated("contributors", contributors, contributors.length)
      : complete("contributors", contributors, contributors.length);
  } catch (err) {
    return unavailable("contributors", [], err);
  }
}

export async function collectBranchProtection(
  octokit: Octokit,
  id: RepoIdentifier,
  branch = "main",
): Promise<CollectorResult<RawBranchProtection | null>> {
  try {
    const { data } = await octokit.repos.getBranchProtection({
      owner: id.owner,
      repo: id.repo,
      branch,
    });
    const protection: RawBranchProtection = {
      protected: true,
      requiredReviewers: data.required_pull_request_reviews?.required_approving_review_count ?? 0,
      requireStatusChecks:
        data.required_status_checks !== null && data.required_status_checks !== undefined,
      enforceAdmins: data.enforce_admins?.enabled ?? false,
      requireUpToDate: data.required_status_checks?.strict ?? false,
    };
    return complete("repoMeta", protection);
  } catch (err) {
    const kind = classifyError(err);
    if (kind === "not_found") {
      // Optional source: an unprotected branch answers 404. That is a complete "none".
      return complete("repoMeta", null);
    }
    if (kind === "forbidden") {
      // The token cannot read protection settings. The answer is unknown, not "none".
      return {
        data: null,
        collection: {
          source: "repoMeta",
          state: "partial",
          errorKind: kind,
          reasons: ["FORBIDDEN"],
        },
      };
    }
    return unavailableAs("repoMeta", null, kind);
  }
}
