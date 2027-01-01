# Rules for contributors and coding agents

This file applies to every contributor, human or agent (Codex, Copilot, Claude Code, others). The rules are enforced by CI, not by trust: if a check fails, fix the code, not the check.

## Before you finish

Run all of these. CI runs the same commands.

```bash
npm run lint && npm run typecheck && npm run arch && npm run scan:fixtures && npm run scan:secrets && npm run format:check && npm test
npm run build:cli && npm run test:package
```

## Hard rules

1. Do not weaken a gate to make it pass. Never skip, focus, delete or loosen a test, lint rule, coverage threshold, architecture rule or snapshot to get green. CI rejects `.skip`, `.only`, `.todo` and unused `eslint-disable`.
2. Do not edit protected files without a maintainer. These need the `protected-change` label: `.github/workflows/`, `.github/CODEOWNERS`, `eslint.config.mjs`, `vitest.config.ts`, `.dependency-cruiser.cjs`, `tsconfig*.json`, `tools/`, `src/__tests__/contracts/`, `src/__tests__/support/`, `action.yml`, `Dockerfile` and this file. `package.json` and the lockfile need `dependency-change`. The list is in `tools/protected-paths.json`.
3. Snapshots record behaviour. If a snapshot under `__snapshots__/` changes, add a row to `docs/behaviour-changes.md` saying what changed, why and who approved it. Never run `vitest -u` to make a failure disappear.
4. Respect the layers (`.dependency-cruiser.cjs`, ADR-001). `src/domain` imports nothing else. Core (`normalize`, `metrics`, `scoring`) never imports adapters, the CLI or the dashboard. Adapters (`collectors`, `security`) never import core or each other. Do not add an import to satisfy the compiler without checking which layer it crosses.
5. No per-person data, ever. Output is team-level. Do not add fields, text or logs that identify, rank or profile an individual (logins, emails, "top contributor", burnout, sentiment, authorship). `src/__tests__/contracts/` enforces this.
6. Missing data is `unknown`, not zero and not "nothing found". A failed or partial request must lower confidence, never be swallowed into an empty array (ADR-002, ADR-003, issue #78). Use the vocabulary in `docs/glossary.md`.
7. Read-only and local-first. Do not add any write call to GitHub, telemetry, or a new network destination. Do not log tokens.
8. No new runtime dependency without a maintainer. Prefer the standard library.
9. Tests must be deterministic: no real network, no real clock, no sleeps. Use `src/__tests__/support/githubStub.ts` and fake timers. Never commit real logins, emails or tokens. Use `createSanitizer` and `src/__tests__/support/hostileText.ts`.
10. Workflows: pin every action to a full commit SHA, declare `permissions`, never use `pull_request_target` with PR code, never put untrusted event text in a `run:` line.

## Working style

- Keep changes small and focused: one concern per pull request, one reason per commit.
- Change behaviour and tests together. A bug fix starts with a test that fails.
- Follow existing patterns; read the neighbouring code and the ADRs in `docs/adr/` first.
- If a rule here blocks legitimate work, stop and ask a maintainer in the PR. Do not route around it.
- Fill in the Scope section of the PR template honestly. CI compares your ticked areas with the diff, and code changes need a test change in the same PR.
- Describe in the PR what you changed and how you checked it. State what you did not verify.
