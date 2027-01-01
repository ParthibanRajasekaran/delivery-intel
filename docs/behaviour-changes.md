# Behaviour-change register

Every change to recorded behaviour is listed here before it ships. CI requires a change to this file whenever a file under `__snapshots__/` changes (see `tools/protected-paths.json`).

## How to use it

1. A pull request that changes a snapshot, a JSON key, an exit code or a default adds or updates a row below.
2. A row is approved only when the maintainer writes `Approved: <name>, <date>, <commit>` in the Approval column.
3. Rows C1, C3 and C8 also need a co-signature from a second reviewer (another maintainer, an outside contributor or an adversarial review), because they change what users' pipelines see.
4. The release checklist verifies that every row in the release range has an approval line.

## Planned changes

| ID  | Release | What changes                                                                                                                              | Who notices                                              | Approval |
| --- | ------- | ----------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------- | -------- |
| C1  | 1.9     | Score, grade, confidence and caveats change when a source is degraded (#78) or the sample is below the floor                              | `--fail-below` users on v2, Action users                 |          |
| C2  | 1.9     | `--narrative` prompt redacted, HTTPS only, explicit consent in CI                                                                         | Workflows using `--narrative`                            |          |
| C3  | 1.9     | `--risk` burnout and sentiment inputs and wording removed                                                                                 | Classic JSON consumers of `riskScore`                    |          |
| C4  | 1.9     | AIDT `ai_authorship_pct` removed, "AI authorship" row removed, experimental banner                                                        | `--aidt` JSON consumers                                  |          |
| C8  | 1.9     | Action pinned to its own release, CLI errors surfaced, flags quoted, swallowed exit 2 under `--block` propagates                          | Every Action user                                        |          |
| C10 | 1.9     | Pagination: the window is fully fetched, so metrics on busy repos can change                                                              | Repos with more than 100 runs or PRs                     |          |
| C13 | 1.9     | Forensic text drops the top-contributor login                                                                                             | Humans reading reports, LLM prompts                      |          |
| C14 | 1.9     | `engines.node` becomes `>=20`                                                                                                             | Node 18 users                                            |          |
| C16 | 1.9     | Report text prints n, window and confidence next to each metric; warning on degraded collection                                           | Humans, parsers of terminal text                         |          |
| C9  | 1.10+   | PR comment escaping, footer removed, sticky comment mode                                                                                  | Action users with `pr-comment: true`                     |          |
| C15 | 1.10+   | `main` and `types` repointed to `dist/index.js`, as a strict superset of current exports                                                  | Library users                                            |          |
| C5  | 2.0     | Default engine becomes v2: `--fail-below` enforced where it was a no-op; implicit "<25 exits 2" removed                                   | CLI users with `--fail-below` on the default engine      |          |
| C6  | 2.0     | Classic engine, dashboard, Redis, badge endpoint, `--trend`, `--risk`, classic JSON keys and deep imports removed; findings merge         | Library, Docker and dashboard users                      |          |
| C7  | 2.0     | Step summary becomes v2 markdown (no SVG ring)                                                                                            | CI viewers                                               |          |
| C11 | 2.0     | Unknown flags warn on stderr                                                                                                              | CI logs                                                  |          |
| C12 | 2.1+    | AIDT heuristics deleted                                                                                                                   | Experimental users                                       |          |

## Recorded changes

None yet. The baseline in `src/__tests__/baseline/` records v1.8.6.

### C8 implementation candidate (pending maintainer and second review)

The Action pins the currently published CLI 1.8.6; a release PR must update that pin
to its own published version. CLI execution failures retain their exit codes and
stderr. A successful process without a valid v2 score is an error. The exposed
grade comes from `scorecard.grade`; composite outputs are wired to the analysis
step. Additional flags are whitespace-delimited arguments, not shell syntax.
The Action's existing 40-point threshold is unchanged (set 0 for a report-only pilot).
Existing opt-in PR comments are restricted to same-repository pull requests.
Approval: pending. No release or approval is implied by this candidate.
