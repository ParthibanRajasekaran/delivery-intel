# Glossary

One word set per question. Code lives in `src/domain/collection.ts`, `evidenceState.ts` and `confidence.ts`.

| Question | Field | Values |
| --- | --- | --- |
| Did we get the data? | `source.state` | `complete`, `partial`, `unavailable` |
| Is there enough of it? | `metric.state` | `measured`, `insufficient_sample`, `unavailable`, `not_applicable`, `withheld` |
| How far to trust it? | `confidence` | `high`, `medium`, `low`, `unknown` |
| Proxy or direct? | `basis` | `direct`, `proxy` |
| Why? | `reasons[].code` | `RATE_LIMITED`, `FORBIDDEN`, `TRUNCATED`, `BELOW_MIN_SAMPLE`, `PRIVACY_FLOOR`, `NO_SOURCE`, `BUDGET_SKIPPED`, `CONSENT` |

## Rules

- A metric has a value only when its state is `measured`. Otherwise the value is null.
- "No failures found" may only be said when the source state is `complete`.
- `unknown` is a confidence value, not a metric state.
- Confidence is capped by how completely the required sources were collected. `capConfidence` is the only place that rule lives.
- The word "grade" refers only to the letter score. Proxy versus direct is `basis`.
- The tool is "delivery-intel". Its output is the "delivery score".

## Terms

- **Source**: one kind of evidence a metric can depend on (`SourceId`), such as deployments or pull requests.
- **Collector**: code that fetches a source and reports a `SourceCollection` with the data.
- **Coverage**: how completely a source was collected.
- **Degraded**: at least one required source is `partial` or `unavailable`.
- **Finding**: a user-visible observation that is not a metric value (`Finding`).
- **Methodology version**: `METHODOLOGY_VERSION`; changes when old and new results stop being comparable.
