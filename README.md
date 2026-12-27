# delivery-intel

**Evidence-based delivery intelligence for GitHub repositories.**

delivery-intel is an open-source TypeScript CLI for inspecting repository delivery health and maintenance signals. It combines GitHub activity with OSV vulnerability data to produce reports with evidence sources, sample sizes, and confidence levels. Use it to compare repositories, investigate delivery risks, and apply configurable CI thresholds.

[![npm version](https://img.shields.io/npm/v/delivery-intel)](https://www.npmjs.com/package/delivery-intel)
[![CI](https://img.shields.io/github/actions/workflow/status/ParthibanRajasekaran/delivery-intel/ci.yml?branch=main&label=CI)](https://github.com/ParthibanRajasekaran/delivery-intel/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](https://github.com/ParthibanRajasekaran/delivery-intel/blob/main/LICENSE)

[Quick start](#quick-start) · [Example report](#example-report) · [CLI reference](https://github.com/ParthibanRajasekaran/delivery-intel/blob/main/docs/cli.md) · [Methodology](https://github.com/ParthibanRajasekaran/delivery-intel/blob/main/docs/methodology.md) · [Releases](https://github.com/ParthibanRajasekaran/delivery-intel/releases)

## Quick start

Use Node.js 22 or newer and npm. The CLI runs directly with `npx`; the dashboard is a separate source-checkout application.

```bash
# Inspect the installed CLI without authentication
npx --yes delivery-intel@1.9.0 --help

# Optional: authenticate with the GitHub CLI for higher API limits
# Install gh from https://cli.github.com before running this command
gh auth login

# Inspect delivery metrics and their underlying evidence
npx --yes delivery-intel@1.9.0 ParthibanRajasekaran/delivery-intel --v2 --no-spinner

# Save the complete machine-readable report
npx --yes delivery-intel@1.9.0 ParthibanRajasekaran/delivery-intel --v2 --json --output report.json
```

Public repositories can be queried without a token, subject to GitHub's lower unauthenticated API limits. Private repositories need credentials with access to the target repository. The CLI resolves authentication in this order: `--token`, `GITHUB_TOKEN`, then `gh auth token`. Prefer `gh auth login` locally and a repository secret in CI; avoid putting tokens in command arguments.

## Example report

This excerpt is from an authenticated scan of **this project's own public repository**, captured on **25 December 2026** using the published **v1.8.5** CLI. The capture used `--v2 --json --no-spinner` with no threshold override.

```json
{
  "key": "deploymentFrequency",
  "value": { "deploymentsPerWeek": 0.59, "signalType": "merged_prs" },
  "tier": "Medium",
  "confidence": "low",
  "isInferred": true,
  "coverage": { "sampleSize": 26, "windowDays": 308 }
}
```

This is an excerpt of one metric, not a standalone report schema. No GitHub deployment data was found, so merged PRs were used as a proxy. That estimate cannot establish how often production actually changed. The full metric includes caveats, assumptions, and steps to improve accuracy; the overall report also contains a recovery-time warning based on workflow events, which should not be interpreted as measured incident recovery.

[Inspect the complete recorded JSON and reproduction instructions](https://github.com/ParthibanRajasekaran/delivery-intel/blob/main/docs/examples/README.md). A rerun will differ as repository activity, vulnerability advisories, and API visibility change.

## Capabilities

| Question                                   | What the report provides                                                                                                           |
| ------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------- |
| How does this repository deliver changes?  | Deployment frequency, change lead time, recovery estimates, change failure and pipeline failure rates, with sources and fallbacks. |
| What maintenance risks deserve inspection? | Maintenance freshness, contributor concentration, release hygiene, review and rework signals in adoption mode.                     |
| Which dependencies have known advisories?  | OSV advisory matches for supported manifests, including package, severity, and available fix information.                          |
| How do two repositories compare?           | Per-dimension differences, delivery metrics, and repository-specific findings.                                                     |
| How can this fit a pipeline?               | Explicit policy files, JSON output, saved-report comparison, regression gates, and a generated PR-comment file.                     |

```bash
# Inspect repository-adoption signals
npx --yes delivery-intel@1.9.0 owner/repo --mode adopt

# Compare two repositories using adoption mode
npx --yes delivery-intel@1.9.0 --compare owner/repo-a owner/repo-b --json
```

These are command templates: replace `owner/repo` with repositories you can access. Analysing a project does not imply that its maintainers use or endorse delivery-intel.

## Use in GitHub Actions

This example runs a read-only analysis on pushes. It saves a report and fails when the delivery score is below the chosen threshold; select a threshold appropriate to your repository and review the report's confidence before enabling enforcement.

```yaml
name: Delivery intelligence
on: [push]
permissions:
  contents: read
  actions: read
  pull-requests: read
jobs:
  report:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/setup-node@v6
        with:
          node-version: 22
      - name: Analyse repository
        env:
          GITHUB_TOKEN: ${{ secrets.GITHUB_TOKEN }}
          TARGET_REPO: ${{ github.repository }}
        run: >-
          npx --yes delivery-intel@1.9.0 "$TARGET_REPO"
          --v2 --json --output report.json --fail-below 40 --no-spinner
      - uses: actions/upload-artifact@v7
        if: always()
        with:
          name: delivery-report
          path: report.json
```

Exit code `0` means the command completed without an enabled failing gate; it is not a guarantee of repository safety. Exit code `2` indicates a threshold or enabled policy block, and `1` indicates an error. `--pr-comment` writes a Markdown file; posting it requires a separate, explicitly configured step. See the [CLI reference](https://github.com/ParthibanRajasekaran/delivery-intel/blob/main/docs/cli.md).

## How to interpret the results

- **Observed and inferred signals are different.** A PR merge is not a production deployment, and a failed workflow is not necessarily a customer incident. Metrics expose proxy use and confidence.
- **Scores are project-defined heuristics.** They help organise evidence; they are not a security certification, an audit, or proof of business performance.
- **Advisory coverage is bounded.** A clean OSV result means no matching known advisories were returned for the scanned inputs. It does not establish that all dependencies or application code are secure.
- **Missing evidence needs investigation.** Check sample size, time window, permissions, and API limits before comparing scores or acting on a recommendation.

[Read the scoring model, supported inputs, and limitations](https://github.com/ParthibanRajasekaran/delivery-intel/blob/main/docs/methodology.md).

### Experimental: AI-assisted change signals

The optional AIDT module combines authorship heuristics and review-density proxies to suggest canary windows. Its scores are not validated probabilities of AI authorship, measurements of active reviewer attention, or empirically established safe deployment durations. Treat the output as exploratory guidance, calibrate against your own evidence, and do not use it to rank individual engineers.

```bash
npx --yes delivery-intel@1.9.0 owner/repo --aidt --pr 142 --json
```

[Experimental AIDT methodology](https://github.com/ParthibanRajasekaran/delivery-intel/blob/main/docs/methodology.md#experimental-aidt).

## Repeatable policy and saved-report comparison

Pass `--config` with an explicit, versioned JSON file to set policy thresholds. No file is discovered automatically, and a config file does not turn on blocking. Built-in defaults are overridden by the supplied file, then explicit CLI flags such as `--fail-below` take precedence. See [`examples/policy.json`](examples/policy.json).

```bash
npx --yes delivery-intel@1.9.0 owner/repo --v2 --config examples/policy.json --json --output current.json
npx --yes delivery-intel@1.9.0 report current.json --baseline previous.json --fail-on-regression --json
```

The `report` command compares two saved reports locally and does not resolve credentials or call GitHub or OSV. It matches advisories by package and shared advisory identifiers, so an installed-version change alone does not create a new finding. The optional gate checks only new or severity-escalated high/critical findings; use `--config` to select `high` or `critical`. Missing or changed scanned-manifest coverage and incomplete vulnerability query status make an enabled gate inconclusive (exit `1`). A defined regression exits `2`; with no gate enabled, comparison is descriptive and exits `0`.

Score and metric deltas are descriptive. Comparability is reported only when provenance and recorded measurement basis match; this does not establish causality. A passing vulnerability gate covers the manifests extracted and queried by this tool, not every dependency or all repository code. The [architecture and trust boundaries](docs/architecture.md) explain the data flow. Try the command with the clearly synthetic [offline fixtures](examples/offline/README.md).

## Maintenance and verification

- [CI](https://github.com/ParthibanRajasekaran/delivery-intel/actions/workflows/ci.yml) checks lint, types, tests, coverage, formatting, builds, and installation of the packed npm artifact.
- [Release verification](https://github.com/ParthibanRajasekaran/delivery-intel/blob/main/tools/package-smoke.mjs) checks compiled modules, installs production dependencies outside the checkout, and exercises CLI help, version, library import, and offline report gates from the packed tarball.
- [Release history](https://github.com/ParthibanRajasekaran/delivery-intel/releases) records published changes; [issues](https://github.com/ParthibanRajasekaran/delivery-intel/issues) are the place for reproducible bug reports and feature requests.
- [Security policy](https://github.com/ParthibanRajasekaran/delivery-intel/blob/main/SECURITY.md) explains private vulnerability reporting.

## Develop and contribute

The repository also contains a Next.js dashboard, Docker configuration, and the GitHub Action wrapper. These are separate integration paths from the npm CLI.

```bash
git clone https://github.com/ParthibanRajasekaran/delivery-intel.git
cd delivery-intel
npm ci --legacy-peer-deps
npm run validate
npm run dev
```

See [contributing](https://github.com/ParthibanRajasekaran/delivery-intel/blob/main/CONTRIBUTING.md) for development and pull-request guidance. Documentation corrections, reproducible bug reports, and independently documented integrations are welcome.

## License

[MIT](https://github.com/ParthibanRajasekaran/delivery-intel/blob/main/LICENSE).
