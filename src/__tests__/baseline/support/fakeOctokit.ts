// ============================================================================
// Fake Octokit for the baseline harness (R0-01)
// ============================================================================
// Implements only the calls the v2 collectors make. Every call is counted so
// later releases can assert request budgets against the same scenarios.
// ============================================================================

import type { Octokit } from "@octokit/rest";
import type { Scenario } from "./scenarios.js";

export interface FakeOctokit {
  client: Octokit;
  /** method name -> number of calls */
  calls: Record<string, number>;
}

function httpError(status: number, message: string): Error {
  return Object.assign(new Error(message), { status });
}

export function createFakeOctokit(s: Scenario): FakeOctokit {
  const calls: Record<string, number> = {};

  function wrap<A extends unknown[], R>(name: string, fn: (...args: A) => R) {
    return async (...args: A): Promise<{ data: Awaited<R> }> => {
      calls[name] = (calls[name] ?? 0) + 1;
      const failure = s.endpointFailures[name];
      if (failure) {
        throw httpError(failure.status, failure.message);
      }
      return { data: (await fn(...args)) as Awaited<R> };
    };
  }

  const api = {
    repos: {
      listDeployments: wrap("repos.listDeployments", () => s.deployments),
      listDeploymentStatuses: wrap(
        "repos.listDeploymentStatuses",
        (p: { deployment_id: number }) => {
          if (s.statusFailures.has(p.deployment_id)) {
            throw httpError(403, "Resource not accessible by integration");
          }
          return s.statuses[p.deployment_id] ?? [];
        },
      ),
      listCommits: wrap("repos.listCommits", () => s.commits),
      listReleases: wrap("repos.listReleases", () => s.releases),
      listContributors: wrap("repos.listContributors", () => s.contributors),
      getBranchProtection: wrap("repos.getBranchProtection", () => {
        if (s.branchProtection === "none") {
          throw httpError(404, "Branch not protected");
        }
        return s.branchProtection;
      }),
      getContent: wrap("repos.getContent", (p: { path: string }) => {
        const content = s.manifests[p.path];
        if (content === undefined) {
          throw httpError(404, "Not Found");
        }
        return { content: Buffer.from(content, "utf-8").toString("base64") };
      }),
    },
    actions: {
      listWorkflowRunsForRepo: wrap("actions.listWorkflowRunsForRepo", () => ({
        workflow_runs: s.workflowRuns,
      })),
    },
    pulls: { list: wrap("pulls.list", () => s.pullRequests) },
    issues: { listForRepo: wrap("issues.listForRepo", () => s.issues) },
  };

  return { client: api as unknown as Octokit, calls };
}

/**
 * Stub for global fetch that answers the OSV batch and single endpoints from
 * the scenario, and fails loudly on any other URL so an accidental real
 * network call cannot hide inside a baseline.
 */
export function createFakeOsvFetch(s: Scenario, seen: string[]): typeof fetch {
  return (async (input: unknown, init?: { body?: string }) => {
    const url = String(input);
    seen.push(url);
    if (!url.startsWith("https://api.osv.dev/")) {
      throw new Error(`Unexpected network call in baseline test: ${url}`);
    }
    const body = JSON.parse(init?.body ?? "{}") as {
      queries?: Array<{ package: { name: string } }>;
      package?: { name: string };
    };
    const json = body.queries
      ? { results: body.queries.map((q) => ({ vulns: s.osv[q.package.name] ?? [] })) }
      : { vulns: s.osv[body.package?.name ?? ""] ?? [] };
    return {
      ok: true,
      status: 200,
      json: async () => json,
    } as Response;
  }) as typeof fetch;
}
