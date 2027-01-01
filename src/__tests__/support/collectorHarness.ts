/**
 * Shared setup for collector tests: a real Octokit against the local stub,
 * and the failure modes every collector must report as a value.
 */
import { Octokit } from "@octokit/rest";
import type { GithubStub, StubResponse } from "./githubStub.js";

export const repoId = { owner: "o", repo: "r" };

export const clientFor = (s: GithubStub) =>
  new Octokit({ baseUrl: s.url, request: { retries: 0 } as never });

export interface FailureCase {
  name: string;
  res: StubResponse;
  kind: string;
  reasons: string[];
}

export const FAILURES: readonly FailureCase[] = [
  {
    name: "403",
    res: { status: 403, body: { message: "no" } },
    kind: "forbidden",
    reasons: ["FORBIDDEN"],
  },
  { name: "404", res: { status: 404, body: { message: "nf" } }, kind: "not_found", reasons: [] },
  {
    name: "429",
    res: { status: 429, headers: { "retry-after": "1" }, body: { message: "slow" } },
    kind: "rate_limited",
    reasons: ["RATE_LIMITED"],
  },
  {
    name: "403 with exhausted quota",
    res: { status: 403, headers: { "x-ratelimit-remaining": "0" }, body: { message: "limit" } },
    kind: "rate_limited",
    reasons: ["RATE_LIMITED"],
  },
  { name: "network", res: { dropConnection: true }, kind: "network", reasons: [] },
];
