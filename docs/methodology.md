# Methodology and limitations

The v2 engine collects GitHub evidence, normalises events, computes delivery metrics, and produces scores and policy findings. The classic engine remains available for compatibility and has a different schema. The reports are decision-support tools; they do not certify a repository or establish team productivity or business outcomes.

## Sources and confidence

| Measure                    | Interpretation and important limitations                                                                                                                             |
| -------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Deployment frequency       | Deployment-related evidence is preferred; workflow or merged-PR fallbacks are proxies. Merges and workflow successes do not necessarily mean production deployments. |
| Change lead time           | Commit-to-deployment timing is preferred. PR-open-to-merge timing is a different quantity and is identified as a proxy.                                              |
| Failed deployment recovery | Failure-to-success timing from available events. Workflow-based timing is not verified customer-incident recovery and can be distorted by long periods without runs. |
| Change failure rate        | Derived from deployment evidence where available, with heuristic fallbacks. It must be read separately from pipeline failures.                                       |
| Pipeline failure rate      | Failed completed workflow runs. Test or build failures are not automatically production incidents.                                                                   |
| Deployment rework          | Rollback, revert, and hotfix clues are inferred from available repository evidence.                                                                                  |

Every v2 metric carries a sample size, observation window, evidence sources, confidence, and caveats. Where applicable, it also describes assumptions and ways to improve accuracy. Requested collection limits, API visibility, rate limits, missing deployment events, and repository practices affect the result. Comparing repositories does not remove these differences.

See [metric contracts](../src/domain/metrics.ts), [collectors](../src/collectors), and [metric implementations](../src/metrics).

## Delivery score

The delivery score is a project-defined composite, not an externally certified DORA assessment. The current nominal weights are deployment frequency 25%, change lead time 25%, failed deployment recovery 20%, change failure rate 15%, and pipeline failure rate 15%.

Performance tiers map to raw scores: Elite 100, High 75, Medium 50, Low 25, and Unknown 50. Confidence scales component weights: high 1.0, medium 0.8, low 0.5, and unknown 0.3. The engine averages using effective weights, subtracts vulnerability penalties, rounds, and clamps to 0–100. Vulnerability penalties per returned finding are critical 5, high 2, and medium 0.5 points.

Unknown evidence therefore does not simply vanish from scoring; inspect the components and confidence instead of treating a numerical score as a precise measurement. Tier cutoffs and scores are implementation choices and should be checked against your repository's context.

[Scoring implementation](../src/scoring/deliveryScore.ts) · [Tier and confidence mappings](../src/domain/scoring.ts)

## Adoption signals and comparisons

Adoption mode combines maintenance freshness, CI reliability, vulnerability exposure, release hygiene, contributor concentration, and change-safety signals. These dimensions organise possible investigation areas; a trust label is not proof that code is safe to run. Contributor concentration does not by itself establish poor maintenance. Compare findings, evidence coverage, and limitations alongside a score.

[Trust implementation](../src/scoring/verdictEngine.ts) · [Forensic detectors](../src/scoring/forensicEngine.ts)

## Vulnerability scanning

The scanner extracts dependency information from supported repository files and queries OSV. Supported parser families include npm, Python requirements, Go modules, Poetry, pnpm, Cargo, and RubyGems. Coverage depends on files found and extractable versions; it is not a full application security review or proof of complete transitive-dependency coverage. No advisory matches means only that none were returned for those scanned inputs at that time.

[Extractors](../src/security/extractors) · [Scanner](../src/security/vulnerabilityEngine.ts)

## Policies

Default policy evaluation reports warnings; blocking is opt-in. The CLI's `--fail-below N` additionally enforces its score threshold even when `--block` is absent. Recommendations and policy findings should be reviewed against sample size and source quality before becoming operational requirements.

[Policy implementation](../src/domain/policy.ts)

## Experimental AIDT

AIDT uses PR description patterns, diff regularity, and optional organisation-level Copilot acceptance data as authorship heuristics. Its `ai_authorship_pct` field is a heuristic score despite its name, not a validated attribution probability. Organisation-level acceptance data does not establish who or what authored an individual PR.

Review density uses elapsed review-event timing per changed line. It does not measure active reviewer attention. The baseline is computed from qualifying merged PRs over a 90-day window, or defaults to 6 seconds per line when fewer than 10 qualify. This fallback is a configuration assumption, not a universal empirical benchmark.

The composite risk weight combines authorship (60%) with a review-density risk term (40%). Values above 0.70 suggest a 240-minute canary, above 0.45 suggest 60 minutes, and the remaining values suggest 30 minutes. These are current implementation defaults, not validated safe deployment windows. Validate against your own operational evidence before using them; do not use authorship or density scores to evaluate individual engineers.

[Authorship heuristics](../src/aidt/authorship.ts) · [Review density](../src/aidt/review-density.ts) · [Baseline](../src/aidt/baseline.ts) · [Scorer](../src/aidt/scorer.ts)
