# ADR-018: Agent guardrails are enforced by CI, instructions only guide

Status: Accepted

## Decision

Rules that must hold are enforced by deterministic checks that a contributor or agent cannot edit in the same change: CI gates that run from the base branch, protected-path labels, and Code Owner review. `AGENTS.md` is the single instruction file for every tool; `CLAUDE.md` and the Copilot file only point to it. Instructions are context, so they are short, tested for drift (`src/__tests__/agentDocs.test.ts`) and never the only control.

## Why

Instruction files can be ignored, misread or poisoned, and every vendor's guidance says the same: put hard guarantees in hooks, tests, permissions and server-side checks. Agents with broad permissions, untrusted input and access to private data are where leaks and destructive mistakes happen, so permissions stay minimal, credentials stay out of the repo, and anything that changes the rules needs a maintainer.

## Consequences

- A change to workflows, lint, architecture, contracts, tools or agent instructions needs the `protected-change` label.
- A stale instruction fails the build instead of silently misleading the next agent.
- Agent-local state, transcripts and credentials are ignored and their tracking fails a test.
