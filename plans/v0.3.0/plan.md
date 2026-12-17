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

Spec: [0003](../../docs/specs/0003-tasktalk-v0-3-0-flow.md). Decision 0009 records the subtask and recurrence data model, bulk-change contract and export format v1. The roadmap's import merge and recurrence reopening choices are fixed in the spec. Record implementation decisions as `Decision:` lines for the lead to add to the decision log.

The baseline is `origin/main` at `17c6256`. The [v0.2.0 release](../../docs/releases/v0.2.0.md) is tagged and published, and its milestone is closed.

## Tasks

Each row owns its listed files inside its wave, including new files below listed directories. No two tasks in a wave share files. Data, account, import/export and sign-in changes require a security-focused review before merge.

| # | Task | Wave | Labels | Files | Depends on | Stories | Tests | Done when | Issue |
|---|---|---|---|---|---|---|---|---|---|
| T1 | Shared contracts, recurrence helpers and dependency checks | 1 | priority:p0 | `src/shared/**` (except `chat-tools.ts`), `tests/shared/**`, `package.json`, `package-lock.json`, `.env.example` | v0.2.0 released | 1–3, 7–10 | Schema limits and invalid inputs; recurrence table tests across month ends, leap years and 1900–2100 | Shared schemas cover subtasks, recurrence, bulk, import/export and account requests. Date helpers calculate next occurrence. dnd-kit packages are pinned exactly after checking the selected versions. Proxy `unknown` address guidance is present. `npm audit --omit=dev` has no high or critical findings, and TypeScript 7/esbuild advisory checks are recorded as `Decision:` lines | - |
| T2 | Data layer and task services | 2 | priority:p0 | `src/server/db/**`, `drizzle/**`, `src/server/services/**`, `src/server/seed.ts`, `tests/server/services/**`, `tests/server/db/**` | T1 | 1–3, 7, 9 | Migration on empty and seeded v0.2.0 databases; two-user isolation for every service; recurrence completion/idempotency/reopen; atomic bulk and import; merge mapping, post-merge limits, invalid row refusal; export then import | Migration adds subtasks and recurrence without editing applied migrations. Service queries scope every operation by `userId`. Multi-row writes are transactional, recurrence behavior follows the spec, export/import preserve defined fields, and seed data includes a subtask and recurring task. Security review passes | - |
| T3 | Account server and reset command implementation | 2 | priority:p0 | `src/server/auth/**`, `scripts/reset-password.ts`, `package.json`, `tests/server/auth/**` | T1 | 8 | Current and wrong password; other sessions revoked but current retained; session list and revoke isolation; account cascade; origin guard and rate limits; reset succeeds and refuses an unknown email | Password change, session list/revocation and account deletion are implemented without schema changes where existing session timestamps suffice. The npm reset command revokes all sessions for the account and prints the new password only to the operator terminal. Unauthorized outcomes do not leak account details. Security review passes | - |
| T4 | REST routes and API wiring | 3 | priority:p0 | `src/server/routes/**`, `src/server/app.ts`, `tests/server/api/**` | T2, T3 | 1–3, 7–9 | Route success and refusal cases; two-user tests; JSON-only bodies; import body limit at 1 MB | Routes expose subtasks, recurrence via task patch, bulk, export/import and account operations. Ownership and atomicity tests pass. Overview route documentation is deferred to T10. Security review passes | - |
| T5 | Command palette and shortcuts | 3 | priority:p1 | `src/web/features/command/**`, `tests/web/command/**` | v0.2.0 released | 6 | Open/close and arrow selection; input suppression; navigation/actions/search; help; axe and keyboard-only tests | Palette uses the feature registry and dialog bus without changing foundation files. All specified actions and shortcuts work accessibly | - |
| T6 | Task editor: subtasks and recurrence | 4 | priority:p1 | `src/web/features/editing/**`, `tests/web/editing/**` | T4 | 1, 2 | Checklist add, rename, tick and delete; recurrence picker rules; failed save retains input | Task editor supports checklist limits and all recurrence rules. Completed occurrence and next occurrence are presented consistently with server behavior. Security review passes | - |
| T7 | Task list: quick add, bulk, drag and progress | 4 | priority:p1 | `src/web/features/tasks/**`, `tests/web/tasks/**` | T4 | 3–5, 9 | Bulk actions and selection range; count confirmation; keyboard/touch/mouse movement; quick add; subtask/repeat badges and Today progress | Bulk bar, quick add controls, project/Today drop targets and keyboard Move to path work. Limits and progress display are clear, with responsive and accessible states. Security review passes | - |
| T8 | Settings, account UI and request timeout | 4 | priority:p1 | `src/web/features/settings/**`, `src/web/lib/api.ts`, `src/web/components/shell/account-menu.tsx`, `tests/web/settings/**`, `tests/web/foundation/lib.test.tsx` | T4 | 7, 8, 10 | Password change and session revoke; account-delete confirmation; JSON/CSV export; import row error; timeout and retry retain input | Settings supports account controls and data import/export. The 15-second timeout exposes retry while retaining entered data. Security review passes | - |
| T9 | End-to-end journeys and test map | 5 | priority:p1 | `e2e/**`, `docs/architecture/tests.md` | T5–T8 | 1–10 | J12 subtasks and recurrence; J13 bulk and keyboard drag; J14 palette keyboard-only; J15 password change/session invalidation, export/import into second account and account deletion; extend J8 for data workflows; axe in both themes | Journeys pass on the scripted-model server. Cross-account checks prove no account can read or change another account's records. Security review passes for sign-in/account and user-data journeys | - |
| T10 | User and architecture documentation | 5 | priority:p2 | `README.md`, `docs/assets/**`, `scripts/screenshots.ts`, `docs/architecture/overview.md`, `docs/data-export-format.md` | T5–T8 | 1–10 | `tests/docs` link check; inspect refreshed screenshots | Route and data-flow documentation matches implementation. Export format v1 and its merge/import rules are documented. Screenshots are refreshed and inspected | - |

```text
W1  T1
W2  T2  T3
W3  T4  T5
W4  T6  T7  T8
W5  T9  T10
```

Wave 3 separates server routes from the command palette. Wave 4 gives the editor, list and settings disjoint feature and test folders. Wave 5 separates end-to-end/test-map ownership from user and architecture documentation. Migration files and schema are owned only by T2. Do not edit `docs/decisions/log.md` in task PRs; the lead records accepted `Decision:` lines.

## Risks

| Risk | How we notice | Undo |
|---|---|---|
| Recurrence date arithmetic drifts at month ends or leap years | Shared table tests include month ends, leap years and supported-year bounds | Fix the helper and preserve stored recurrence rules |
| Bulk writes or import cross account boundaries or partially apply | User-scoped services, two-user tests and transaction failure tests | Revert the service/API task and restore from the pre-change database backup if data was altered |
| Import size or row counts exceed safe limits | 1 MB request cap, full validation and 10,000-task post-merge limit | Reject the complete import before inserts |
| Drag becomes inaccessible or unreliable on touch | Keyboard and touch journeys plus the equivalent Move to menu | Keep Move to available and disable drag sensors that fail |
| Password/session changes weaken account security | Origin/rate-limit tests and required security review | Revert account route/UI changes and invalidate affected sessions |
| Account deletion leaves user-owned rows | Cascade verification counts every user-owned table | Correct cascade migration and service before release |

## Release check

| Check | How | Pass when |
|---|---|---|
| CI | `gate` on main, unit tests on both systems, end-to-end log shows Playwright ran | All green |
| Upgrade | Start v0.3.0 on a seeded v0.2.0 database file | Existing data is intact and new features work |
| Browser journeys | `npm run test:e2e` against the build, retries off | All pass, including new keyboard journeys |
| Security | Fresh focused review of sign-in/session/password and all import/export/account data paths | No unresolved findings; review is recorded before merge |
| Isolation | Two fresh accounts through REST and UI | B never sees or changes A's rows |
| Data round trip | Export account A; import to account B with Inbox and same-name project/label present | Expected fields and new ids; no duplicate Inbox/project/label |
| Operator reset | Run `npm run user:reset-password` on a scratch database | New password works, prior password fails, unknown email is refused |
| Accessibility | axe on all changed screens in light and dark, plus keyboard/touch journeys | No serious or critical issue; all features operable |
| Privacy | `pdz private-check --all --history` here and on a fresh clone of the published repo | Clean |
| Records | `pdz track check --release v0.3.0`; decision lines, release notes and changelog | Clean |
| Shipped app | Tagged build tested end to end; results posted to release issue; test data deleted | Every row passes or a not-run result states its reason |
