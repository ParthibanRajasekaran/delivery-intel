## What this PR does

<!-- Describe the changes in plain language. What problem does this solve? -->

## Scope

Tick every area this PR changes. CI compares your answer with the files in the diff.

- [ ] Measurement (metrics, scoring, domain, normalize, authorship)
- [ ] Data collection (collectors, security, shared)
- [ ] CLI output and GitHub Action (cli, action.yml)
- [ ] Legacy dashboard (app, components, lib)
- [ ] CI, tooling and agent rules (workflows, tools, lint, AGENTS.md, skills)
- [ ] Dependencies (package.json, lockfile)
- [ ] No code change (description or issue text only)

Linked issue (for example `Closes #81`):

Does this change what the tool reports to users? If yes, say what changes and add a row to `docs/behaviour-changes.md`.

## Type of change

- [ ] Bug fix (non-breaking change that fixes an issue)
- [ ] New feature (non-breaking change that adds functionality)
- [ ] Breaking change (fix or feature that would cause existing functionality to change)
- [ ] Refactor (no functional changes)
- [ ] Documentation update

## How to test

<!-- Steps for the reviewer to verify the changes -->

1.
2.
3.

## Checklist

- [ ] My code follows the project's style guidelines
- [ ] I've run `npm run lint` and `npm run typecheck` locally
- [ ] I've added tests that cover my changes
- [ ] All new and existing tests pass (`npm run test`)
- [ ] I've updated documentation if needed

## AI assistance

- [ ] No AI tool was used, or I have read and run everything it produced
- Tool used (if any):
- What I verified myself:

## Protected files and behaviour changes

- [ ] This PR does not change CI, lint, architecture, contract, `tools/` or agent-rule files, or I explained why above
- [ ] This PR does not change a snapshot, or I added a row to `docs/behaviour-changes.md`
