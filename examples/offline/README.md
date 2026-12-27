# Synthetic offline comparison fixtures

These files are synthetic examples. They do not describe a real repository, contain no user data, and do not require network access.

Run from the repository root with the local CLI build:

```bash
npm run build:cli
node bin/delivery-intel.js report examples/offline/unchanged.json --baseline examples/offline/baseline.json --fail-on-regression --json
node bin/delivery-intel.js report examples/offline/current.json --baseline examples/offline/baseline.json --fail-on-regression --json
node bin/delivery-intel.js report examples/offline/current.json --baseline examples/offline/baseline.json --json
```

The first command exits `0` because no qualifying advisory changed. The second exits `2` because the current fixture adds a high severity advisory. The third exits `0`: without `--fail-on-regression`, the same comparison is descriptive. Each JSON report records the same synthetic repository and manifest coverage. The current fixture changes the advisory ID and installed version to show how identity and versions appear in the result.
