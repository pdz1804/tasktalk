---
title: v0.3.0, productivity and account
status: ready
release: v0.3.0
created: 2026-12-17
updated: 2026-12-17
specs: [0003]
decisions: [0009]
---

# v0.3.0 "Flow": productivity and account

Goal: add subtasks, recurring tasks, bulk edits, drag to move, quick add, command palette, export/import and account management while preserving v0.1.0 and v0.2.0 behavior.

Spec: [0003](../../docs/specs/0003-tasktalk-v0-3-0-flow.md). [Decision 0009](../../docs/decisions/0009-flow-data-and-account-contracts.md) records the schema and API contracts. The remaining choices are in the [decision log](../../docs/decisions/log.md). Record new implementation decisions as `Decision:` lines for the lead.

The baseline is `origin/main` at `17c6256`. The [v0.2.0 release](../../docs/releases/v0.2.0.md) is tagged and published, and its milestone is closed.

## Tasks

Each row owns its listed files inside its wave, including new files below listed directories. No two tasks in a wave share files. Data, account, import/export and sign-in changes require a security-focused review before merge.

| # | Task | Wave | Labels | Files | Depends on | Stories | Tests | Done when | Issue |
|---|---|---|---|---|---|---|---|---|---|
| T1 | Shared contracts, recurrence helpers and dependency checks | 1 | priority:p0 | `src/shared/**` (except `chat-tools.ts`), `tests/shared/**`, `package.json`, `package-lock.json`, `.env.example` | - | 1–3, 7–9 | Strict rule and payload schemas; next-date tables for overdue tasks, month ends, leap years and 1900–2100; valid and invalid time zones | Publish the new request and export schemas from decision 0009. T2 adds the task and count response fields with their producers. Pin `@dnd-kit/core` exactly after checking its version. Add proxy `unknown` address guidance and record the production audit, TypeScript 7 and esbuild results. Security review passes | #65 |
| T2 | Data layer and task services | 2 | priority:p0 | `src/server/db/**`, `drizzle/**`, `src/server/services/**`, `src/server/seed.ts`, `src/shared/tasks.ts`, `tests/server/services/**`, `tests/server/db/**`, `tests/server/api/routes.test.ts`, `tests/server/api/isolation.test.ts`, `tests/server/ai/chat-tools.test.ts`, `tests/web/tasks/fixtures.ts`, `tests/web/tasks/helpers.tsx`, `tests/web/editing/helpers.tsx`, `tests/web/chat/receipt-click.test.tsx` | T1 | 1–3, 7, 9 | Migrate empty and seeded databases; two-user service tests; single, bulk and chat completion with cap and duplicate prevention; post-merge limits, invalid rows, CSV safety and JSON round trip; Today counts across midnight and DST | Add checklist and recurrence storage in a new migration. Apply decision 0009 in user-scoped transactions and keep `completeTask` returning the original `Task`. Add response fields and update callers' typed fixtures, mocked counts responses and existing counts assertions in this task. Add browser-day counts with UTC fallback, and seed a checklist and repeating task. Security review passes | #66 |
| T3 | Account routes, session context and operator reset | 2 | priority:p0 | `src/server/auth/**`, `scripts/reset-password.ts`, `package.json`, `tests/server/auth/**` | T1 | 8 | Wrong password, mismatched email, old-password sign-in race, expiry and revoke isolation, current-cookie clearing even on renewal, cascade, origin, body and rate limits, reset | Implement and protect the account endpoints in `auth/routes.ts` where the existing auth mount already serves them. `requireUser` sets internal `sessionId` on `AuthEnv` along with `userId`. Session list exposes separate public ids. Implement the reset script and its npm entry. Security review passes | #67 |
| T4 | Data REST routes and shared client deadline | 3 | priority:p0 | `src/server/routes/**`, `src/server/app.ts`, `src/web/lib/api.ts`, `src/web/lib/query.ts`, `tests/server/api/**`, `tests/web/chat/chat-panel.test.tsx`, `tests/web/foundation/lib.test.tsx` | T2, T3 | 1–3, 7–10 | Success and refusals; two-user isolation; streamed 1 MiB import limit without Content-Length; JSON and origin guards; counts with and without time zone; timeout before headers and during body reads; caller cancellation; chat streaming past 15 seconds; no automatic retry after timeout | Expose checklist, recurrence, bulk and transfer routes with the per-route import cap. Account routes stay with T3. The common client gives non-streaming calls, including body reads, a 15-second deadline, composes caller cancellation and exposes the client-only `ApiError(0, "TIMEOUT", ...)` to T6–T8. The `/api/chat` stream keeps its existing deadline, auth and error handling. Timed-out queries can be retried manually, and writes are never replayed automatically. Security review passes | #68 |
| T5 | Command palette and shortcuts | 3 | priority:p1 | `src/web/features/command/**`, `src/web/lib/dialog-bus.ts`, `src/web/lib/shell-actions.ts`, `src/web/components/shell/app-shell.tsx`, `tests/web/command/**`, `tests/web/foundation/shell.test.tsx` | - | 6 | Palette and help focus and Escape; shortcut suppression; search on and off list; shell chat opens and keeps its existing focus behavior; navigation/actions; keyboard and axe | Register lazy signed-in overlays and add palette/help requests to the dialog bus. Expose the existing shell chat opener to overlays and preserve shell ownership of chat state. Focus the existing list search field for /, or open the palette in task-search mode if that field is unavailable. Point the Settings action at registered `/settings` and show it once that route exists | #69 |
| T6 | Task editor: subtasks, recurrence and retry | 4 | priority:p1 | `src/web/features/editing/**`, `tests/web/editing/**` | T4, T5 | 1, 2, 10 | Checklist actions and limits; every repeat rule; clearing the due date; timeout recovery retains typed values | Task dialog supports checklist and repeat rules. Own Try again for editor and confirmation dialogs. After a lost save response, recheck relevant task or project state before offering manual resubmission. Security review passes | #70 |
| T7 | Task list: quick add, bulk, drag, badges and progress | 4 | priority:p1 | `src/web/features/tasks/**`, `src/web/components/shell/app-shell.tsx`, `tests/web/tasks/**`, `tests/web/foundation/shell.test.tsx` | T4, T5 | 1–5, 9, 10 | Shell-integrated mouse, touch and keyboard drag at desktop and phone widths; Move to equivalent; bulk range and delete count; quick add, badge and progress cases; timeout recovery | Mount one drag context in the signed-in shell around both sibling sidebar and main regions. Preserve the shell chat action from T5. Show Project and Today targets in the list during a drag when the sidebar is hidden. Reuse the same move actions for drag and Move to. Keep dnd-kit behind the lazy shell. Add quick add, bulk, badges, and unfiltered Today progress with date and zone in the cache key. Own retry UI for list and inline actions. Security review passes | #71 |
| T8 | Settings, account UI and retry | 4 | priority:p1 | `src/web/features/settings/**`, `src/web/features/auth/**`, `src/web/components/shell/account-menu.tsx`, `tests/web/settings/**`, `tests/web/auth/**` | T4, T5 | 6–8, 10 | Settings route, export download, row and oversized-file messages, wrong password keeps session, cookie-clearing paths, timed-out forms keep input and recheck before resubmission | Register lazy protected `/settings` and link it from the account menu. Use the shared timeout from T4 and own Try again for account, auth and data transfer screens. Security review passes | #72 |
| T9 | End-to-end journeys and test map | 5 | priority:p1 | `e2e/**`, `docs/architecture/tests.md` | T5, T6, T7, T8 | 1–10 | J16 checklist, repeat and chat completion; J17 quick add, bulk and keyboard drag; J18 palette on and off list; J19 two-session password, revoke and delete flow; J20 export and mapped import; J21 local-day progress and timeout recovery. Extend J8 for new data paths and J10 for axe | Pass on the scripted-model server and preserve J1–J15. Cover two-account isolation and both themes. Security review passes for sign-in/account and user-data journeys | #73 |
| T10 | User and architecture documentation | 5 | priority:p2 | `README.md`, `docs/assets/**`, `scripts/screenshots.ts`, `docs/architecture/overview.md`, `docs/data-export-format.md` | T5, T6, T7, T8 | 1–10 | `tests/docs` link check; inspect refreshed screenshots | Route and data-flow documentation matches implementation. Export format v1 and its merge/import rules are documented. Screenshots are refreshed and inspected | #74 |

```text
W1  T1
W2  T2  T3
W3  T4  T5
W4  T6  T7  T8
W5  T9  T10
```

T5 owns the shell and its test in wave 3, then T7 owns them in wave 4. T8 owns the separate account-menu file. T2 updates existing counts assertions and fixtures in wave 2 before T4 extends API tests in wave 3. T4 delivers the shared timeout code and helpers before any of the wave 4 retry UIs start. Only T2 writes migrations. The lead appends implementation decisions to the log.

Keep command, settings and drag code behind the signed-in lazy boundary. Each web task runs `npm run build` and `npm run check:bundle` against the 430,000-byte cap before merge. Use the existing server error codes for Flow. If an implementation introduces a server code, its task must update the shared error schema and `knownCodes` in `src/web/lib/api.ts` together, with file ownership resolved before starting that work. `TIMEOUT` is a client-only `ApiError` code.

For a timed-out write, the owning UI keeps form values, reports that the outcome is unknown and uses Try again to refresh or check the relevant server state without replaying the write. Account screens check the session and take the existing sign-in path if it ended. Auth screens check `/me` before retrying. Import checks the account's data before the user chooses whether to upload again. Existing chat retry behavior is retained.

## Risks

| Risk | How we notice | Undo |
|---|---|---|
| Recurrence date arithmetic drifts at month ends or leap years | Shared table tests include month ends, leap years and supported-year bounds | Fix the helper and preserve stored recurrence rules |
| Bulk writes or import cross account boundaries or partially apply | User-scoped services, two-user tests and transaction failure tests | Revert the service/API task and restore from the pre-change database backup if data was altered |
| Import size or row counts exceed safe limits | 1 MiB request cap, full validation and post-merge caps for tasks, projects and labels | Reject the complete import before inserts |
| Drag becomes inaccessible or unreliable on touch | Keyboard and touch journeys plus the equivalent Move to menu | Keep Move to available and disable drag sensors that fail |
| Password/session changes weaken account security | Origin/rate-limit tests and required security review | Revert account route/UI changes and invalidate affected sessions |
| Account deletion leaves user-owned rows | Cascade verification counts every user-owned table | Correct cascade migration and service before release |

## Release check

| Check | How | Pass when |
|---|---|---|
| CI | `gate` on main, unit tests on both systems, end-to-end log shows Playwright ran | All green |
| Upgrade | Start v0.3.0 on a seeded v0.2.0 database file | Existing data is intact and new features work |
| Browser journeys | `npm run test:e2e` against the build, retries off | All pass, including new keyboard journeys |
| First load | `npm run build` followed by `npm run check:bundle` | First-load JavaScript stays at or below 430,000 bytes |
| Security | Fresh focused review of sign-in/session/password and all import/export/account data paths | No unresolved findings; review is recorded before merge |
| Isolation | Two fresh accounts through REST and UI | B never sees or changes A's rows |
| Data round trip | Export account A; import to account B with Inbox and same-name project/label present | Expected fields and new ids; no duplicate Inbox/project/label |
| Operator reset | Run `npm run user:reset-password` on a scratch database | New password works, prior password fails, unknown email is refused |
| Accessibility | axe on all changed screens in light and dark, plus keyboard/touch journeys | No serious or critical issue; all features operable |
| Privacy | `pdz private-check --all --history` here and on a fresh clone of the published repo | Clean |
| Records | `pdz track check --release v0.3.0`; decision lines, release notes and changelog | Clean |
| Shipped app | Tagged build tested end to end; results posted to release issue; test data deleted | Every row passes or a not-run result states its reason |
