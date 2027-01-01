// ============================================================================
// Baseline scenarios (R0-01)
// ============================================================================
// Deterministic, synthetic GitHub data used to record the behaviour of the
// product at v1.8.6 BEFORE any refactor. Nothing here is captured from a real
// repository: logins, titles and SHAs are generated from a counter, so the
// fixtures carry no personal data and no secrets.
//
// Do not "fix" expected values in the snapshots next to this file without a
// matching row in the behaviour-change register.
// ============================================================================

/** Fixed clock for every baseline run. */
export const BASELINE_NOW = "2026-12-28T00:00:00.000Z";

const DAY = 24 * 60 * 60 * 1000;
const HOUR = 60 * 60 * 1000;

export interface FakeFailure {
  status: number;
  message: string;
}

export interface Scenario {
  id: string;
  describes: string;
  deployments: Array<Record<string, unknown>>;
  /** deployment id -> statuses. Ids listed in `statusFailures` throw instead. */
  statuses: Record<number, Array<Record<string, unknown>>>;
  statusFailures: Set<number>;
  workflowRuns: Array<Record<string, unknown>>;
  pullRequests: Array<Record<string, unknown>>;
  commits: Array<Record<string, unknown>>;
  releases: Array<Record<string, unknown>>;
  issues: Array<Record<string, unknown>>;
  contributors: Array<Record<string, unknown>>;
  /** path -> utf-8 content */
  manifests: Record<string, string>;
  branchProtection: Record<string, unknown> | "none";
  /** package name -> OSV vulnerabilities returned by the stubbed OSV API. */
  osv: Record<string, Array<Record<string, unknown>>>;
  /** Whole-endpoint failures, keyed by collector method name. */
  endpointFailures: Record<string, FakeFailure>;
}

function iso(ms: number): string {
  return new Date(ms).toISOString();
}

function sha(n: number): string {
  return n.toString(16).padStart(40, "0");
}

const NOW_MS = Date.parse(BASELINE_NOW);

function empty(id: string, describes: string): Scenario {
  return {
    id,
    describes,
    deployments: [],
    statuses: {},
    statusFailures: new Set(),
    workflowRuns: [],
    pullRequests: [],
    commits: [],
    releases: [],
    issues: [],
    contributors: [],
    manifests: {},
    branchProtection: "none",
    osv: {},
    endpointFailures: {},
  };
}

function deployments(count: number, spacingHours: number, idBase = 1000) {
  return Array.from({ length: count }, (_, i) => {
    const at = NOW_MS - (i + 1) * spacingHours * HOUR;
    return {
      id: idBase + i,
      sha: sha(idBase + i),
      ref: "main",
      environment: "production",
      created_at: iso(at),
      updated_at: iso(at + 5 * 60 * 1000),
      description: null,
    };
  });
}

function successStatuses(ds: Array<Record<string, unknown>>) {
  const out: Record<number, Array<Record<string, unknown>>> = {};
  ds.forEach((d, i) => {
    const at = Date.parse(d.created_at as string);
    // Every 9th deployment fails, then recovers one hour later.
    const failed = i % 9 === 4;
    out[d.id as number] = [
      {
        id: (d.id as number) * 10,
        state: failed ? "failure" : "success",
        environment: "production",
        created_at: iso(at + 4 * 60 * 1000),
      },
    ];
  });
  return out;
}

function pullRequests(count: number, spacingHours: number, labelEvery = 0) {
  return Array.from({ length: count }, (_, i) => {
    const mergedAt = NOW_MS - (i + 1) * spacingHours * HOUR;
    const createdAt = mergedAt - (6 + (i % 5) * 7) * HOUR;
    return {
      number: 500 - i,
      title: `Change ${500 - i}`,
      created_at: iso(createdAt),
      merged_at: iso(mergedAt),
      closed_at: iso(mergedAt),
      head: { sha: sha(2000 + i) },
      labels: labelEvery && i % labelEvery === 0 ? [{ name: "hotfix" }] : [],
    };
  });
}

function workflowRuns(count: number, spacingHours: number) {
  return Array.from({ length: count }, (_, i) => {
    const at = NOW_MS - (i + 1) * spacingHours * HOUR;
    const failed = i % 6 === 2;
    return {
      id: 9000 + i,
      name: "CI",
      workflow_id: 1,
      event: "push",
      status: "completed",
      conclusion: failed ? "failure" : "success",
      head_sha: sha(2000 + i),
      created_at: iso(at),
      updated_at: iso(at + 10 * 60 * 1000),
      run_attempt: 1,
    };
  });
}

function commits(count: number, spacingHours: number) {
  return Array.from({ length: count }, (_, i) => {
    const at = NOW_MS - (i + 1) * spacingHours * HOUR;
    return {
      sha: sha(3000 + i),
      commit: {
        committer: { date: iso(at) },
        author: { date: iso(at) },
        message: i % 11 === 0 ? `Revert "Change ${i}"` : `Change ${i}`,
      },
    };
  });
}

const PACKAGE_JSON = JSON.stringify(
  {
    name: "fixture-app",
    version: "1.0.0",
    dependencies: { "left-pad-fixture": "1.0.0", "safe-fixture": "2.3.4" },
  },
  null,
  2,
);

const OSV_VULN = {
  id: "FIXTURE-0001",
  summary: "Synthetic vulnerability used by the baseline fixtures.",
  aliases: ["CVE-0000-0001"],
  severity: [{ type: "CVSS_V3", score: "CVSS:3.1/AV:N/AC:L/PR:N/UI:N/S:U/C:H/I:H/A:H" }],
  affected: [
    {
      package: { name: "left-pad-fixture", ecosystem: "npm" },
      ranges: [{ type: "SEMVER", events: [{ introduced: "0" }, { fixed: "1.0.1" }] }],
    },
  ],
};

export function buildScenarios(): Scenario[] {
  const healthy = empty(
    "healthy-oss",
    "90 days of activity, 40 deployments with statuses, 100 PRs, 100 runs, one known vulnerability",
  );
  healthy.deployments = deployments(40, 54);
  healthy.statuses = successStatuses(healthy.deployments);
  healthy.pullRequests = pullRequests(100, 20, 13);
  healthy.workflowRuns = workflowRuns(100, 20);
  healthy.commits = commits(50, 30);
  healthy.releases = [
    {
      id: 1,
      tag_name: "v1.0.0",
      name: "v1.0.0",
      created_at: iso(NOW_MS - 30 * DAY),
      published_at: iso(NOW_MS - 30 * DAY),
      prerelease: false,
      draft: false,
    },
  ];
  healthy.issues = [
    {
      number: 7,
      title: "Outage in production",
      labels: [{ name: "incident" }],
      state: "closed",
      created_at: iso(NOW_MS - 20 * DAY),
      closed_at: iso(NOW_MS - 20 * DAY + 3 * HOUR),
    },
  ];
  healthy.contributors = [
    { login: "contributor-a", contributions: 120 },
    { login: "contributor-b", contributions: 40 },
    { login: "contributor-c", contributions: 10 },
  ];
  healthy.manifests = { "package.json": PACKAGE_JSON };
  healthy.osv = { "left-pad-fixture": [OSV_VULN] };
  healthy.branchProtection = {
    required_pull_request_reviews: { required_approving_review_count: 1 },
    required_status_checks: { strict: true },
    enforce_admins: { enabled: false },
  };

  const noDeployments = empty(
    "no-deployments",
    "merged PRs and runs only, no deployments API data (proxy path)",
  );
  noDeployments.pullRequests = pullRequests(60, 30);
  noDeployments.workflowRuns = workflowRuns(60, 30);
  noDeployments.commits = commits(50, 36);
  noDeployments.contributors = [{ login: "contributor-a", contributions: 60 }];
  noDeployments.manifests = { "package.json": PACKAGE_JSON };

  const emptyRepo = empty(
    "empty-repo",
    "repository exists but has no commits, PRs, runs or deployments",
  );

  const tiny = empty("tiny-repo", "3 PRs and 4 commits");
  tiny.pullRequests = pullRequests(3, 48);
  tiny.commits = commits(4, 60);
  tiny.contributors = [{ login: "contributor-a", contributions: 4 }];

  // The issue #78 scenario: deployments exist, but most status calls are 403.
  const statuses403 = empty(
    "statuses-403",
    "100 deployments; statuses fetched for 13, the rest fail with HTTP 403 (issue #78)",
  );
  statuses403.deployments = deployments(100, 20, 5000);
  const all = successStatuses(statuses403.deployments);
  statuses403.deployments.forEach((d, i) => {
    if (i < 13) {
      statuses403.statuses[d.id as number] = all[d.id as number];
    } else {
      statuses403.statusFailures.add(d.id as number);
    }
  });
  statuses403.pullRequests = pullRequests(80, 24);
  statuses403.workflowRuns = workflowRuns(80, 24);
  statuses403.commits = commits(50, 40);
  statuses403.contributors = [{ login: "contributor-a", contributions: 80 }];

  // Whole endpoints forbidden: today this looks identical to "no data".
  const forbidden = empty(
    "endpoints-403",
    "PR and workflow-run endpoints both return HTTP 403 (today indistinguishable from no data)",
  );
  forbidden.deployments = deployments(20, 48, 7000);
  forbidden.statuses = successStatuses(forbidden.deployments);
  forbidden.commits = commits(50, 40);
  forbidden.endpointFailures = {
    "pulls.list": { status: 403, message: "Resource not accessible by integration" },
    "actions.listWorkflowRunsForRepo": {
      status: 403,
      message: "Resource not accessible by integration",
    },
  };

  return [healthy, noDeployments, emptyRepo, tiny, statuses403, forbidden];
}
