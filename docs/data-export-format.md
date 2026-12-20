---
title: Data export and import format
updated: 2026-12-20
---

# Data export and import format

Settings can export an account's tasks, projects, labels and checklists as one JSON file, export a task list as CSV for spreadsheets, and import a JSON file back. This page describes format version 1 of the JSON document, the CSV columns, and how an import merges into an existing account. The contract is [decision 0009](decisions/0009-flow-data-and-account-contracts.md). The code is `src/shared/transfer.ts` (shapes and rules), `src/server/services/transfer.ts` (export, CSV and import), `src/server/routes/flow.ts` (HTTP routes) and `src/web/features/settings/data-section.tsx` (the Settings screen).

## Endpoints

| Request | Answer |
|---|---|
| `GET /api/export` or `GET /api/export?format=json` | 200 `application/json; charset=utf-8`, `Content-Disposition: attachment; filename="tasktalk-export.json"`, `Cache-Control: no-store`. The body is the v1 document described below. |
| `GET /api/export?format=csv` | 200 `text/csv; charset=utf-8`, `Content-Disposition: attachment; filename="tasktalk-tasks.csv"`, `Cache-Control: no-store`. |
| `POST /api/import` | Takes the raw v1 JSON object as the request body. 204 with no body on success. |

Every export and import needs a signed-in session. Leaving out `format` means `json`; an unknown `format` query value is 400 `VALIDATION_ERROR`. Exports always contain all of the caller's portable data; they are never truncated. The exported document has no account record, email address, user id, database id, credential, token, session metadata or derived count (no `openCount`, `subtaskCount` or done count).

The regular REST body limit is 100 KiB. `POST /api/import` has its own limit of 1,048,576 bytes (1 MiB, `limits.importBytes`), counted while the body streams and independent of any `Content-Length` header. A longer body gets 413 `PAYLOAD_TOO_LARGE` with "That import file is too large." and the stream is cancelled. A missing or unparsable body gets 400 `VALIDATION_ERROR` with "Send the details as JSON."

## JSON document

The document is a strict object: unknown keys anywhere are refused. Top level:

| Field | Type | Rule |
|---|---|---|
| `formatVersion` | number | Must be `1`. A future format gets a new version. |
| `projects` | array | Project records, described below. |
| `labels` | array | Label records. |
| `tasks` | array | Task records. |

A timestamp is a UTC ISO 8601 instant with milliseconds, for example `2026-12-17T09:30:00.000Z`. A date is a real calendar day `YYYY-MM-DD` in the years 1900 to 2100. Names and titles are trimmed; leading and trailing whitespace is removed before the length check, so an import stores the trimmed text.

### Project record

| Field | Type | Rule |
|---|---|---|
| `ref` | positive integer | Local to this collection; unique in `projects`. |
| `name` | string | 1 to 60 characters after trimming; unique in `projects` ignoring letter case. |
| `isInbox` | boolean | Exactly one project must have `true`, and its `name` must be `Inbox`. |
| `createdAt` | timestamp | When the project was created. |

### Label record

| Field | Type | Rule |
|---|---|---|
| `ref` | positive integer | Local to this collection; unique in `labels`. |
| `name` | string | 1 to 30 characters after trimming; unique in `labels` ignoring letter case. |
| `createdAt` | timestamp | When the label was created. |

### Task record

| Field | Type | Rule |
|---|---|---|
| `projectRef` | positive integer | Must be the `ref` of a project in this document. |
| `labelRefs` | array of positive integers | Up to 5 distinct refs, each present in `labels`. |
| `title` | string | 1 to 200 characters after trimming. |
| `notes` | string or `null` | Up to 2,000 characters; `null` when there are no notes. |
| `dueDate` | date or `null` | `null` when the task has no due date. |
| `priority` | `low`, `medium`, `high` or `urgent` | |
| `status` | `open` or `done` | |
| `completedAt` | timestamp or `null` | Non-null exactly when `status` is `done`; `null` for an open task. |
| `createdAt` | timestamp | When the task was created. |
| `updatedAt` | timestamp | When the task was last changed. |
| `recurrence` | repeat rule or `null` | `null` when the task does not repeat. A rule requires a non-null `dueDate`. |
| `recurrenceAdvanced` | boolean | Whether this occurrence already created its next occurrence. Kept on import so a re-imported task cannot produce a second successor. |
| `subtasks` | array | Up to 20 checklist items in display order, each `{ "title": string 1 to 200 characters, "done": boolean }`. Also a strict object. |

A repeat rule is one of these five strict shapes:

| `kind` | Other fields | Meaning |
|---|---|---|
| `daily` | none | Every day. |
| `weekdays` | none | Monday to Friday. |
| `weekly` | `weekdays`: 1 to 7 distinct integers from 1 (Monday) to 7 (Sunday) | Those weekdays; the stored array is sorted ascending. |
| `monthly` | `day`: integer 1 to 31 | That day of each month; a day past the end of a month uses the month's last day. |
| `interval` | `days`: integer 1 to 365 | Every that many days. |

The rule shapes are also what task responses return in `recurrence`. On completion, the next due date is the first matching date strictly after the stored due date.

### Cross-record rules

- Refs are unique within `projects` and within `labels`; two collections may each use ref 1.
- Project names and label names are compared ignoring letter case within their own collection.
- `projects` must contain exactly one Inbox, and that record must be named `Inbox`.
- Every task's `projectRef` and every entry of its `labelRefs` must point at a record in the document.
- A done task has a `completedAt`; an open task has `null`.
- A repeat rule requires a due date.

## Export

The export runs in one database transaction. Projects, labels and tasks are ordered by their stored id, and `ref` is assigned 1, 2, 3 and so on in that order. A task's `labelRefs` list the refs of its labels; `subtasks` keeps checklist order. The document is validated against the same v1 schema before it is sent, so an export always imports again.

The Settings screen warns when an exported JSON file is larger than the 1 MiB import limit. The download still happens with all data; a file over the limit cannot be imported in one piece.

## CSV

The CSV is UTF-8 with a header row and one row per task, including done tasks. Rows end with CRLF (`\r\n`), including the last one. Columns in order:

`project,title,notes,dueDate,priority,status,completedAt,createdAt,updatedAt,labels`

- `project` is the project's name, with the Inbox written as `Inbox`.
- `labels` is a JSON array of label names in a cell, for example `["errand","quick"]`. It is `[]` when the task has no labels.
- A `null` value (`notes`, `dueDate`, `completedAt`) is an empty cell.
- A cell containing a comma, double quote, carriage return or line feed is wrapped in double quotes, and embedded double quotes are doubled.
- A text cell that starts with a tab, carriage return or line feed, or whose first non-space character is one of `=`, `+`, `-`, `@` or their full-width forms (`＝`, `＋`, `－`, `＠`), gets an apostrophe (`'`) prepended so a spreadsheet does not run it as a formula. Protection is applied before quoting.

CSV is for reading in a spreadsheet. It has no projects or labels definitions, no checklist items, no repeat rule and no `recurrenceAdvanced` flag, and it cannot be imported. JSON is the import format and keeps the original text unchanged.

## Import

`POST /api/import` validates the whole document against the v1 schema before touching the database, then merges it in one write transaction. Any failure rejects the whole document and leaves the account unchanged.

### Validation errors

An invalid document gets 400 `VALIDATION_ERROR` with the message "The import file is not valid." and `error.fields` mapping each failing place to one message. The first message per key is kept.

| Where the problem is | Key in `error.fields` | Example the Settings screen shows |
|---|---|---|
| A project, label or task record, or one of its fields | `projects.<row>`, `labels.<row>`, `tasks.<row>` or `... .<field>`, with a 1-based row number | `tasks row 3 (title): Enter a title.` |
| Duplicate refs or duplicate names in `projects` or `labels`, or an Inbox with another name | on the row: `projects.<row>.ref` or `.name`, `labels.<row>.ref` or `.name` | `projects row 2 (name): Duplicate name.` or `projects row 1 (name): The Inbox project must be named Inbox.` |
| Anything about the document as a whole: a non-1 `formatVersion`, a missing or wrongly typed collection, an unknown top-level key, not exactly one Inbox | `file` | `File: The file must contain exactly one Inbox.` |

The UI turns `projects.1.name` into `projects row 1 (name): ...`, `tasks.3` into `tasks row 3: ...` and `file` into `File: ...`.

### Merge rules

After validation the account's existing projects and labels are loaded once:

- **Projects.** The source record with `isInbox: true` maps to the account's existing Inbox. Every other source project is matched by name ignoring letter case to an owned project. A matched existing project is kept unchanged. An unmatched project is inserted as a normal project with the source `createdAt` and `isInbox: false`. Each task is placed in the project its `projectRef` maps to; the Inbox always maps, so a task can only land in a project that exists after the merge.
- **Labels.** Each source label is matched by name ignoring letter case to an owned label; an unmatched label is inserted with the source `createdAt`. A task's labels are attached by the mapped label ids.
- **Tasks.** Every task in the file is inserted as a new row with a fresh id, keeping its `title`, `notes`, `dueDate`, `priority`, `status`, `completedAt`, `createdAt`, `updatedAt`, `recurrence` and `recurrenceAdvanced` as given. Import does not run completion logic: it never creates a successor task and never changes a status, even for a done repeating task.
- **Checklists.** Every subtask is inserted with a fresh id, its `title` and `done` state, at its position in the array (1, 2, 3 and so on). The items belong to the new task only.
- **Re-importing the same file adds the tasks again.** Project and label rows are reused by name, but tasks and checklist items are always added, so importing the same document twice duplicates its tasks.

### Account limits after the merge

Before inserting anything, the transaction counts what the account would hold after the merge and refuses the whole import with 409 `LIMIT_REACHED` if a cap would be exceeded:

| Cap | Message | `error.fields` |
|---|---|---|
| 50 projects besides the Inbox | "The import would exceed the project limit." | `{ "projects": "Project limit exceeded." }` |
| 100 labels | "The import would exceed the label limit." | `{ "labels": "Label limit exceeded." }` |
| 10,000 tasks, done ones included | "The import would exceed the task limit." | `{ "tasks": "Task limit exceeded." }` |

Only unmatched projects and labels count towards the project and label caps; matched rows are not added twice. Every task in the file counts towards the task cap.

### What the Settings screen does

The Settings screen checks the file size before uploading; a file over 1 MiB is refused in the browser with a message that names its size and the limit. On success it shows "Import complete." and refreshes the lists. An upload that times out (15 seconds) is reported as unknown: the screen offers to check the account's current task, project and label counts before the person chooses to upload again.

## Example

A small v1 document with one project besides the Inbox, one label, and two tasks:

```json
{
  "formatVersion": 1,
  "projects": [
    { "ref": 1, "name": "Inbox", "isInbox": true, "createdAt": "2026-12-17T09:00:00.000Z" },
    { "ref": 2, "name": "Home", "isInbox": false, "createdAt": "2026-12-17T09:01:00.000Z" }
  ],
  "labels": [
    { "ref": 1, "name": "errand", "createdAt": "2026-12-17T09:02:00.000Z" }
  ],
  "tasks": [
    {
      "projectRef": 1,
      "labelRefs": [1],
      "title": "Buy oat milk",
      "notes": null,
      "dueDate": "2026-12-18",
      "priority": "medium",
      "status": "open",
      "completedAt": null,
      "createdAt": "2026-12-17T09:03:00.000Z",
      "updatedAt": "2026-12-17T09:03:00.000Z",
      "recurrence": { "kind": "weekly", "weekdays": [1, 4] },
      "recurrenceAdvanced": false,
      "subtasks": [{ "title": "Check the fridge", "done": false }]
    },
    {
      "projectRef": 2,
      "labelRefs": [],
      "title": "Water the herbs",
      "notes": "Balcony pots first.",
      "dueDate": "2026-12-17",
      "priority": "low",
      "status": "done",
      "completedAt": "2026-12-17T18:00:00.000Z",
      "createdAt": "2026-12-17T09:04:00.000Z",
      "updatedAt": "2026-12-17T18:00:00.000Z",
      "recurrence": null,
      "recurrenceAdvanced": false,
      "subtasks": []
    }
  ]
}
```

And the CSV export of the same account, with visible line breaks inside cells left out:

```csv
project,title,notes,dueDate,priority,status,completedAt,createdAt,updatedAt,labels
Inbox,Buy oat milk,,2026-12-18,medium,open,,2026-12-17T09:03:00.000Z,2026-12-17T09:03:00.000Z,"[""errand""]"
Home,Water the herbs,Balcony pots first.,2026-12-17,low,done,2026-12-17T18:00:00.000Z,2026-12-17T09:04:00.000Z,2026-12-17T18:00:00.000Z,[]
```
