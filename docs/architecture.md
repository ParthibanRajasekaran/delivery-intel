# Architecture and evidence flow

`delivery-intel` has a live-analysis path and a local saved-report path. Both make their evidence scope visible; the local path does not invoke the live collectors.

## Live analysis

```mermaid
flowchart LR
  A[CLI arguments] --> B[Explicit config loader]
  B --> C[Authentication resolver]
  C --> D[GitHub collectors]
  D --> E[Normalized delivery and maintenance evidence]
  D --> F[Manifest extraction]
  F --> G[OSV batch and per-dependency queries]
  G --> H[Query coverage status]
  E --> I[Metrics, confidence, score, policy]
  H --> J[Vulnerability findings]
  I --> K[Schema v2 report]
  J --> K
  B --> I
  K --> L[JSON or terminal output]
```

The config file is read only when `--config` is supplied. It is bounded, parsed as inert versioned JSON, and rejects unknown keys. Threshold resolution is built-in defaults, config, then explicit CLI overrides. Loading a config does not switch on blocking. GitHub and OSV evidence is collected by the live analysis; the report records provenance and effective policy so later consumers can see the analysis context.

Dependency coverage begins with manifests the collector can find and parse. For each extracted dependency, the OSV client records whether the query completed; transport errors, malformed response shapes, and unsupported pagination are not treated as a clean zero-vulnerability result. This coverage statement does not include dependencies hidden from supported manifests or application-code defects.

## Offline comparison

```mermaid
flowchart LR
  A[delivery-intel report] --> B[Bounded local file loader]
  B --> C[Validate current and baseline v2 reports]
  B --> D[Optional explicit config]
  C --> E[Check repository, chronology, and scan coverage]
  C --> F[Group findings by package and shared advisory IDs]
  F --> G[Added, resolved, unchanged, escalated]
  E --> H[Optional regression gate]
  G --> H
  C --> I[Descriptive score and metric deltas]
  D --> H
  H --> J[JSON or terminal output]
  I --> J
```

The `report` command runs before authentication resolution. It reads local report/config files only and makes no GitHub or OSV requests. It rejects malformed, oversized, non-regular, or unsupported report inputs. Output is protected from overwriting an input, including through a hard link.

Finding identity is `(package name, connected advisory identifier/alias set)`, not the installed version. The comparison is deterministic and reports new, resolved, unchanged, and severity-escalated groups. A regression gate considers only new or escalated findings at the selected severity. A version change can be shown in the compared finding without creating a new identity.

## Gate semantics and limits

- The regression gate is opt-in with `--fail-on-regression`.
- The default threshold is high; explicit config can choose high or critical.
- A gate pass requires both reports to record complete OSV query status for a nonzero extracted dependency count and matching, nonempty scanned-manifest coverage.
- Incomplete or changed coverage is inconclusive (exit `1`). A qualifying new/escalated finding fails (exit `2`).
- Score/metric deltas are descriptive only. Comparability requires compatible provenance and recorded measurement basis; neither a comparable delta nor a gate result proves causality.
- “Pass” is scoped to dependencies extracted from the recorded manifests and queried by this version. It is not a repository-wide security certification.

## Try it locally

The [offline examples](../examples/offline/README.md) are synthetic, require no credentials, and do not make network requests. They demonstrate a passing comparison, a regression, and descriptive-only output. The package smoke test repeats those paths from the packed npm artifact after installing it into a clean temporary directory.
