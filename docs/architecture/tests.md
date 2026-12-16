# Test map

Which command proves what, where it runs and how it is joined. Written by hand until the `pdz-testing` skill takes it over. CI must run every command named here in backticks; `repo-check` fails when one is missing. Commands are listed in plain text until the scaffold adds their CI jobs, so this file never claims a check that does not run.

| Level | Command | Runs in | Notes |
|---|---|---|---|
| Lint and format | npm run lint | commit (changed files), CI | planned with the scaffold |
| Types | npm run typecheck | push, CI | planned with the scaffold |
| Backend unit and integration | npm test | push, CI on ubuntu and windows | vitest; the model is the AI SDK mock provider, never a real call |
| Frontend unit | npm test | push, CI | vitest with a DOM environment |
| Contract | not needed yet | | the API has no outside callers; revisit when it does |
| End to end | npm run test:e2e | CI | Playwright on the main journeys: add a task by chat, complete it, list it |
| Build | npm run build | CI | |

## Checks that run today

| Check | Command | Runs in |
|---|---|---|
| Private items and secrets | pdz private-check --all --history | CI job `private-check` |
| Repo standard | pdz repo-check | CI job `private-check` |
| Workflow lint | actionlint | CI job `workflows` |
| Secret scan | gitleaks | CI job `secrets` |
| Commit messages | .github/scripts/check-commits.mjs | CI job `commits`, on pull requests |

## Expected errors

A test that causes an error on purpose prints `expected, a test causes this on purpose` next to it. Any other error in a log fails the run.
