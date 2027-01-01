# ADR-005: One GitHub client

Status: Accepted

## Decision

All GitHub access goes through one client with shared throttle, retry and rate-limit budget. No other Octokit construction.

## Why

Rate limiting and retries must be applied everywhere or they protect nothing.
