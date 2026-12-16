---
id: 0007
title: App jobs in ci.yml, with the end-to-end job switching itself on
status: accepted
date: 2026-12-16
---

# App jobs in ci.yml, with the end-to-end job switching itself on

## Context

The repo's ruleset requires one check, `gate`, which passes when every job it needs passed or was skipped. The app's jobs (lint, typecheck, unit tests, end-to-end) must be added to `ci.yml` and to `gate`'s `needs`. Several tasks are built in parallel, and the end-to-end suite arrives late. No two tasks may edit the same file in one wave.

## Options

| Option | Good | Bad |
|---|---|---|
| A separate `e2e.yml` workflow | The late task owns its own file | `gate` cannot wait for a job of another workflow; the ruleset would have to require a second check |
| The scaffold adds an end-to-end job that runs a stub command | One file, early | A fake test that proves nothing |
| The scaffold adds the end-to-end job, and each step after checkout is guarded by `if: hashFiles('playwright.config.ts') != ''` (chosen) | One file, one owner, `gate` already waits; no stub | The job is a green no-op until Playwright lands; the guard must be removed or kept on purpose |

## Decision

The scaffold task owns `.github/workflows/ci.yml` and `.github/dependabot.yml`. It adds the jobs `lint`, `typecheck`, `unit` (ubuntu-latest and windows-latest on Node 24), `build` and `e2e`, and adds all of them to `gate`'s `needs`. The guard cannot sit on the job's own `if:` (that context has no `hashFiles`), so it sits on every step after checkout. The scaffold writes the `e2e` job up to its guarded no-op steps (checkout, Node setup, `npm ci`). The end-to-end task owns the steps of that one job after those (`npx playwright install --with-deps chromium`, `npm run build`, `npm run test:e2e`, upload of the Playwright report) and adds `playwright.config.ts`, which turns the guard on. The two tasks are in different waves, so they never edit `ci.yml` together; nothing else in `ci.yml` changes after the scaffold. `pdz merge-gate` checks the jobs named in `requiredChecks` in `.pdz/config.json` (it ignores `gate` itself and refuses an empty list), so it lists `secrets`, `private-check`, `workflows`, `commits`, `dependencies` and `gate`. Whoever adds a job also adds it there, and to `skippable` with a reason if it can legitimately be skipped: the scaffold for `lint`, `typecheck`, `unit` and `build`, the end-to-end task for `e2e` (its steps are guarded, the job itself is never skipped, so `skippable` stays empty). Third-party actions stay pinned to commit hashes as the existing jobs do. The npm ecosystem is added to dependabot in the same pull request that adds `package.json`.

## Consequences

Until the end-to-end task lands, the `e2e` job reports success without running, and its real steps are first run in that task's own pull request. That is visible in the log and in the plan; the release check requires a real run. If Playwright is later removed, the job returns to a no-op without anyone noticing, so the test map names the job and the release check reads its log.
