---
title: Test map
updated: 2026-12-20
---

# Test map

Which command proves what, where it runs and how it is joined. Written for v0.1.0, extended for the redesign of v0.2.0. CI must run every command written in backticks; `pdz repo-check` fails when one is missing. Commands with no CI job of their own are plain text, so this file never claims a check that does not run. Run them all on your computer before you open a pull request.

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
| First-load budget, after a build | `npm run check:bundle` | CI job `build` | none |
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
| Flow journeys J16–J21 (checklist, repeat, quick add, bulk, keyboard drag, command palette, account sessions, export and mapped import, local-day progress, timeout recovery) | end to end, J16–J18 in `e2e/editing.spec.ts` and J19–J21 in `e2e/account-data.spec.ts` | Real cookies for two sessions, a real clock, downloads and a route-level timeout |
| Accessibility rules | end to end with axe, on every screen and chat state in two themes (J10) | axe needs a rendered page and real styles |
| Motion: its length, that it can be interrupted, and that it is gone when less is asked for | end to end, read from the running animations | jsdom runs no transition, animation or view transition |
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
| Hostile text | A title like `<img src=x onerror=alert(1)>`, quote characters, and a title that tells the assistant to delete everything | Shown as plain text; stored unchanged; no delete without approval. `tests/server/api/instruction-title.test.ts` proves the last for a task titled as an order that the scripted model reads and then asks to delete; `e2e/content.spec.ts` shows the script-like title as text in the row, the dialogs, the question and the receipt |

## Main journeys (end to end)

Run against the built app on port 4312 (fresh `data/e2e.db`, the scripted mock model) and, for J7 and J10, a second server on port 4313 with no model (fresh `data/e2e-nomodel.db`); one viewport of 1280 by 800 unless stated. The app allows 10 sign-ups from one address in 15 minutes, so only J1 uses the sign-up form; other journeys write their account into the database and sign in. The scripted model picks its script from a `[script:<name>]` marker at the start of the test message; it never interprets words.

| # | Journey | Must see |
|---|---|---|
| J1 | Sign up, land on the empty Inbox, reload, sign out, sign in again | The empty state, the same session after reload, the sign-in page after sign-out |
| J2 | Create a project and a task with a due date, priority and a label by the UI; complete it; reopen it | The task in the project, Today and the label view; counts change; the completed filter shows it |
| J3 | Edit inline, edit in the dialog, delete with confirmation, search and filter | Values change; a failed validation keeps the old ones; the filter count |
| J4 | Chat: "add two tasks, then mark the first done" | Streamed text, a receipt for each of the three changes, the list updates without reload, clicking a receipt highlights the row |
| J5 | Chat: delete a task, choose Keep, ask again, choose Delete | Nothing deleted after Keep; deleted after Delete; receipt says so |
| J6 | Chat model error | The error with "Try again"; earlier changes still there; the next message works |
| J7 | The second server, with no model configured | "No AI model configured" and a disabled input; the task UI still works |
| J8 | Two accounts | B never sees A's tasks in any view or search; B's chat (script `foreign-update:<id>`) cannot find or change A's task by title or id; A's direct URL fetch of B's task id is 404; A's checklist item and repeat rule survive a reload and reopening the task dialog |
| J9 | Widths 1280, 900, 768, 390 and 360 px | Three panes; the chat as a slide-over at 900 and 768 px; one pane and a bottom bar on a phone; no sideways scroll at any of the five, also with the longest project and label names at 360 px; targets at least 40 px high and wide in the list and chat at 390 px, and in the header, list, menus, pickers, dialogs, chat and bottom bar at 360 px; the bottom bar stays above an emulated 34 px gesture area |
| J10 | Theme and keyboard | Light and dark both pass axe on sign-in, sign-up, the list, empty and not-found views, each dialog, the account menu, the phone list, menu and chat, and the chat ready, thinking, streaming, with receipts and a question, with a model error and with no model; the whole of J2 done with the keyboard only; Shift+Tab up a scrolled list never puts the focused control under a group heading |
| J11 | Seeded data | After npm run db:seed the demo account shows the made-up projects and about 20 tasks |
| J12 | Motion | The menu and the chat are seen at several places on their way in and out. A real mouse click opens a second view while the first fade is held in progress. A completion moves for 250 ms or less and the row stays until it has. With reduced motion every duration is under 1 ms, nothing animates and no view transition starts. |
| J13 | A title that looks like a script | Shown as text in the row, the edit field, the delete question, the chat question and the receipt; nothing runs and nothing is fetched |
| J14 | Delete the project on screen, with and without motion | The Inbox heading has focus; the only request naming the project is the delete itself; no refused request and no console error |
| J15 | Starter suggestions | Each fills the message box and focuses it; nothing is sent until the person presses Enter |
| J16 | Checklist, repeat and chat completion | Add, tick, rename and delete checklist items in the task dialog and see the completed/total count on the row; completing a repeating task keeps the done task and opens its next occurrence with fresh unchecked items; a chat completion uses the same repeat rule |
| J17 | Quick add, bulk changes and keyboard drag | Quick add creates a task from the explicit date, priority and project controls with the words only as its title; select by checkbox, Shift-click and Ctrl+A, then complete, reopen, move, set priority, set or clear due date and delete with a count confirmation; drag or Move to a project or Today with mouse, touch and keyboard, and the list shows drop targets while the sidebar is hidden |
| J18 | Command palette and shortcuts | Ctrl/Cmd+K opens the palette and Escape closes it; it navigates to views, projects and labels, runs new task, theme, open chat and Settings, and searches open and done tasks on and off the list; n, /, g then i/t/u and ? act in a list and stay inactive while typing or while a dialog is open |
| J19 | Two sessions, password change, revoke, delete and isolation | Two contexts of one account; changing the password in one signs the other out; the other signs in with the new password and its session can be revoked from Settings; deleting the account with email and password lands on sign-in and the account no longer signs in; a second account never sees or fetches the first one's project, label, task or export |
| J20 | Export and mapped import | Export JSON from Settings downloads the account's projects, labels, tasks and checklists; importing it into a fresh account adds the tasks with fresh ids plus the unmatched project and labels, matching the existing Inbox; a bad file shows row-level errors naming the collection and row and changes nothing |
| J21 | Local-day progress and timeout recovery | The Today progress badge counts open tasks due today or earlier and done tasks completed on the browser's local calendar day, including tasks without a date, in a zone whose local date differs from UTC; a timed-out quick add keeps the typed title, date and priority, says the outcome is unknown, Try again re-checks the server without sending the write again, and Resubmit adds the task |

J16 to J18 live in `e2e/editing.spec.ts` (end to end) and J19 to J21 in `e2e/account-data.spec.ts` (end to end). J8 lives in `e2e/isolation.spec.ts`; J10 lives in `e2e/theme.spec.ts`.

What these do not prove: axe does not judge the contrast of the shimmering "Thinking…" text, which is painted by a gradient between two colours that the theme test checks; the phone chat takes the page's place without sliding, so only the menu and the tablet chat are measured as slide-overs; only Chromium is run.

## Rules for these tests

- Each test makes its own users and data and cleans up; none depends on order. End-to-end tests give every test a new account, except J11, which reads the demo account. They run one at a time: the suite is short, and running it with several workers has not been tried.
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
| `npm run lint` | 6 s alone, 11 s with other work running | Commit 10 s | 2026-12-17 |
| `npm run typecheck` | 4 s alone, 10 s with other work running | Push 60 s | 2026-12-17 |
| `npm test` | 35 to 66 s with other work running, 979 tests and 2 live ones skipped | Push 60 s | 2026-12-17 |
| `npm run build` | 2 s | Pull request 5 min | 2026-12-17 |
| `npm run test:e2e` | 2.2 to 2.5 min in three runs, 35 tests, with its own build, on a computer also running other work | Pull request 5 min | 2026-12-17 |

Shards: none. Shard only a suite measured over 5 minutes. A unit or integration test is given up on after 30 seconds (`vitest.config.ts`), so that a busy computer does not fail a slow but working test.

## Measured in the browser

Printed by the end-to-end run; times vary by a few frames from run to run.

| What | Measured | Limit | On |
|---|---|---|---|
| Completion: longest motion on the row | 250 ms | 250 ms | 2026-12-17 |
| Completion: click to last moving frame | 259 ms | none | 2026-12-17 |
| Completion: click to the row gone | 280 ms | at least 250 ms | 2026-12-17 |
| Completion with reduced motion: click to the row gone | 44 ms, with 0.01 ms of motion | under 250 ms for removal and under 1 ms of motion | 2026-12-17 |
| Menu slide, and tablet chat slide | 13 and 14 places between the ends, each way | at least 3 | 2026-12-17 |

## First-load budget

The post-build check (`npm run check:bundle`) measured 413,945 bytes on 2026-12-17, 47% below the 782,350 bytes of v0.1.0. The limit is 430,000 bytes.

## Expected errors

A test that causes an error on purpose prints `expected, a test causes this on purpose` next to it. Any other error in a log fails the run.
