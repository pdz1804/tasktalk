---
title: v0.2.0, a redesigned interface
status: ready
release: v0.2.0
created: 2026-12-17
updated: 2026-12-17
specs: [0002]
decisions: [0008]
---

# v0.2.0 "Glow": a redesigned interface

Goal: the app is visibly more attractive in light and dark, the list and the chat feel alive, and the first load is at least 45% lighter (at most 430,000 bytes). Behaviour is frozen: no API, schema or contract change, and every v0.1.0 story still passes; the one deliberate exception is that the chat's starter suggestions fill the message box instead of sending.

Spec: [0002](../../docs/specs/0002-interface-redesign-v0-2-0.md). The visual direction is recorded as decision 0008 by task T1. Later milestones: [roadmap](../../docs/roadmap.md).

## Tasks

Each row owns its files inside its wave. A task changes only files it lists (and creates new files under the folders it lists). Stories are those of spec 0002.

| # | Task | Wave | Labels | Files | Depends on | Stories | Tests | Done when | Issue |
|---|---|---|---|---|---|---|---|---|---|
| T1 | Mockups of three visual directions, render and judge | 1 | priority:p0 | `docs/design/mockups/**`, `docs/design/judging.md`, `scripts/render-mockups.ts`, `docs/decisions/0008-visual-direction.md`, `docs/decisions/README.md` (one row) | - | 1 | The render script runs headless Chromium (Playwright, already a dependency) over every mockup at 360, 768 and 1280 px in light and dark | Story 1 met. Mockups use no network (inline CSS, system font fallback). A fresh judge scored the screenshots and record 0008 is accepted | #39 |
| T1b | Serif display font package | 1 | priority:p0 | `package.json`, `package-lock.json` | T1 | 2 | Install and build pass | `@fontsource-variable/newsreader` 5.3.1 is a dependency, as decision 0008 asks | #49 |
| T2 | Tokens, theme, primitives and motion tokens | 2 | priority:p0 | `src/web/styles/**`, `src/web/theme/**`, `src/web/components/ui/**`, `src/web/components/empty-state.tsx`, `tests/web/foundation/primitives.test.tsx`, `tests/web/foundation/theme.test.tsx` | T1, T1b | 2, 3, 5 | Contrast asserted per token pair, primitives keep their roles and focus, reduced-motion rule, and the app serves any new font itself | The winning direction's tokens are live in both themes, durations and easings are tokens, the exported names and props of the primitives and of `empty-state.tsx` are kept, the selectors of the rules below are unchanged and the existing foundation tests pass | #40 |
| T3 | Route splitting and a bundle budget | 2 | priority:p1 | `src/web/router.tsx`, `src/web/registry.ts`, `src/web/main.tsx`, `src/web/features/*/index.ts`, `src/web/features/*/routes.tsx`, `src/web/components/shell/app-shell.tsx` (lazy loading and Suspense only), `src/web/app.tsx`, `src/web/lib/use-me.ts`, `src/web/lib/api.ts`, `src/web/lib/query.ts`, `src/web/features/auth/failures.ts`, `src/web/features/auth/screens.ts`, `src/web/features/auth/auth-form.tsx`, `tests/web/foundation/helpers.tsx`, `AGENTS.md` (command table), `vite.config.ts`, `scripts/check-bundle.ts`, `package.json` (script `check:bundle` only), `.github/workflows/ci.yml` (one step in `build`), `tests/web/foundation/registry.test.tsx`, `tests/web/foundation/router.test.tsx`, `tests/web/foundation/bundle.test.ts` | T1 | 7 | Registry still loads features, a fallback shows while a screen loads, the 401 guard is unchanged, the budget script fails on an oversized fixture, a screen and the sign-in schema that fail to load show the could-not-reach message, a 401 whose error schema fails to load still leads to sign-in | The registry keeps loading feature modules eagerly while screens and the chat load when needed. `build.manifest` is on; first load is the entry chunk, its static imports and the chunks of the sign-in route. The v0.1.0 size and the new one are reported to the lead for the test map; the budget is the new size plus 10%, never above 430,000 bytes minified, and the build job fails above it. Zod leaves the first load: the sign-in schema is imported at submit and prefetched when idle (same rules and messages), `useMe` starts loading it with its request, and the notification area, shell, sidebar, task page, chat and dialogs are lazy. `src/web/lib/cn.ts` and the toast component are not touched. A chunk that fails to load shows the existing could-not-reach message. If the build is still above 430,000 bytes, stop and report. A security-focused fresh review passes before merge, since sign-in and the handling of a lost session change | #41 |
| T4 | Shell redesign | 3 | priority:p1 | `src/web/components/shell/**`, `src/web/app.tsx`, `tests/web/foundation/shell.test.tsx` | T2, T3 | 5, 6 | Three widths, the page behind the slide-over is inert, bottom bar, account menu, views cross-fade and skip it without browser support or with reduced motion | The shell has the new look, the slide-over still makes the page behind it inert, views cross-fade where the browser can, the bottom bar respects safe-area insets and targets are at least 40 px below 768 px | #42 |
| T5 | Task list redesign, and clean delete of the open project | 3 | priority:p1 | `src/web/features/tasks/**`, `src/web/features/editing/project-dialog.tsx`, `src/web/features/editing/close.ts`, `tests/web/tasks/**`, `tests/web/editing/project-and-confirm.test.tsx` | T2, T3 | 3, 6, 8, 9 | Completion lasts 250 ms or less (read from the motion token), row actions appear on keyboard focus and are always shown on touch devices and below 768 px, grouping, no completion motion under reduced motion, sticky headers, empty, loading and error states; a test under `tests/web/tasks/**`, mounting tasks and editing together, that fails before the fix for the extra request after deleting the open project, and one for focus on the Inbox heading | Stories 3 and 9 met, focus lands on the Inbox heading (with `#main` as the fallback), issue #36 is closed, touch targets are at least 40 px below 768 px, and the v0.1.0 tests pass unchanged except the one assertion that expected focus on `#main`; if the cause of #36 lies in `src/web/lib/`, stop and report | #43 |
| T6 | Chat panel redesign | 3 | priority:p1 | `src/web/features/chat/**`, `tests/web/chat/**` | T2, T3 | 4, 6 | Every panel state (no model, ready, streaming, error, approval); suggestions fill the box and never send; the live region stays polite | Story 4 met: suggestions fill the box, focus it and send nothing (the test that expected a send is rewritten), touch targets are at least 40 px below 768 px and the approval buttons keep the names "Delete" and "Keep" | #44 |
| T7 | Dialogs and sign-in screens redesign | 4 | priority:p1 | `src/web/features/editing/**`, `src/web/features/auth/**`, `tests/web/editing/**`, `tests/web/auth/**` | T2, T5 | 2, 6 | Focus trap, Escape, field errors, axe per dialog | Same behaviour and labels, axe clean in both themes, the first-load budget still passes, and a security-focused fresh review of the sign-in screens before merge | #45 |
| T8 | End-to-end journeys and test map | 5 | priority:p1 | `e2e/**`, `playwright.config.ts`, `docs/architecture/tests.md` | T4, T5, T6, T7 | 2, 5, 6, 8, 9 | Responsive journey adds 360 and 768 px, reduced motion computes to under 1 ms, axe on the screens in both themes, a script-like title renders as text, no 404 after deleting the open project | Stories 2, 5, 6, 8 and 9 are proven in Chromium and the measured times are in the test map | #46 |
| T9 | README, screenshots and design notes | 5 | priority:p2 | `README.md`, `docs/assets/screenshots/**`, `scripts/screenshots.ts`, `docs/design/system.md`, `docs/architecture/overview.md` (section "Web app" only) | T4, T5, T6, T7 | 1 | The link check in `tests/docs` | New screenshots in light and dark at three widths, each looked at; `system.md` lists tokens, motion and components; the README footer is kept | #47 |

```text
W1  T1  then T1b
W2  T2  T3
W3  T4  T5  T6
W4  T7
W5  T8  T9
```

No file is shared inside a wave. T3 edits each `features/*/index.ts` in wave 2, before the feature tasks of wave 3 own their folders. Decision 0008 needs a font: task T1b adds the package and merges before wave 2; task T2 loads it and checks that the app serves it itself.

## Rules for every task

| Rule | Why |
|---|---|
| `package.json`, the lock file, `.github/workflows/*`, `.pdz/config.json`, `vitest.config.ts` and `.env.example` are never touched by two tasks in the same wave | They break wave isolation |
| Only the lead edits `docs/decisions/log.md`; a worker writes `Decision:` lines in its report | Append-only and shared |
| Role and label selectors, `li[data-task]`, `data-highlighted`, `data-open`, `data-label`, the ids `main`, `sidebar` and `chat`, and `html.dark` stay as they are | The v0.1.0 journeys and unit tests use them and are the proof that behaviour did not change |
| A task in waves 2 to 4 never edits `e2e/**`; when its change turns a test it does not own red, it stops and reports | Every pull request runs the whole suite |

## Risks

| Risk | How we notice | Undo |
|---|---|---|
| The redesign breaks behaviour through changed selectors | The end-to-end suite on every pull request | Revert the task's pull request |
| The chosen direction fails contrast in one theme | Contrast tests per token pair | Adjust the tokens only |
| The lazy chat delays its first paint | Looked at in the live run | Prefetch when idle; going above 430,000 bytes needs a new spec version |
| Mockups promise what the code cannot do | Feasibility is part of the rubric; T2 builds from the mockup's variables | Reduce the effect (blur, gradient) |

## Release check

| Check | How |
|---|---|
| CI | `gate` green on main, unit tests on both systems, the end-to-end log shows Playwright ran |
| Fresh clone of the tag | README quick start with no `.env`, `npm run db:seed`, sign in as the demo account; every view works and the chat says no model |
| Browser journeys | `npm run test:e2e` against the build, retries off |
| Real model | `npx vitest run tests/live` with a key, else "not run: no key" |
| Isolation | Two fresh accounts, by REST and by chat: B never sees or changes A's rows |
| Look | axe on every screen in light and dark; README screenshots looked at; before and after compared at three widths |
| First load | The build's first-load script is within the budget; the number is in the release notes |
| Reduced motion | The reduced-motion journey passes |
| Privacy | `pdz private-check --all --history` here and on a fresh clone of the published repo |
| Records | `pdz track check --release v0.2.0`; `Decision:` comments in the log; release notes and changelog |
| Shipped app | The tagged build tested end to end, table posted on the release issue, test data deleted |
