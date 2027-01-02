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

The baseline in `src/__tests__/baseline/` records v1.8.6.

| ID  | Release | What changes                                                                                                                                                                              | Who notices                           | Approval |
| --- | ------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------- | -------- |
| C13 | 1.9     | The maintainer-concentration evidence no longer names the top committer. "Top contributor (login) owns 71% of 170 commits" becomes "One author accounts for 71% of 170 commits". Severity, metric and threshold are unchanged. | Humans reading reports, LLM prompts | Approved: ParthibanRajasekaran, 2027-01-01, 598782d |
| C1  | 1.9     | First slice of C1 (#78). When a source is only partly read, a metric built from it drops to at most medium confidence and names the gap ("13 of 100 read"). When nothing was measured and a source could not be read, the metric says "Not determined: ... could not be fully read" instead of "No workflow runs found" or "Insufficient history", and carries no number or tier. Sources a metric did not use do not affect it. Scores move only where confidence or availability moved. | `--fail-below` users on v2, Action users, humans reading reports | Approved: ParthibanRajasekaran, 2027-01-01, 15cc536 |
| C1  | 1.9     | Second slice of C1 (#78). Verdicts stop treating skipped forensic checks as clean. When a source a check reads was not fully read and the check emitted nothing, the verdict narrative and first risk say "Not evaluated (data could not be fully read): ...", an otherwise exemplary verdict becomes "improving", adopt-mode trust is capped at moderate, and the "No forensic anomalies detected" strength is not shown. Real risks are never displaced by the note. Output is unchanged when every source was read. | Humans reading verdicts, `--mode adopt` users | Approved: ParthibanRajasekaran, 2027-01-02, ec96013 |
| C16 | 1.9     | First slice of C16 (#78). When any source was partly or not read, the terminal report and the PR comment open with a NOT RELIABLY EVALUATED banner that lists each gap, and the PR comment no longer says "No block. Delivery health is stable". v2 JSON gains an additive `coverage` key (`degraded`, `sources`) on every run. New opt-in `--strict-coverage` exits 3 when `coverage.degraded` is true; without it no exit code changes, and exit 2 still wins. Output is unchanged for fully read repos apart from the new JSON key. | Humans, CI reading v2 JSON or PR comments, `--strict-coverage` users | Approved: ParthibanRajasekaran, 2027-01-02, 8eb46ff |
| C16 | 1.9     | Second slice of C16 (#78). `repoProfile` gains an additive `undetermined` list. A profile flag that is false only because a source it depends on was not fully read (for example `hasActionsRuns` when workflow runs returned 403) is named there, so false means "could not tell". Existing flags keep their values. The terminal report stops saying "No merged PR history found" or "No Deployments API data" for such a flag and says it could not be fully read. | Humans, JSON consumers of `repoProfile` | |
