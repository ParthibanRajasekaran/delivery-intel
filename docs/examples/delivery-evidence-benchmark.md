# Delivery evidence benchmark (synthetic v0.1)

This is a reproducible maintainer-authored comparison of metrics and proxies, not an
independent evaluation, a ranking of teams, or a measurement of adoption.

Run from the repository root:

```sh
npm ci --legacy-peer-deps --ignore-scripts
npx vitest run src/__tests__/deliveryEvidenceBenchmark.test.ts --reporter=verbose
```

No network or credentials are used by the tests. The fixture uses fixed timestamps,
fictional IDs and anonymised team-level observations.

## Results

| Question | Fixed reference | Current engine observation |
| --- | --- | --- |
| Deployment frequency during a 14-day window | 3 successful production deployments / 2 weeks = 1.5/week | 3 successes over 6-day event span = 3.5/week |
| PR throughput during the same window | 6 merges / 2 weeks = 3/week | 6 merges over 5-day event span = 8.4/week; inferred, low confidence |
| Commit-to-production lead time | 48 hours median for three linked deployments | 48h, separately reports 2h PR flow |
| PR-only lead time | 2 hours median open-to-merge, production lead time unknown | 2h PR flow, commit-to-production is null, low confidence |
| Failed pipeline runs | 2 of 5 = 40% | 40% pipeline failure rate; terminal production status failure rate 0/3 |
| No production telemetry or PR history | Unknown, not healthy | Unknown tier and confidence; lead time, change failure and recovery unavailable |

The event-span denominator is deliberately not presented as the same quantity as
a fixed observation window. Issue [#81](https://github.com/ParthibanRajasekaran/delivery-intel/issues/81)
tracks the observation-window contract. Deployment status failures are not necessarily
production incidents requiring remediation, so that status-derived rate is not an
independent measure of incident impact. A single status can miss batch contents, and
the current lead-time sample uses the referenced commit rather than every commit
included in a deployed change. A three-batch test demonstrates this explicitly: each
batch has two commits deployed 48 and 24 hours after commit, so the graph-aware
reference median is 36 hours over six commits; the engine sees a 24-hour median over
three referenced heads. This limitation is not a claim of correctness for all commits. The five tests do not exercise API collection failures,
production attribution, paging, or real incident timelines.

## Invitation to evaluate

Run the cases, propose another synthetic observation stream with known expected
results, or supply anonymised aggregate counts for a defined window. Record the
method, window, coverage and differences. Report both agreements and disagreements.
No repository access, employee-level data or favourable verdict is requested.
