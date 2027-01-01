// ============================================================================
// Collector: GitHub Commits
// ============================================================================

import type { Octokit } from "@octokit/rest";
import type { RepoIdentifier } from "../../shared/github.js";
import type { RawCommit } from "../../domain/evidence.js";
import type { CollectorResult } from "../../domain/collection.js";
import { complete, hasNextPage, truncated, unavailable } from "./result.js";

export async function collectCommits(
  octokit: Octokit,
  id: RepoIdentifier,
  perPage = 100,
): Promise<CollectorResult<RawCommit[]>> {
  try {
    const { data, headers } = await octokit.repos.listCommits({
      owner: id.owner,
      repo: id.repo,
      per_page: perPage,
    });
    const commits: RawCommit[] = data.map((c) => ({
      sha: c.sha,
      committed_at: c.commit.committer?.date ?? c.commit.author?.date ?? "",
      message: c.commit.message ?? "",
    }));
    return hasNextPage(headers)
      ? truncated("commits", commits, commits.length)
      : complete("commits", commits, commits.length);
  } catch (err) {
    return unavailable("commits", [], err);
  }
}
