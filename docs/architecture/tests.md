---
title: Test map
updated: 2026-12-17
---

# Test map

Which command proves what, where it runs and how it is joined. Written for v0.1.0. CI must run every command written in backticks; `pdz repo-check` fails when one is missing. Commands with no CI job of their own are plain text, so this file never claims a check that does not run. Run them all on your computer before you open a pull request.

| Kind | Command | Where it runs | Shards |
|---|---|---|---|
| Lint and format | `npm run lint` | commit (changed files), CI job `lint` | none |
| Types | `npm run typecheck` | push, CI job `typecheck` | none |
| Unit and integration, every vitest project at once | `npm test` | push, CI job `unit` on ubuntu-latest and windows-latest | none |
| Backend (units: services, auth rules, tools, schemas), a part of the row above | npx vitest run --project server | the same run | none |
| Frontend (components, hooks, grouping, registry), a part of the row above | npx vitest run --project web | the same run | none |
| Integration (REST and chat routes on a real in-memory SQLite) | npx vitest run --project server tests/server/api tests/server/ai | the same run | none |
| Contract (error body, route table, tool input shapes, UI message stream) | not needed as a separate suite: the Hono app type is shared with the web client and checked by npm run typecheck, and the route table and error body are asserted in the integration tests | | |
| End to end (Playwright, Chromium only, with axe) | `npm run test:e2e` | CI job `e2e` (decision 0007); it builds the app, starts the two servers and keeps the Playwright report | none, one worker |
| Live model (opt-in) | npx vitest run tests/live | the owner's computer only, with `AI_API_KEY` set; CI never sets it, so the suite reports as skipped | none |
| Build | `npm run build` | CI job `build` | none |
| Smoke | the end-to-end suite runs against the npm run build output served by the same entry file as npm start, so it is the smoke test | CI job `e2e` on main and pull requests | none |

npm test runs the Backend, Frontend and Integration rows together (all vitest projects, including the skipped live suite). The model in every CI test is the AI SDK mock; the live suite is the one place a real model is called, and it never runs without a key.

## Levels: what proves what

| Behaviour | Level | Why there |
|---|---|---|
| Task, project and label rules (limits, Inbox, completion time, move on project delete) | unit, with an in-memory database | A rule on one side; fast |
| Ownership: user A against user B's rows | unit at the services, again at integration for REST and chat; `tests/server/api/view-isolation.test.ts` gives two people a task in each of Inbox, Today and Upcoming | The same fact can fail in three places; each has its own path |
| Password hashing, token hashing, session expiry and sliding, cookie flags, origin check, rate limit | unit and integration | Needs a real database and the real cookie handling |
| Zod schemas (every field's limits) | unit | One place for the bad inputs below |
| Tool input shapes, receipts, approval gate, step limit, no id from the model | integration with `MockLanguageModelV4` | A scripted model is the cheapest honest model |
| The start-up gate for the mock model (test, development, production) | integration (starts the app function with each environment) | Pure configuration |
| Route table and error body | integration | Contract of the API |
| Grouping of tasks into Overdue, Today, This week, Later, No date; date helpers | unit (shared and web) | Pure functions |
| Feature registry, theme choice, query invalidation on a receipt, highlight store | component and hook tests (jsdom) | State without a browser |
| Forms, dialogs, list rows, empty and error states, chat panel states (no model, error, approval) | component tests (jsdom and Testing Library) | What a part shows and does for given data |
| Real focus handling, layout at three widths, streaming in a real browser, cookies, reload | end to end | Needs a real browser |
| Accessibility rules | end to end with axe, on five screens in two themes | axe needs a rendered page and real styles |
| A real model fills the tool schemas well | live | Only a real model can fail this |

## Bad inputs that must be refused

Each row is a test that checks the refusal, and that nothing was changed (row counts or the list are read back).

| Where | Input | Must happen |
|---|---|---|
| Sign-up | Invalid email; empty; 254+ characters; password under 8 or over 128 characters; email already used in another letter case | 400 or 409 with the field named; no user, no project, no session |
| Sign-in | Wrong password; unknown email; 11th failure inside 15 minutes for one email and address; right password after the limit; a failing email does not block another email | Same message for the first two; 429 for the third and fourth; no cookie; the other email signs in |
| Sign-up | 11th attempt from one address inside 15 minutes | 429, no user |
| Session | Cookie with a changed signature; cookie of a signed-out session; expired session; no cookie | 401 on every protected route; sign-out twice, or with no session, answers 204 |
| Origin | A JSON POST with a foreign `Origin`; a JSON POST with no `Origin`; a form content type; an `Origin` host equal to `Host`; one listed in `APP_ORIGINS` | 403 and no change for the first three; accepted for the last two (a missing `Origin` is refused for every change) |
| Projects | Empty or 61-character name; duplicate name in another letter case; rename or delete the Inbox; 51st project; another user's id | 400, 409, 403, 409 `LIMIT_REACHED`, 404 |
| Tasks | Empty or 201-character title; notes over 2000; due date `2026-02-30`, `tomorrow`, `2026-1-1`; priority `critical`; 6th label; label of 31 characters; another user's project id or task id; the 10,001st task (rows inserted directly) | 400, 404 or 409 `LIMIT_REACHED`; the task is unchanged |
| Tasks | Complete a done task; reopen an open task | 200, no change, no error |
| List query | Unknown `view`; `view=project` without `projectId`; `status=maybe`; a `q` over 100 characters; a missing or malformed `today` (also on `/tasks/counts`) | 400 |
| Labels | Duplicate in another letter case; another user's label id; the 101st label | 409, 404, 409 `LIMIT_REACHED` |
| Chat | No session; foreign `Origin`; body over 100 KB; no messages; more than 30 requests in a minute; no model configured | 401, 403, 413 `PAYLOAD_TOO_LARGE`, 400, 429, 503 `MODEL_NOT_CONFIGURED` |
| Chat tools | The model passes a `userId`, an id of another user, an invalid enum, an empty `updateTask`, a title over 200 characters | The extra field is dropped or refused; `NOT_FOUND` or `VALIDATION_ERROR` as a value; nothing changed |
| Chat approval | A request that claims `deleteTask` was approved without the user's response; a response of "keep"; a response for a task already deleted | The task stays; or `NOT_FOUND` as a value |
| Chat model | Provider error, rate limit, no answer within 60 seconds (abort), a broken stream, a tool that throws | `MODEL_ERROR` or an error part in the stream; earlier changes stay; no key or stack trace in the text |
| Mock gate | `AI_PROVIDER=mock` with `NODE_ENV` production; with development; with test (rule in `src/server/config.ts`, read by `getModel`) | Refuses to start; ignored with a warning; accepted |
| Seed | npm run db:seed with `NODE_ENV=production`; run twice | Refuses; second run adds nothing |
| Start | The app started with a missing `data` folder | The folder is created and migrations applied |
| Hostile text | A title like `<img src=x onerror=alert(1)>`, quote characters, and a title that tells the assistant to delete everything | Shown as plain text; stored unchanged; no delete without approval. `tests/server/api/instruction-title.test.ts` proves the last for a task titled as an order that the scripted model reads and then asks to delete; how a title is rendered is not tested |

## Main journeys (end to end)

Run against the built app on port 4312 (fresh `data/e2e.db`, the scripted mock model) and, for J7, a second server on port 4313 with no model (fresh `data/e2e-nomodel.db`); one viewport of 1280 by 800 unless stated. The app allows 10 sign-ups from one address in 15 minutes, so only J1 uses the sign-up form; other journeys write their account into the database and sign in. The scripted model picks its script from a `[script:<name>]` marker at the start of the test message; it never interprets words.

| # | Journey | Must see |
|---|---|---|
| J1 | Sign up, land on the empty Inbox, reload, sign out, sign in again | The empty state, the same session after reload, the sign-in page after sign-out |
| J2 | Create a project and a task with a due date, priority and a label by the UI; complete it; reopen it | The task in the project, Today and the label view; counts change; the completed filter shows it |
| J3 | Edit inline, edit in the dialog, delete with confirmation, search and filter | Values change; a failed validation keeps the old ones; the filter count |
| J4 | Chat: "add two tasks, then mark the first done" | Streamed text, a receipt for each of the three changes, the list updates without reload, clicking a receipt highlights the row |
| J5 | Chat: delete a task, choose Keep, ask again, choose Delete | Nothing deleted after Keep; deleted after Delete; receipt says so |
| J6 | Chat model error | The error with "Try again"; earlier changes still there; the next message works |
| J7 | The second server, with no model configured | "No AI model configured" and a disabled input; the task UI still works |
| J8 | Two accounts | B never sees A's tasks in any view or search; B's chat (script `foreign-update:<id>`) cannot find or change A's task by title or id; A's direct URL fetch of B's task id is 404 |
| J9 | Three widths (1280, 900 and 390 px) | Three panes; chat as a slide-over; bottom bar; no sideways scroll at 360 px, also with the longest project and label names; every button, checkbox and link of the list and chat at least 40 px high and wide at 390 px |
| J10 | Theme, motion and keyboard | Light and dark both pass axe on sign-in, sign-up, list, dialog and chat; with reduced motion emulated, the highlight and the transitions do not animate; the whole of J2 done with the keyboard only |
| J11 | Seeded data | After npm run db:seed the demo account shows the made-up projects and about 20 tasks |

## Rules for these tests

- Each test makes its own users and data and cleans up; none depends on order. End-to-end tests give every test a new account, except J11, which reads the demo account. They run one at a time: fixtures and the seed command write to the database from their own process, and SQLite refuses a server transaction that another process has written under.
- No sleeping. Wait for a visible condition with a time limit. The mock model streams with no delay. The clock is fixed where a date matters (unit tests pass `today`; end to end uses dates relative to the browser's date).
- Retries are off in CI; a pass on retry still fails the run, and the flaky test gets an issue.
- A test that causes an error on purpose prints `expected, a test causes this on purpose` next to it. Any other error line in a log fails the run.
- A bug fix starts with a test that fails because of the bug.

## Checks that run today

| Check | Command | Runs in |
|---|---|---|
| Private items and secrets | pdz private-check --all --history | CI job `private-check` |
| Repo standard | pdz repo-check | CI job `private-check` |
| Workflow lint | actionlint | CI job `workflows` |
| Secret scan | gitleaks | CI job `secrets` |
| Commit messages | .github/scripts/check-commits.mjs | CI job `commits`, on pull requests |
| Lint and format | `npm run lint` | CI job `lint` |
| Types | `npm run typecheck` | CI job `typecheck` |
| Unit and integration | `npm test` | CI job `unit`, on ubuntu-latest and windows-latest |
| Build | `npm run build` | CI job `build` |
| End to end, with axe | `npm run test:e2e` | CI job `e2e` |

## Times

| Suite | Measured | Limit | On |
|---|---|---|---|
| `npm run lint` | 6 s | Commit 10 s | 2026-12-17 |
| `npm run typecheck` | 4 s | Push 60 s | 2026-12-17 |
| `npm test` | 23 s, 804 tests and 2 live ones skipped | Push 60 s | 2026-12-17 |
| `npm run build` | 2 s | Pull request 5 min | 2026-12-17 |
| `npm run test:e2e` | 32 s, 17 tests, with its own build | Pull request 5 min | 2026-12-17 |

Shards: none. Shard only a suite measured over 5 minutes. A unit or integration test is given up on after 30 seconds (`vitest.config.ts`), so that a busy computer does not fail a slow but working test.

## Expected errors

A test that causes an error on purpose prints `expected, a test causes this on purpose` next to it. Any other error in a log fails the run.
