# Contributing

TaskTalk is built with the [pdz harness](https://github.com/pdz1804/pdz-harness): specs in `docs/specs/`, decisions in `docs/decisions/`, plans in `plans/`, and work tracked as GitHub issues. Read [AGENTS.md](AGENTS.md) first; it holds the commands and the rules.

## Set up

1. Install Node 24 (see `.nvmrc`).
2. Clone the repo and run `git config core.hooksPath .githooks` once. This turns on the commit hooks.
3. Install the harness so the hooks can call it: `npx -y github:pdz1804/pdz-harness install`. Without it the hooks warn and skip the harness checks; the built-in checks still run.
4. Run `npm install`, then `npm run dev`. Before the first `npm run test:e2e`, run `npx playwright install chromium`.

## Making a change

1. Open or pick an issue (use the Task form). Say what is true when it is done.
2. Branch from `main`. Keep the change small and focused.
3. Add tests; a bug fix needs a test that failed before the fix.
4. Run `npm run lint`, `npm run typecheck`, `npm test` and `npm run test:e2e`.
5. Open a pull request with the template filled in and `Closes #<issue>`. CI has one gate job, `gate`, and it must pass. Pull requests are squash-merged.

## Commit messages

Conventional Commits: `type(scope): summary`, first line at most 72 characters. Types: feat, fix, docs, style, refactor, perf, test, build, ci, chore, revert. The commit-msg hook also refuses AI or tool attribution lines. The repo owner's commits end with a `Co-authored-by:` trailer for the owner; other contributors do not need one.

## Never commit

Secrets, `.env` files, keys, personal data, home folder paths, email addresses. The pre-commit hook and CI both scan for them.

## Reporting a security problem

See [SECURITY.md](SECURITY.md). Do not open a public issue.
