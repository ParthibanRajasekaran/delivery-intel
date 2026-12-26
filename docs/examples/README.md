# Recorded example report

[Complete JSON report](delivery-intel-2026-12-25.json)

- Subject: `ParthibanRajasekaran/delivery-intel`, maintained by this project's author.
- CLI: published npm version `1.8.5`.
- Captured: 25 December 2026; the exact API collection timestamp is in `fetchedAt`.
- Authentication: existing GitHub CLI credentials, passed as `GITHUB_TOKEN`; credentials are not included in the report.
- Analysis: v2, default mode, no score threshold override.
- Purpose: demonstrate the actual schema, caveats, and source visibility. This is not independent adoption evidence, endorsement, or a benchmark result.

## Reproduce the analysis

Install the GitHub CLI from https://cli.github.com and authenticate to an account with read access to the public repository, then run:

```bash
gh auth login
npx --yes delivery-intel@1.8.5 ParthibanRajasekaran/delivery-intel --v2 --json --no-spinner --output report.json
```

The saved snapshot was produced with the same analysis arguments and stdout captured to a file. A rerun is not expected to match byte-for-byte: activity, permissions, collection timing, and vulnerability data change. The documentation release `1.8.6` can also run this command with its own version substituted.

## What the snapshot demonstrates

Deployment frequency is inferred from 26 merged PRs across a 308-day observation window: `0.59` per week, with **low** confidence. The absence of deployment evidence matters more than the apparent precision of that number.

The overall delivery score is `63` with **low** confidence. A recovery-time policy warning uses failure-to-success workflow timing, including a long gap between runs; it does not establish a production outage or its duration. Read the full report's sources, assumptions, and caveats before interpreting any score or recommendation.

The snapshot is intentionally retained as returned, including warnings and missing-data effects. It has not been edited to present a more favourable result.
