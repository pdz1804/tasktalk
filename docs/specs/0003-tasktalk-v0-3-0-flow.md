---
id: 0003
title: TaskTalk v0.3.0, productivity and account
status: done
version: 1.2
created: 2026-12-17
updated: 2026-12-20
target_release: v0.3.0
---

# TaskTalk v0.3.0 "Flow": productivity and account

## Problem

The v0.2.0 interface makes everyday task work clearer, but tasks remain flat and repetitive work, bulk changes, quick entry, keyboard navigation, portable data and account controls are missing.

## Who it is for

| Who | What they need |
|---|---|
| A person who keeps a personal to-do list | Manage related work, repeat tasks, and make changes to several tasks efficiently |
| A person who moves between mouse, touch and keyboard | Equivalent ways to navigate and move tasks |
| A person who needs control of their account and data | Export, import, change a password, manage sessions and delete an account |

## User stories

| # | As a user I want | Done when |
|---|---|---|
| 1 | Subtasks | A task holds up to 20 checklist items of 1 to 200 characters. I can add, rename, tick and delete them. The row shows a completed/total count. Deleting the task deletes its items, and a foreign task id returns 404 |
| 2 | Recurring tasks | A task with a due date can repeat daily, weekdays, weekly on chosen days, monthly on day N (31 clamps to month end), or every N days (1 to 365). Completion advances once from its due date, even when the new occurrence is overdue. It preserves the done task and creates an open task with the same content and fresh unchecked subtasks. Stopping recurrence or clearing the due date clears the rule. Reopening preserves the successor and completing the original again creates nothing. Beyond 2100-12-31 the task completes without a successor. If a successor would exceed the task cap, the task stays open and the user sees the limit error. Single-task, bulk and existing chat completion use the same rule |
| 3 | Bulk changes | In select mode I can select by checkbox, shift-click range or Ctrl+A in the list, then complete, reopen, move, set priority, set or clear due date, or delete up to 100 tasks. Delete confirms the count. Each operation is one transaction. Any foreign or missing id returns 404 and changes nothing |
| 4 | Move tasks without opening them | Dragging a row to a sidebar project moves it. Dropping on Today sets its due date to today. Mouse, touch and keyboard work. When the sidebar is under a slide-over, an active drag shows the same drop targets in the list. A Move to menu provides the same actions |
| 5 | Add a task quickly | A list-level quick-add bar creates a task with explicit date, priority and project controls. Entered text is only the title and is never parsed for intent |
| 6 | Navigate and act from a command palette | Ctrl/Cmd+K opens a signed-in palette that navigates to views, projects and labels, runs new task, theme, open chat and `/settings` actions, and searches open and done tasks across views with the existing `q` query. Shortcuts are n for new task, / to focus list search or open task search in the palette from another page, g then i/t/u for Inbox/Today/Upcoming, and ? for help. Letter and punctuation shortcuts are inactive while typing or when a dialog is open. Keyboard access passes axe |
| 7 | Export and import my data | Settings exports portable task, project, label and checklist data as v1 JSON, and a task CSV for spreadsheets. JSON import preserves task state and timestamps, remaps the Inbox and case-insensitive project and label names, and creates tasks with fresh ids in one transaction. Duplicate source names and invalid status/timestamp pairs are refused. The three account caps apply after mapping, and a row error names its collection and row. Exports exclude credentials and account records |
| 8 | Secure and manage my account | I change my password with the current one and keep my current session while other sessions end. I see only live sessions with creation, last renewal and current-session status, and I can revoke any of them. Deletion requires my email and current password, checked server-side, and removes all account rows. Revoking the current session or deleting the account clears the cookie and returns me to sign-in. A wrong current password keeps me signed in. An operator can reset a password locally with `npm run user:reset-password -- --email <e>`, which prints the new password and ends all sessions |
| 9 | See today's progress | The Today header shows `doneToday` of `doneToday + today` with a progress ring, independent of the active list filters. `doneToday` counts currently done tasks completed on the browser's local calendar day, including tasks without a due date. `today` remains the count of open tasks due today or earlier. With zero in both counts the ring is empty and the header says “No tasks due or done today” |
| 10 | Recover from a request that does not answer | Ordinary API requests time out after 15 seconds with an error and Try again while preserving what I typed. Reads can be retried. For an ambiguous write, Try again first checks the relevant server state, and the user chooses whether to resubmit. Chat streaming keeps its existing 60-second server deadline |

## Not in scope

New chat tools for subtasks, recurrence or bulk changes, which are planned for v0.4.0. Manual sort order, calendar view, time-of-day reminders, natural-language quick add and sharing.

## Constraints

- User data stays isolated by account. Every new data route or service scopes reads and writes by `userId`.
- Every multi-row mutation and import is atomic. Import bodies are limited to 1 MiB. The resulting account can have at most 50 non-Inbox projects, 100 labels and 10,000 tasks.
- Subtasks and recurrence are owned by their task and cascade on task deletion.
- Quick add treats entered text only as a title. No regex or keyword intent detection is used.
- Account routes retain the origin guard and rate limits. Password change requires the current password and revokes other sessions.
- The reset-password command is local operator tooling and prints the generated password only to its terminal.
- Existing v0.1.0 and v0.2.0 stories remain passing.

## Contracts

[Decision 0009](../decisions/0009-flow-data-and-account-contracts.md) defines the schema, transaction boundaries, API shapes and v1 transfer format. The decision log records the UI, timeout and Today choices.

For `GET /api/tasks/counts`, send the existing `today=YYYY-MM-DD` with a browser IANA `timeZone` such as `America/New_York`. When omitted the server uses UTC for existing API callers. A supplied invalid zone returns 400. Interpret completion instants in the requested zone and compare against the supplied date, so daylight-saving transitions and opposite sides of midnight produce the correct count. The browser refreshes the counts when the local date or zone changes. An open task with no due date contributes to neither count.

## Changes

| Version | Date | Change |
|---|---|---|
| 1.0 | 2026-12-17 | Initial v0.3.0 specification based on the Flow phase |
| 1.1 | 2026-12-17 | Define recurrence and bulk behavior, transfer and account contracts, shortcut routing, local-day progress and request recovery |
| 1.2 | 2026-12-20 | Status from accepted to done after the release check; no change to the content |
