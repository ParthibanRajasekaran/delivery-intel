# CLI reference

The npm package provides `delivery-intel`; the dashboard requires a source checkout. Commands below use the version that introduced this documentation refresh. Replace repository and PR placeholders with accessible resources.

```bash
npx --yes delivery-intel@1.8.6 --help
npx --yes delivery-intel@1.8.6 --version
npx --yes delivery-intel@1.8.6 owner/repo --v2 --json --output report.json
```

## Authentication and compatibility

Use Node.js 22+ for current dependency compatibility. Release and package CI currently run on Node.js 20; that check does not establish compatibility with every runtime allowed by the older package `engines` field. Credentials are resolved from `--token`, `GITHUB_TOKEN`, then `gh auth token`. Public repositories may be queried without credentials, but rate limits and missing access can reduce available evidence. Private repositories need repository access; narrowly scope a token to the necessary read permissions. Optional organisation-level Copilot metrics require additional access.

## Flags

| Flag              | Behaviour                                                                                                    |
| ----------------- | ------------------------------------------------------------------------------------------------------------ |
| `--v2`            | Use the evidence-oriented engine with confidence, metric sources, and policies.                              |
| `--mode <mode>`   | Select `oss`, `adopt`, `pr`, `exec`, or `platform`; implies v2.                                              |
| `--compare`       | Compare two repository arguments; implies v2, defaults to adoption mode.                                     |
| `--json`          | Emit machine-readable JSON.                                                                                  |
| `--output <file>` | Write JSON to a file; combine with `--json` to also emit JSON to stdout.                                     |
| `--fail-below N`  | Exit with code 2 if the delivery score is below N.                                                           |
| `--strict-coverage` | With `--v2`, exit with code 3 if any data source could not be fully read (partial or unavailable). |
| `--block`         | Enable blocking policy violations; does not disable the independent `--fail-below` score check when omitted. |
| `--pr-comment`    | In v2, write `delivery-intel-pr-comment.md`. This flag does not itself publish a comment.                    |
| `--trend`         | In the classic engine, compare the current 30-day window with the prior 30 days.                             |
| `--risk`          | Include the classic engine's workflow-strain analysis.                                                       |
| `--narrative`     | Generate an executive narrative using an optional LLM, with a template fallback.                             |
| `--aidt`          | Run experimental authorship/review-density analysis; requires `--pr`.                                        |
| `--pr <number>`   | PR number for AIDT.                                                                                          |
| `--no-spinner`    | Disable the animated scanning sequence.                                                                      |
| `--token <token>` | Explicit credential; prefer environment or GitHub CLI authentication.                                        |
| `--version`, `-v` | Print the installed package version.                                                                         |
| `--help`, `-h`    | Print help without making an analysis request.                                                               |

Without `--v2`, the classic output and JSON schema are retained. Do not assume that classic and v2 metric names or score interpretations are interchangeable.

## JSON and exit behaviour

V2 JSON includes `schemaVersion`, `repo`, `fetchedAt`, `metrics`, `scores`, `vulnerabilities`, `recommendations`, policy results, and `coverage` (`degraded` is true when a source was partly or not read; `sources` lists each gap with a closed cause code). `repoProfile.undetermined` names profile flags that are false only because their source was not fully read. Each metric contains `value`, `tier`, `confidence`, `evidenceSources`, `caveats`, `isInferred`, `coverage`, `assumptions`, and `howToImproveAccuracy`. See the [recorded JSON](examples/delivery-intel-2026-12-25.json) for a complete example rather than a hand-maintained partial schema.

- `0`: analysis completed without a failing enabled gate, or help/version completed.
- `1`: command or analysis error.
- `2`: score threshold failed or an enabled blocking policy was triggered.
- `3`: `--strict-coverage` was set and a data source could not be fully read. A blocking result (`2`) takes precedence.

A successful exit can include warnings, unknown metrics, or low confidence. A failing score gate can still leave a JSON report for inspection. Check the output and confidence before using a result for enforcement.

## Posting a PR comment

`--v2 --pr-comment` writes a file. A separate GitHub CLI or API step with appropriate PR write access is needed to post it. Do not give untrusted PR code a privileged token; choose workflow events and permissions appropriate to your repository. The README's push-only example needs no comment-writing permissions.

## Optional narrative configuration

`DELIVERY_INTEL_LLM_API_KEY` enables the LLM path. `DELIVERY_INTEL_LLM_BASE_URL` and `DELIVERY_INTEL_LLM_MODEL` configure the provider endpoint and model. Without a key, the narrative uses a template fallback. Inspect what report data is sent before configuring an external endpoint for private repositories.

## Source-checkout integrations

- Dashboard: `npm ci --legacy-peer-deps`, then `npm run dev`; production build: `npm run build` and `npm start`.
- Docker: see the repository's [Docker Compose configuration](../docker-compose.yml).
- GitHub Action wrapper: inspect [action.yml](../action.yml) for inputs and outputs. It invokes npm's latest CLI; pin a CLI version directly when reproducibility is required.
- Self-hosted badge: `/api/badge?repo=owner/repo` returns a Shields endpoint-badge payload from the dashboard. It requires your own dashboard deployment.
