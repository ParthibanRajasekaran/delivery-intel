# ADR-017: Strangler migration and removal of the classic engine and dashboard

Status: Proposed

## Decision

The v2 pipeline becomes the only engine in 2.0. The classic engine and the Next.js dashboard are removed after a 1.x maintenance branch and tags exist. Whether the Docker image is removed at the same time is still open.

## Why

Two engines double the test and maintenance surface. The details, including deprecation warnings, are in the release plan.
