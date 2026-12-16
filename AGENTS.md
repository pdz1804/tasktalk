# Working in TaskTalk

TaskTalk is "chat with your tasks": an AI chatbot todo-list platform, one npm package with a Vite and React web app, a Hono API and SQLite storage.

## Commands

Run `git config core.hooksPath .githooks` once after cloning to turn on the commit hooks.

| Task | Command |
|---|---|
| Set up | `npm install` (Node `^22.22.2` or `>=24.15.0`, see `.nvmrc`) |
| Demo data | `npm run db:seed` |
| Run both servers | `npm run dev` (API on port 4310, web on port 4311) |
| Lint | `npm run lint` |
| Type check | `npm run typecheck` |
| Unit and integration tests | `npm test` |
| One test | `npx vitest run <file>` |
| End-to-end tests | `npm run test:e2e` |
| Build | `npm run build` |
| First-load budget (after a build) | `npm run check:bundle` |
| Run the build (web and API on one port) | `npm start` |
| Format | `npm run format` |
| New migration after a schema change | `npm run db:generate` |
| README screenshots | `npm run screenshots` |
| Check everything | lint, typecheck, test, test:e2e and build, in that order: what CI runs |
| Repo standard | `node ~/.pdz/harness/scripts/pdz.mjs repo-check` |

## Where things are

| What | Where |
|---|---|
| API (Hono, AI SDK, Drizzle) | `src/server/` |
| Web app (Vite, React) | `src/web/` |
| Code shared by both | `src/shared/` |
| Database migrations | `drizzle/` |
| Unit and integration tests | `tests/` and the test map `docs/architecture/tests.md` |
| End-to-end tests | `e2e/` |
| Scripts | `scripts/` |
| README images and diagrams | `docs/assets/` |
| Why we chose something | `docs/decisions/` (the table is `docs/decisions/log.md`) |
| What we build | `docs/specs/` |
| How and when | `plans/vX.Y.Z/` |
| How it fits together | `docs/architecture/` |
| What users got | `docs/releases/vX.Y.Z.md` and `CHANGELOG.md` |
| Repo settings for the harness | `.pdz/config.json` |

## Rules

- Read the spec and plan of the current release before changing behaviour.
- Follow the accepted decisions. To change one, write a new decision.
- Every change comes with tests; a bug fix with a test that failed before it.
- Comments explain why, never what. No dead code, no to-do marker without a link.
- Conventional Commits, and the last line of every commit message is the owner's `Co-authored-by:` trailer (the commit-msg hook checks it). No tool or AI attribution lines.
- Work goes through pull requests and issues (`"tracker": "github"`). Merge only when the merge gate says ready: `node ~/.pdz/harness/scripts/pdz.mjs merge-gate --pr <n>`.
- `src/shared/` imports nothing from `src/server/` or `src/web/`; the two apps never import each other, except that `src/web` imports the type `AppType`.
- The model provider key is read from the environment only (`.env`, never committed). Tests never call a real model: they use the AI SDK mock provider. The one exception is `tests/live`, which runs only when `AI_API_KEY` is set on the owner's computer and is skipped in CI.
- Never edit an applied file in `drizzle/`: add a new migration.
- Local ports are fixed: API 4310, web 4311; end-to-end servers 4312 (scripted model) and 4313 (no model); screenshots 4314.
- `tests/docs` fails when a link or image path in `README.md` or `docs/architecture/` points at nothing.

## Hooks

`.githooks/` holds three Node scripts that run on Windows and Linux. They call the harness scripts through `$PDZ_HOME/harness` or `~/.pdz/harness`; when neither exists they warn and skip that part.

- pre-commit: private-item scan and a secret pattern scan of the staged changes.
- commit-msg: Conventional Commits, no AI attribution, the owner's co-author trailer.
- pre-push: `npm run typecheck && npm test`, only when `package.json` exists.

## Never commit

Secrets, `.env` files, keys, personal data, home folder paths, email addresses other than the noreply co-author line.
