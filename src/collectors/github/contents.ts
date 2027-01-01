// ============================================================================
// Collector: GitHub Repository File Contents
// ============================================================================
// Fetches manifest files (package.json, requirements.txt, go.mod, etc.)
// needed for dependency / vulnerability scanning.
// ============================================================================

import type { Octokit } from "@octokit/rest";
import type { RepoIdentifier } from "../../shared/github.js";
import type { CollectorResult, ErrorKind } from "../../domain/collection.js";
import { classifyError, complete, partial, unavailableAs } from "./result.js";

const MANIFEST_PATHS = [
  "package.json",
  "requirements.txt",
  "go.mod",
  "Pipfile.lock",
  "poetry.lock",
  "pnpm-lock.yaml",
  "yarn.lock",
  "package-lock.json",
  "Cargo.toml",
  "pom.xml",
  "Gemfile.lock",
];

type FileOutcome = { content: string | null; failure?: ErrorKind };

async function fetchOneFile(
  octokit: Octokit,
  id: RepoIdentifier,
  path: string,
): Promise<FileOutcome> {
  try {
    const { data } = await octokit.repos.getContent({
      owner: id.owner,
      repo: id.repo,
      path,
    });
    if ("content" in data && typeof data.content === "string") {
      return { content: Buffer.from(data.content, "base64").toString("utf-8") };
    }
    return { content: null };
  } catch (err) {
    const kind = classifyError(err);
    // A missing manifest is the normal case for most repositories.
    return kind === "not_found" ? { content: null } : { content: null, failure: kind };
  }
}

/**
 * Collect all known manifest files in parallel.
 * Returns a Map of path → content for every file that was readable.
 * Missing files (404) are normal. Any other failure makes the result partial,
 * or unavailable when nothing could be read at all.
 */
export async function collectManifestFiles(
  octokit: Octokit,
  id: RepoIdentifier,
  extraPaths: string[] = [],
): Promise<CollectorResult<Map<string, string>>> {
  const paths = [...new Set([...MANIFEST_PATHS, ...extraPaths])];
  const results = await Promise.all(paths.map((p) => fetchOneFile(octokit, id, p)));
  const map = new Map<string, string>();
  let failures = 0;
  let firstFailure: ErrorKind | undefined;
  paths.forEach((p, i) => {
    const r = results[i];
    if (r.content !== null) {
      map.set(p, r.content);
    }
    if (r.failure) {
      failures += 1;
      firstFailure ??= r.failure;
    }
  });
  const answered = paths.length - failures;
  if (failures === 0) {
    return complete("manifests", map, map.size);
  }
  if (answered === 0) {
    return unavailableAs("manifests", map, firstFailure ?? "unknown");
  }
  return partial("manifests", map, firstFailure ?? "unknown", answered, paths.length);
}
