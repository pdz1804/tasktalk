---
id: 0003
title: TaskTalk v0.3.0, productivity and account
status: accepted
version: 1.0
created: 2026-12-17
updated: 2026-12-17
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
| 2 | Recurring tasks | A task with a due date can repeat daily, weekdays, weekly on chosen days, monthly on day N (31 clamps to month end), or every N days (1 to 365). Completing it keeps the done task and creates the next with its next due date and the same title, notes, priority, labels and project, with fresh subtasks. Stop repeating clears the rule. Completing an already-done task creates nothing. Reopening a completed recurring task leaves the next occurrence in place. Date calculations cover month ends, leap years and the 1900–2100 bounds |
| 3 | Bulk changes | In select mode I can select by checkbox, shift-click range or Ctrl+A in the list, then complete, reopen, move, set priority, set or clear due date, or delete up to 100 tasks. Delete confirms the count. Each operation is one transaction. Any foreign or missing id returns 404 and changes nothing |
| 4 | Move tasks without opening them | Dragging a row to a sidebar project moves it. Dropping on Today sets its due date to today. Mouse, touch and keyboard work, and a Move to menu provides the same actions |
| 5 | Add a task quickly | A list-level quick-add bar creates a task with explicit date, priority and project controls. Entered text is only the title and is never parsed for intent |
| 6 | Navigate and act from a command palette | Ctrl/Cmd+K opens a palette that navigates to views, projects and labels, runs new task, theme, chat and settings actions, and searches tasks with the existing query. Shortcuts are n for new task, / for search, g then i/t/u for views, and ? for help. Shortcuts are inactive while typing. Keyboard access passes axe |
| 7 | Export and import my data | Settings exports JSON with every field and `formatVersion` 1, and CSV tasks. Importing valid v1 JSON creates new rows for my account in one transaction. The file Inbox maps to my Inbox, and same-name projects and labels (case-insensitive) merge with existing rows. Limits are counted after mapping. Invalid data refuses the whole import and reports the row number |
| 8 | Secure and manage my account | I can change my password using the current password, which signs out other sessions. I can list sessions with creation, last renewal and current-session status, and revoke any session. I can delete my account by typing my email, removing every row. An operator can run `npm run user:reset-password -- --email <e>` locally to reset a password and receive the new one |
| 9 | See today's progress | The Today header shows tasks completed today against the total completed-or-due-today count and a progress ring. `/tasks/counts` returns `doneToday` |
| 10 | Recover from a request that does not answer | After 15 seconds, a request shows an error and Try again while preserving what I typed |

## Not in scope

Chat tools for subtasks, recurrence or bulk changes, which are planned for v0.4.0. Manual sort order, calendar view, time-of-day reminders, natural-language quick add and sharing.

## Constraints

- User data stays isolated by account. Every new data route or service scopes reads and writes by `userId`.
- Every multi-row mutation and import is atomic. Imports are limited to 1 MB and 10,000 tasks.
- Subtasks and recurrence are owned by their task and cascade on task deletion.
- Quick add treats entered text only as a title. No regex or keyword intent detection is used.
- Account routes retain the origin guard and rate limits. Password change requires the current password and revokes other sessions.
- The reset-password command is local operator tooling and prints the generated password only to its terminal.
- Existing v0.1.0 and v0.2.0 stories remain passing.

## Assumptions and decisions

| Choice | Decision |
|---|---|
| Import mapping | Merge Inbox to Inbox and case-insensitive same-name projects and labels. Count limits after mapping |
| Import transaction | Validate and map the complete file before inserting. Any invalid row refuses the entire import and reports its row |
| Recurrence completion | Keep the completed occurrence and create one next occurrence. Completion remains idempotent. Reopening never removes the spawned occurrence |
| Monthly recurrence | Clamp the requested day to the last day of the target month |
| Recurrence date arithmetic | Implement shared date helpers and test calendar boundaries from 1900 through 2100 |
| Bulk atomicity | Reject the entire operation if any requested task is missing or belongs to another user |
| Quick-add intent | Use text only as the title, with task attributes supplied by explicit controls |

## Changes

| Version | Date | Change |
|---|---|---|
| 1.0 | 2026-12-17 | Initial v0.3.0 specification based on the Flow phase |
