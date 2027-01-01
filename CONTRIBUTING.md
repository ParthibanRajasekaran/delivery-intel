# Contributing to delivery-intel

Thanks for considering a contribution. Everyone, human or AI-assisted, follows the same rules, and CI enforces them. The short version of the rules for agents is in [AGENTS.md](AGENTS.md).

## Setup

Node 20 or newer.

```bash
git clone https://github.com/ParthibanRajasekaran/delivery-intel.git
cd delivery-intel
npm ci --legacy-peer-deps --ignore-scripts
```

## Where does my change go?

| I want to change | It lives in | Read first |
| --- | --- | --- |
| A metric, score or threshold | `src/metrics`, `src/scoring`, `src/domain` | [docs/methodology.md](docs/methodology.md), [docs/glossary.md](docs/glossary.md) |
| How data is fetched | `src/collectors`, `src/security` | [ADR-002](docs/adr/0002-errors-are-values.md), [ADR-003](docs/adr/0003-coverage-to-confidence.md) |
| What the CLI prints or accepts | `src/cli` | [docs/cli.md](docs/cli.md) |
| The Action | `action.yml` | [docs/cli.md](docs/cli.md) |
| The legacy dashboard | `src/app`, `src/components`, `src/lib` | It is being removed. Avoid new work here |

The layers and their allowed imports are in [ADR-001](docs/adr/0001-layered-architecture.md) and enforced by `npm run arch`.

## Before you open a pull request

```bash
npm run lint && npm run typecheck && npm run arch && npm run scan:fixtures
npm run format:check && npm test
npm run build:cli && npm run test:package
```

Small pull requests get reviewed faster: one concern per pull request, one reason per commit. Use [Conventional Commits](https://www.conventionalcommits.org/).

## What CI enforces

| Gate | What it stops |
| --- | --- |
| Lint, typecheck, format | Style and type errors. Skipped or focused tests and unused `eslint-disable` are errors |
| Architecture (`npm run arch`) | Imports that cross a layer the wrong way, cycles |
| Baseline and contract tests | Any change to recorded output, exit codes, package surface, or per-person data |
| Coverage ratchet | Coverage dropping. Floors live in `coverage-baseline.json` and only go up |
| Fixture scan | Tokens, emails and control characters in fixtures and recorded examples |
| PR scope | A description that does not say what the PR touches, a declaration that leaves out an area the diff changes, and code changes without a test change |
| Protected paths | Changes to CI, lint, architecture, contract and tool files without a maintainer label |

If a gate blocks you, fix the code. Do not loosen the gate.

## Declaring scope

The pull request template has a Scope section. Tick every area your change touches: measurement, data collection, CLI output and Action, dashboard, tooling, dependencies. The `PR scope` check compares your boxes with the files in the diff and fails if they disagree, so an agent cannot quietly change CI while reporting a docs fix. Code areas also need a test change in the same PR. If no test can apply, for example a pure reformat, a maintainer applies the `tests-exempt` label.

## Protected files

Changes to `.github/workflows/`, lint, architecture, contract, `tools/` and agent-rule files need the `protected-change` label. Changes to `package.json` or the lockfile need `dependency-change`. Only maintainers can apply labels. Say in the pull request why the change is needed.

## Changing behaviour on purpose

The baseline snapshots record what the tool does today. If your change is meant to alter a snapshot, add a row to [docs/behaviour-changes.md](docs/behaviour-changes.md) saying what changes, who is affected and why. Never update snapshots just to make a failure disappear.

## Tests

- Tests are deterministic: no real network, no real clock, no sleeps, no dependence on time zone or locale. Use `src/__tests__/support/githubStub.ts` and fake timers.
- A test that fails intermittently is fixed or removed within two days, not retried.
- Never commit real logins, emails or tokens. Use `createSanitizer` and the runtime-built canaries in `src/__tests__/support/hostileText.ts`.
- Fix a bug by writing the failing test first.

## Using AI coding tools

You are welcome to use Codex, Copilot, Claude Code or any other tool. You remain responsible for the change:

- Read and understand every line before you open the pull request.
- Run the gates yourself. Do not paste generated output you have not run.
- Say in the pull request that a tool helped and what you checked yourself.
- Do not let a tool edit protected files, snapshots, coverage floors or lint rules to get a green build.

## Reporting issues

Use [GitHub Issues](https://github.com/ParthibanRajasekaran/delivery-intel/issues). If a number looks wrong, use the "A number looks wrong" form: it asks for exactly what we need to reproduce it. For security problems, see [SECURITY.md](SECURITY.md) and do not open a public issue.
