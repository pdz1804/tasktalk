---
id: 0009
title: Flow data and account contracts
status: accepted
date: 2026-12-17
---

# Flow data and account contracts

## Context

[Spec 0003](../specs/0003-tasktalk-v0-3-0-flow.md) adds checklist items, recurrence, bulk edits and data transfer. REST and chat already share the task services. The database stores calendar due dates as text, completion times as UTC instants, and session token hashes as internal identifiers.

## Options

| Option | Good | Bad |
|---|---|---|
| Update one occurrence in place | Fewer task rows | Loses the completed task and its checklist |
| Create the next occurrence in the same transaction | Preserves history and applies across REST, bulk and chat | Needs one durable flag per occurrence and counts against the task cap |
| Send one request per selected task | Can reuse single-task HTTP routes | A partial failure leaves the selection partly changed |
| Send one explicit bulk operation | Ownership and limits can be checked atomically | Needs a dedicated contract |
| Export a versioned JSON document and a task CSV | JSON restores relationships and CSV is easy to inspect | Import must validate and remap references |

## Decision

### Storage and task API

- Add `subtasks(id, task_id, title, done, position)`. Use generated UUIDs, a foreign key to `tasks.id` with delete cascade, a unique `(task_id, position)` key, positive positions, and a boolean `done` defaulting to false. Append at the next position and read in position order. Services enforce the 20-item cap and trimmed titles of 1–200 characters inside the task transaction. Scope reads and writes through the owning task.
- Add nullable JSON text `tasks.recurrence` and a boolean `tasks.recurrence_advanced` defaulting to false. Existing tasks migrate with a null rule and false flag. Keep the flag internal to the task service and portable in JSON export. On task REST responses add `recurrence` (null or a rule), `subtaskCount` and `doneSubtaskCount`. Subtask routes under `/api/tasks/:taskId/subtasks` list or create items. Patch and delete use `/:subtaskId` underneath that path. POST takes `{title}`, PATCH takes one or both of `{title, done}`, and GET, POST and PATCH return ordered items or the changed item as applicable. Each item is `{id, title, done, position}`. DELETE returns 204.
- Task create and patch accept `recurrence` as a rule or null. An omitted rule on patch preserves the old rule. Explicit null stops repeating. Clearing the due date also clears the rule, including through bulk or chat. A request that sets a rule while the resulting due date is null is invalid.

### Recurrence and completion

The strict rule shapes are `{kind:"daily"}`, `{kind:"weekdays"}`, `{kind:"weekly", weekdays:[1,3]}`, `{kind:"monthly", day:31}`, and `{kind:"interval", days:7}`. Weekly accepts a nonempty set of distinct ISO weekdays, Monday 1 through Sunday 7. Monthly accepts 1–31 and interval accepts 1–365. Store weekly days in ascending order.

- Anchor on the occurrence's stored due date. Choose the first matching date strictly after it, even if the occurrence is overdue and the successor will also be overdue. Daily adds one day, weekdays finds the next Monday–Friday, weekly finds the next configured weekday, monthly moves to the next calendar month and clamps the configured day to its last day, and interval adds the configured days. Arithmetic uses UTC calendar days to avoid daylight-saving shifts.
- On the first eligible open-to-done transition, mark the old task done and set its advanced flag. Insert one open successor with the rule, next due date, same title, notes, priority, project, labels and checklist titles in order. The successor has fresh ids and timestamps, unchecked items, null `completedAt` and a false advanced flag. Complete without a successor if the next date would pass 2100-12-31. Retain the old rule and mark it advanced in that case too.
- An already-done task is returned unchanged. Reopening clears `completedAt` and preserves the advanced flag and any successor. A later completion of the same advanced row creates nothing, even if the rule was edited or the successor was deleted.
- The 10,000-task cap includes completed tasks. If adding a successor would exceed it, return 409 `LIMIT_REACHED` and roll back the completion and all other writes in that request. Use one internal transaction-aware completion operation for REST, bulk and the existing chat tool. Keep `completeTask(db, userId, taskId): Task` returning the completed original, so chat keeps its current receipt and tool output. Bulk uses one enclosing transaction and processes the specified ids only.

### Bulk API

`POST /api/tasks/bulk` takes JSON with `taskIds` (1–100 distinct nonempty ids) and `action`. Accept only the fields for that action.

| `action` | Additional field |
|---|---|
| `complete`, `reopen`, `delete` | None |
| `move` | `projectId` (nonempty id) |
| `setPriority` | `priority` (existing priority enum) |
| `setDueDate` | `dueDate` (valid calendar day or null) |

Return 204 on success, including no-op completions and reopens. Invalid shape is 400 `VALIDATION_ERROR`. Verify all task ids and the target project under the authenticated account before writes. A missing or foreign id is 404 `NOT_FOUND`. Check successor capacity against the account total inside the write transaction. Any failure rolls back every change.

### Data transfer v1

`GET /api/export?format=json` (the default) and `?format=csv` return authenticated downloads with fixed filenames, matching content types and `Cache-Control: no-store`. `POST /api/import` accepts the raw v1 JSON object with the existing JSON and origin guards. The import route has its own 1,048,576-byte request-body limit before parsing, including when the length is absent. Return 413 `PAYLOAD_TOO_LARGE` above it. The normal REST limit stays 100 KiB. Settings warns when an exact JSON export exceeds the single-file import cap. Export still downloads all portable data.

| JSON record | Required fields |
|---|---|
| Document | `formatVersion: 1`, `projects`, `labels`, `tasks` |
| Project | `ref`, `name`, `isInbox`, `createdAt` |
| Label | `ref`, `name`, `createdAt` |
| Task | `projectRef`, `labelRefs`, `title`, `notes`, `dueDate`, `priority`, `status`, `completedAt`, `createdAt`, `updatedAt`, `recurrence`, `recurrenceAdvanced`, `subtasks` |
| Subtask | `title`, `done` in array order |

- References are positive integers local to the file and unique within their project or label collection. Every task reference resolves in the document and label refs on a task are distinct (at most five). Project and label names use the existing trimmed name schemas and case-insensitive comparison. Reject duplicate names within each source collection and require exactly one Inbox record, named Inbox. Include no account record, email, user id, database ids, credentials, tokens, session metadata or derived counts.
- Validate the strict v1 shape and all references, field limits and status pairs. Use canonical UTC ISO timestamps with milliseconds. Open tasks require null `completedAt`, done tasks require a timestamp. A rule requires a due date. Keep status, timestamps, checklist state and advanced flags on import without calling complete or spawning successors.
- Map file Inbox to the user's Inbox and case-insensitive project and label matches to existing owned rows. Keep matched rows as they are. Insert unmatched projects and labels, all tasks and checklist items with fresh ids. Validate the resulting totals in the same write transaction before inserting: 50 non-Inbox projects, 100 labels, 10,000 tasks. Return 204 on success. Reject the entire document for any failure. For a row error use `VALIDATION_ERROR` or `LIMIT_REACHED` and put the reason in the existing `error.fields` under the collection and 1-based source row (for example `tasks.3`). Document-level errors identify the file rather than inventing a row. Re-import creates additional tasks subject to the caps.
- CSV is UTF-8 with a header and CRLF rows, one per task. Columns in order are `project,title,notes,dueDate,priority,status,completedAt,createdAt,updatedAt,labels`. Labels are a JSON array of names in a cell. Null is an empty cell. Quote cells containing a comma, double quote or line break, doubling embedded quotes. Prefix an apostrophe before exporting a text cell that starts with a tab, carriage return or line feed, or whose first non-space character is a spreadsheet formula trigger (`=`, `+`, `-`, `@`, including full-width variants). Apply protection before quoting. JSON preserves original text and is the import format.

### Account and session API

- `POST /api/auth/password` accepts `{currentPassword, newPassword}`. Verify the current password, then replace the hash and revoke other sessions in one transaction, retaining the live current session. `POST /api/auth/account/delete` accepts `{email, currentPassword}`. Compare the normalized submitted email with the authenticated user's stored email on the server. Require the current password and delete the user and all dependent rows in one transaction. Both return 204 on success. Return generic 401 `INVALID_CREDENTIALS` for a wrong current password so the existing browser handler leaves the session active. An email mismatch returns 400 `VALIDATION_ERROR`.
- Check the verified hash and current session are still valid inside the write transaction before changing or deleting the account. Sign-in also rechecks the hash before creating a session so a password verified concurrently with a change cannot open a session afterwards. The local operator reset replaces the hash and revokes all sessions in one transaction.
- `GET /api/auth/sessions` lists only the caller's unexpired sessions with `{id, createdAt, renewedAt, current}`, current first and then last renewed descending. Use an opaque public identifier derived by hashing the stored token hash with a session-list domain prefix. Resolve it only among the caller's live rows. Never expose the token or stored token hash. `DELETE /api/auth/sessions/:id` revokes a live owned session and returns 204. Missing, expired, already revoked or foreign ids all return 404.
- Revoking the current session or deleting the account clears the signed session cookie on the response, including when middleware renewed it on that request. The browser clears its query cache and goes to sign-in. Revoking another session leaves the current one active. A revoked session's next protected request returns 401 `UNAUTHENTICATED`.
- Keep the signed cookie, existing origin and JSON guards, and 16 KiB auth body cap. Share one rate limit across `POST /api/auth/password`, `POST /api/auth/account/delete` and `DELETE /api/auth/sessions/:id`. Count attempts by authenticated user id before verification, up to 10 in 15 minutes. Return 429 `RATE_LIMITED` and `Retry-After`. Leave sign-in and sign-up limiters separate.

## Consequences

Task completion can fail at the task cap. A user can free space or stop repeating before completing the task. Completed occurrences and their successors can be edited or deleted independently. CSV is for inspection and JSON carries the complete portable task data. A future format change needs a new format version.
