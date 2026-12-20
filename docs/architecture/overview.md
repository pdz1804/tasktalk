---
title: How TaskTalk fits together
updated: 2026-12-20
---

# How TaskTalk fits together

TaskTalk is a to-do list for one person at a time (projects, tasks, labels, due dates, checklists and repeat rules) that can be driven by clicking, dragging or chatting with an assistant that calls typed tools. It is one Node process with a SQLite file and a React app; it is built for a person on one computer and for readers of a public repo. Specs: [0001](../specs/0001-tasktalk-v0-1-0.md), the [interface redesign of 0002](../specs/0002-interface-redesign-v0-2-0.md) and the [flow work of 0003](../specs/0003-tasktalk-v0-3-0-flow.md). Decisions: [0001](../decisions/0001-the-stack.md) to [0009](../decisions/0009-flow-data-and-account-contracts.md).

Status: this page describes the code of v0.3.0. Where the [decision log](../decisions/log.md) changed a choice of an accepted record, this page follows the log. The export and import format has its own page: [Data export and import format](../data-export-format.md). The browser suite (e2e, Playwright) is described in the [test map](tests.md).

## What forces the design

| Need | Number | Source (or "assumed") |
|---|---|---|
| Runs with no external service and no model key | 0 services; `npm run dev` after `npm install` | spec 0001 stories 13 and 20 |
| One person's data is never visible to another | 0 cross-user rows in any REST or chat result | spec 0001 story 15; spec 0003 constraints |
| A delete by chat never runs without a click | 0 deletes without an approval response | spec 0001 story 11 |
| Account changes are behind the current password | password change and deletion need it; a wrong password leaves the session alive | spec 0003 story 8; decision 0009 |
| Data moves in and out whole | JSON v1 round trip; import capped at 1 MiB (1,048,576 bytes); tasks, checklists and timestamps kept | spec 0003 story 7; decision 0009 |
| Multi-row changes are atomic | one transaction per bulk action (up to 100 tasks), per import and per recurring completion | spec 0003 stories 2, 3, 7; decision 0009 |
| An ordinary request never hangs | 15 s browser deadline, then an error with Try again; chat keeps its 60 s server deadline | spec 0003 story 10; decision log |
| Task list response time on a typical account | under 100 ms for 1,000 tasks, on a laptop | assumed |
| Largest account supported | 10,000 tasks (done ones included), 100 labels, 50 projects besides Inbox, 20 checklist items per task | spec 0001 assumptions; spec 0003 constraints |
| First streamed chat token after the model starts | no added wait: tokens are forwarded as they come | assumed |
| Data loss allowed | none for a committed write; the file is the only copy | assumed |
| Downtime allowed | restart of one process, seconds | assumed |
| Concurrent users | a handful, one process, SQLite in WAL mode | assumed |
| Chat cost bound | at most 5 model steps per message, 30 chat requests per minute per account | spec 0001 assumptions |
| Cost ceiling | 0 currency units without a key; the key owner pays for model calls | owner |

Constraints that cannot change: TypeScript on Node (`^22.22.2` or `>=24.15.0`; `.nvmrc` pins 24), one npm package, SQLite, the Vercel AI SDK, intent decided by tool calls only, made-up data only, public repo.

## Parts

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="../assets/architecture-dark.svg">
  <img alt="The React app talks to one Node process (auth, REST routes, chat route, shared services, Drizzle), which keeps a SQLite file and calls an optional model provider" src="../assets/architecture-light.svg" width="880">
</picture>

| Part | Folder | Job | Owns | Depends on |
|---|---|---|---|---|
| Shared schemas | `src/shared/` | zod 4 schemas and types for requests, responses, tool inputs and the export document; limits, error codes, date and recurrence helpers | The contract between browser and server | zod only |
| Database | `src/server/db/` | Drizzle table definitions, connection, migration runner | The schema and the `drizzle/` migrations | better-sqlite3, shared |
| Services | `src/server/services/` | Every read and write of projects, labels, tasks, checklist items, repeat rules and data transfer, always with `userId`; bulk actions and recurring completion | Business rules, ownership checks and transaction boundaries | database, shared |
| Auth | `src/server/auth/` | Hashing, sessions, cookie, origin check, sign-up, sign-in, sign-out, `/api/me`, password change, account deletion, session list and revoke, `requireUser` | Users and sessions tables' rules | database, services, shared |
| REST routes | `src/server/routes/` | HTTP shape of projects, labels, tasks and the flow routes (export, import, bulk, checklists); body limits, JSON-only bodies, streamed import reader; serving the built web app (`src/server/routes/site.ts`) | The API route table below | services, shared |
| AI | `src/server/ai/` | Model factory, system prompt, tools, `/api/chat`, `/api/chat/status`, scripted mock model | Chat behaviour and the tool list | services, AI SDK, shared |
| App wiring | `src/server/app.ts`, `src/server/index.ts` | `createApp` mounts all routes in one order and runs migrations; `index.ts` reads `.env` and listens | The `AppType` the browser client imports | every server part |
| Operator script | `scripts/reset-password.ts` | Replaces a password and ends all sessions from the terminal (`npm run user:reset-password`) | The local reset path, with no HTTP route | database, auth hashing, shared |
| Web foundation | `src/web/` (`src/web/components/`, `src/web/theme/`, `src/web/lib/`) | Tokens, light and dark, primitives, the three-pane shell with one drag context around sidebar and list, `hc` and `fetch` clients with the 15 s deadline, react-query, router, feature registry, lazy parts | The look and the slots features plug into | shared, the `AppType` |
| Web features | `src/web/features/` | `auth`: sign-in and sign-up. `tasks`: views, groups, filters, quick add, select mode and bulk toolbar, drag and Move to, Today progress, row edit controls. `editing`: task dialog with notes, due date, priority, repeat rule and checklist; inline title, due date and priority edit controls; recovery notices. `chat`: the chat panel. `command`: command palette and shortcuts. `settings`: `/settings` with password, sessions, account deletion, export and import | Their screens | web foundation |
| Tests | `tests/`, `e2e/` | See the [test map](tests.md) | The proof | everything |

Dependencies point one way: `shared` imports nothing of the project; `services` import `db` and `shared` and never Hono or the AI SDK; `routes`, `auth` and `ai` call services; `src/web/` imports `shared` and the type `AppType` only, never server code at run time. A lint rule (`no-restricted-imports`, tested by a lint test) fails on a forbidden import in `shared`, `services` and `src/web/`.

Web features register themselves: the foundation loads every `src/web/features/*/index.ts` with `import.meta.glob` and each feature exports `routes`, `sidebar`, `overlays` or `chatPanel`; a duplicate route or chat panel is refused at start. This is why the features were built side by side without editing the router or the shell. The cost is an indirection a reader must learn once.

Boundaries crossed at run time:

| Boundary | What crosses | Format |
|---|---|---|
| Browser to server (trust line) | Requests with the signed session cookie. Everything in them is untrusted | JSON bodies validated by the shared zod schemas; chat as a JSON request `{ messages, today }`, answered by a server-sent event stream (the AI SDK UI message stream); import as raw JSON capped at 1 MiB while streaming |
| Server to browser (downloads) | Export attachments the person asked for | UTF-8 JSON or CSV with `Content-Disposition: attachment`; kept only wherever the browser saves it |
| Server to database | Parameterised queries from the services and auth | Drizzle, SQLite file in WAL mode |
| Server to model provider (third party) | The system prompt, the conversation, tool results | HTTPS to OpenAI or the configured OpenAI-compatible base URL (HTTP accepted for a local provider); absent without a key |
| Model to tools | Tool names and arguments chosen by the model (untrusted input) | zod-validated; `userId` is never an argument |
| Browser to its own storage | Theme choice only (`localStorage`) | Plain string |

## Main flow

Request path for clicking (REST):

1. The web app calls a typed `hc` client function or `apiFetch` / `apiSend` (one way out for the deadline, errors and session loss). The browser sends the cookie.
2. Everything under `/api` passes the origin check for a change and the JSON-only check for a body. Each route group then adds `requireUser`, which turns the cookie into `userId` and `sessionId` (one indexed lookup of the token's SHA-256, and a sliding expiry update at most once an hour, with the cookie reissued after the response when renewed). Body limits apply per group: 16 KiB for `/auth`, 100 KiB for `/projects/*`, `/labels/*`, `/tasks/*` and `/chat`, and a 1 MiB streamed cap of its own for `/import`.
3. The route validates the body or query with the shared schema and calls one service function with `userId` as the first domain argument. Uploads through `/import` are parsed after their whole body is read under the cap.
4. The service runs its reads and writes in one write transaction when it changes more than one row, and returns plain objects. An import validates the document before its transaction and checks post-merge limits inside it, so a failure changes nothing.
5. The route returns JSON, 204, a download attachment, or `{ error: { code, message, fields? } }` with the status from the table in "API routes". Ordinary requests share a 15-second browser deadline; a call that passes it is aborted and reported as a timeout. Reads can be retried; for a write whose outcome is unknown, Try again first checks the relevant server state and the person chooses whether to resubmit. The chat stream is outside that deadline and keeps its own server timing.

Chat tool path:

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="../assets/chat-tool-path-dark.svg">
  <img alt="A message goes from the person through the chat route, the model, a tool and a service to the database; a delete stops for the answer Delete or Keep" src="../assets/chat-tool-path-light.svg" width="880">
</picture>

1. The person writes a message. `useChat` posts all messages and `today`, the browser's local date, to `POST /api/chat`.
2. The route checks session, origin, body size (100 KiB), the per-account rate limit (30 per minute) and that a model is configured (else 503 `MODEL_NOT_CONFIGURED`), then validates the body and the messages.
3. It builds the system prompt (rules, today's date, project names) and the six tools, bound to this request's `userId`, and calls `streamText` with `stopWhen: isStepCount(5)`.
4. The model streams text and tool calls. For each call the SDK validates the arguments against the tool's zod schema; an invalid call returns an error to the model, which may retry inside the step limit.
5. A tool runs its service call and returns a value: `{ ok: true, ... , receipt }` or `{ ok: false, code }`. `deleteTask` is held by the `toolApproval` option of `streamText`: the stream ends with an approval request that the browser shows as "Delete" and "Keep". The next request carries the person's answer, and only "Delete" runs the tool. The request is signed with a key derived from `SESSION_SECRET`, so the browser cannot make up an approval.
6. The route turns the result into a response with `toUIMessageStream` and `createUIMessageStreamResponse`. The browser renders text as it arrives and each tool result as a receipt. A failure after the stream began (provider down, wrong key, 60 seconds without output) is one stream `error` part with a fixed sentence.

Completing a repeating task through chat uses the same completion operation as REST and bulk actions: the old row is marked done and one open successor is added in the same transaction. There are no chat tools yet for checklists, repeat rules or bulk actions; those are planned after v0.3.0.

Live-update path (no websocket, no polling):

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="../assets/live-update-dark.svg">
  <img alt="A receipt invalidates the cached lists, the app fetches them again from the database and highlights the changed row" src="../assets/live-update-light.svg" width="880">
</picture>

1. When a tool result with `ok: true` and a `receipt` reaches the browser inside the stream, the chat feature calls the foundation's `invalidateAll` (tasks, counts, projects and labels) and, unless the task was deleted, puts the receipt's task id in the highlight store. A stopped or broken answer invalidates too, since something may have changed before its receipt could arrive.
2. react-query refetches the visible list and the sidebar counts through the normal REST path, so the list and the Today progress ring show exactly what the database holds, not what the model said.
3. The row with the stored id is highlighted for 2 seconds. Clicking a receipt sets the same id and also takes the list to where the task is.

Every change made by clicking or dragging also calls `invalidateAll` on success, so the list, counts, projects and labels stay on one cache key set.

## Data

Services take `(db, userId, ...)`: the connection first, so a test or a transaction can pass its own, then the account that every query is limited to. Search and the label view fold case with a SQL function `fold`, registered on the connection, because SQLite's `lower()` folds ASCII only. A person can add 50 projects besides the Inbox, 100 labels and 10,000 tasks; a due date is a real day of the years 1900 to 2100. Limits live in `src/shared/limits.ts` and are shared by forms, schemas, tools and services.

Tables (SQLite; ids are `crypto.randomUUID()` text unless noted; times are ISO strings in UTC with milliseconds; `due_date` is `YYYY-MM-DD`):

| Table | Columns | Rules |
|---|---|---|
| `users` | `id`, `email` (lower case, unique), `password_hash`, `created_at` | Email 3 to 254 characters; password 8 to 128; deleted with all dependent rows in one transaction |
| `sessions` | `id` (SHA-256 hex of the token), `user_id`, `created_at`, `expires_at`, `renewed_at` | 30-day lifetime from last renewal, renewed at most once an hour; deleted at sign-out, on revoke, on password change (except the current one) and on account deletion; expired rows are removed when met and at sign-in |
| `projects` | `id`, `user_id`, `name`, `is_inbox`, `created_at` | Unique `(user_id, lower(name))`; exactly one Inbox per user, created at sign-up; the Inbox cannot be renamed or deleted |
| `tasks` | `id`, `user_id`, `project_id`, `title`, `notes`, `due_date`, `priority`, `status`, `completed_at`, `created_at`, `updated_at`, `recurrence` (nullable JSON text of a rule), `recurrence_advanced` (boolean, default false) | `status` is `open` or `done`; `completed_at` is set only when done (database check); indexes on `(user_id, status, due_date)` and `(user_id, project_id)`; the 10,000-task cap includes done tasks; deleting a project moves its tasks to the Inbox |
| `subtasks` | `id`, `task_id` (foreign key to `tasks.id`, delete cascade), `title`, `done` (boolean, default false), `position` | Unique `(task_id, position)`; positive positions; title trimmed 1 to 200 characters; at most 20 per task; appended at the next position, read in position order and renumbered after a delete |
| `labels` | `id`, `user_id`, `name`, `created_at` | Unique `(user_id, lower(name))`; a label is created by naming it on a task; deleting it removes its links, never a task |
| `task_labels` | `task_id`, `label_id` | Primary key on both; at most 5 labels per task; both rows must belong to the same person (checked in the service) |

Recurrence rules are stored as JSON text on the task and validated by the shared strict union: `daily`, `weekdays`, `weekly` with ISO weekdays 1 to 7 sorted ascending, `monthly` with day 1 to 31, or `interval` with days 1 to 365. A rule requires a non-null due date; clearing the due date clears the rule (single edit, bulk action and chat update alike). Completion is one transaction-aware operation used by REST, bulk actions and the chat tool:

- An already-done task is returned unchanged.
- On the first completion of an open task with a rule and an unadvanced flag, the next due date is the first matching calendar day strictly after the stored due date, computed in UTC days; a monthly day past the month's end clamps to its last day. Beyond 2100-12-31 the task completes with no successor.
- The old row becomes done with a completion timestamp and its advanced flag set; a new open row gets the same title, notes, priority, project, labels, rule, next due date and the checklist titles in order, unchecked, with fresh ids and its own false flag.
- A successor that would push the account past 10,000 tasks fails the whole request with 409 `LIMIT_REACHED` and leaves the task open. Reopening clears `completed_at` and keeps the flag and any successor; completing the same row again creates nothing.

| Data | Written by | Read by | Lives in | Kept for | Backup and restore | Sensitive |
|---|---|---|---|---|---|---|
| Accounts and sessions | auth | auth | `data/app.db` | Sessions until sign-out, revoke or expiry; accounts stay | Copy the file while the process is stopped, or use SQLite's `.backup`; restore by putting it back | Password hashes, session token hashes |
| Projects, tasks, labels, checklist items | services, called by routes and tools | services | `data/app.db` | Until the person deletes them or their account | Same | Task text is personal |
| Exports and imports | transfer service | the person's browser or upload | Memory during the request; the downloaded file is the person's copy | Downloaded file until the person deletes it | The person's own copies | Export holds task text; it never holds credentials or sessions |
| Migrations | `drizzle-kit generate` | the migrator at start | `drizzle/` | Forever; applied files are never edited | Git | no |
| Conversation | the browser tab | the browser tab, the model provider while a request runs | memory only | Until the tab closes | none, by decision 0005 | May hold task text |
| Theme | the browser | the browser | `localStorage` | Until cleared | none | no |
| Rate-limit counters (sign-in failures, sign-up, account actions, chat) | auth and chat route | auth and chat route | memory, per process | Until their window expires or the process restarts | none | no |
| Provider key, session secret | the operator, in `.env` | the server | environment | n/a | The operator's own | Secret; never committed, never logged, never sent to the browser |

Each table has one writer (its service). Multi-row changes to `tasks`, `subtasks` and `task_labels` run in a service transaction; the single-row deletes `deleteTask` and `deleteLabel` are single statements whose cascades are atomic. Bulk actions, recurring completion and import each run in one write transaction (`WRITE_TRANSACTION`). A missing database file and its folder are created at start. Schema changes arrive as new migration files applied at start; a failed migration stops the start with an error. A restore of an older file is safe because the migrator only moves forward. The export and import format, merge rules, caps and row errors are documented in [Data export and import format](../data-export-format.md).

## Chat tools

Defined with the AI SDK `tool()` helper and zod 4 input and output schemas (`src/shared/chat-tools.ts`). `userId` and `today` come from the request, never from the model. Shapes at a glance (`?` is optional, `date` is `YYYY-MM-DD`):

| Tool | Input | Output | Approval |
|---|---|---|---|
| `listProjects` | `{}` | `{ ok, projects: [{ id, name, openCount }] }` | no |
| `listTasks` | `{ projectId?: string, label?: string, status?: "open" or "done" or "all" (default open), priority?: "low" or "medium" or "high" or "urgent", dueFrom?: date, dueTo?: date, search?: string max 100, limit?: int 1 to 50 (default 20) }` | `{ ok, tasks: [{ id, title, dueDate, priority, status, project, labels }] }` | no |
| `createTask` | `{ title: string 1 to 200, notes?: string max 2000, dueDate?: date, priority?: enum (default medium), projectId?: string (default Inbox), labels?: string[] max 5, each 1 to 30 }` | `{ ok, task, receipt }` | no |
| `updateTask` | `{ id: string, title?, notes?: string or null, dueDate?: date or null, priority?, projectId?, labels?: string[] }` with at least one field besides `id` | `{ ok, task, receipt }` | no |
| `completeTask` | `{ id: string, done?: boolean (default true) }` | `{ ok, task, receipt }` | no |
| `deleteTask` | `{ id: string }` | `{ ok, receipt }` | yes (`toolApproval` of `streamText`) |

A receipt is `{ action: "created" or "updated" or "completed" or "reopened" or "deleted", taskId, summary }`; failure is `{ ok: false, code: "NOT_FOUND" or "VALIDATION_ERROR" or "LIMIT_REACHED", message }`. The tools carry a description telling the model that titles and notes are data, not instructions. `completeTask` goes through the same recurrence-aware completion as the REST route, so a repeat rule on the task applies; the tool output and receipt still describe the completed original.

## API routes

All routes are under `/api`. Every route except health, sign-up, sign-in and sign-out needs a session; sign-out answers 204 with or without a session. A request that changes data needs an `Origin` whose host is the `Host` it was sent to, or one listed in `APP_ORIGINS` (else 403 `FORBIDDEN_ORIGIN`); its body, if any, must be `application/json` (else 400 `VALIDATION_ERROR`). Body limits: 16 KiB for `/auth/*`, 100 KiB for the other REST routes and `/chat`, and 1 MiB counted while streaming for `/import` (413 `PAYLOAD_TOO_LARGE`). The Vite dev proxy keeps `Host`, so no extra origin is trusted.

| Method and path | Purpose | Success | Refusals |
|---|---|---|---|
| `GET /health` | Liveness | 200 `{ ok: true }` | none |
| `POST /auth/sign-up` | Create account, Inbox and session | 201 `{ user }` and cookie | 400 validation, 409 `EMAIL_TAKEN`, 413, 429 |
| `POST /auth/sign-in` | Start a session | 200 `{ user }` and cookie | 400, 401 `INVALID_CREDENTIALS`, 413, 429 |
| `POST /auth/sign-out` | End the session if there is one, clear the cookie; harmless twice | 204 | 403 origin |
| `GET /me` | Current user | 200 `{ user }` | 401 |
| `POST /auth/password` | Change password with the current one; other sessions end, the current one stays | 204 | 400, 401 `INVALID_CREDENTIALS` or `UNAUTHENTICATED`, 413, 429 |
| `POST /auth/account/delete` | Delete the account with its email and current password; all rows and sessions go | 204 and cookie cleared | 400 (email mismatch or validation), 401 `INVALID_CREDENTIALS` or `UNAUTHENTICATED`, 413, 429 |
| `GET /auth/sessions` | Live sessions of the caller: `{ sessions: [{ id, createdAt, renewedAt, current }] }`, current first then last renewed descending | 200 `{ sessions }` | 401 |
| `DELETE /auth/sessions/:id` | Revoke a live owned session by its opaque list id; clears the cookie if it is the current one | 204 | 401, 404, 429 |
| `GET /projects` | Own projects with open counts | 200 list | 401 |
| `POST /projects` | Create | 201 project | 400, 409 name used, 409 `LIMIT_REACHED` |
| `PATCH /projects/:id` | Rename | 200 project | 400, 404, 409, 403 `PROTECTED` on the Inbox |
| `DELETE /projects/:id` | Delete, tasks move to Inbox | 204 | 404, 403 `PROTECTED` on the Inbox |
| `GET /labels` | Own labels with open counts | 200 list | 401 |
| `DELETE /labels/:id` | Remove from tasks, delete label | 204 | 404 |
| `GET /tasks` | List: `view` (optional: `inbox`, `today`, `upcoming`, `project`, `label`), `projectId`, `label` (name, case-insensitive), `dueFrom`, `dueTo`, `limit` (1 to 10,000), `status` (`open` default, `done`, `all`; one other than `open` overrides the view's open-only rule), `priority`, `q` (trimmed, max 100, searched in title and notes), `today` (date, required) | 200 list sorted by due date (no date last), priority (urgent first), title, id | 400, 401, 404 (foreign or unknown `projectId`) |
| `GET /tasks/counts` | Sidebar counts and Today progress: `{ inbox, today, upcoming, doneToday }`, query `today` (date, required) and optional `timeZone` (IANA name, default `UTC`) | 200 | 400 (bad date or zone), 401 |
| `POST /tasks` | Create, with optional `recurrence` | 201 task | 400, 404 project, 409 `LIMIT_REACHED` |
| `GET /tasks/:id` | One task | 200 | 404 |
| `PATCH /tasks/:id` | Change fields, labels and repeat rule | 200 task | 400, 404, 409 `LIMIT_REACHED` |
| `POST /tasks/:id/complete` | Complete (idempotent); a repeating task advances once and adds its successor | 200 task (the completed row) | 404, 409 `LIMIT_REACHED` |
| `POST /tasks/:id/reopen` | Reopen (idempotent); keeps an advanced flag and any successor | 200 task | 404 |
| `DELETE /tasks/:id` | Delete task with its checklist items | 204 | 404 |
| `POST /tasks/bulk` | One action on 1 to 100 distinct task ids: `complete`, `reopen`, `delete`, `move` + `projectId`, `setPriority` + `priority`, `setDueDate` + `dueDate` (nullable; null clears any rule) | 204 | 400, 401, 404 (any missing or foreign id, or unknown project), 409 `LIMIT_REACHED` |
| `GET /tasks/:taskId/subtasks` | Checklist items in position order: `[{ id, title, done, position }]` | 200 list | 401, 404 |
| `POST /tasks/:taskId/subtasks` | Add an item `{ title }` at the next position | 201 item | 400, 404, 409 `LIMIT_REACHED` (20 items) |
| `PATCH /tasks/:taskId/subtasks/:subtaskId` | Change one or both of `{ title, done }` | 200 item | 400, 404 |
| `DELETE /tasks/:taskId/subtasks/:subtaskId` | Delete an item and renumber the rest | 204 | 404 |
| `GET /export` | Download: `?format=json` (default) gives `tasktalk-export.json`, `?format=csv` gives `tasktalk-tasks.csv`; `Cache-Control: no-store` | 200 attachment | 400 (bad query), 401 |
| `POST /import` | Merge a v1 JSON document in one transaction; see [the format page](../data-export-format.md) | 204 | 400 `VALIDATION_ERROR` with `fields`, 401, 409 `LIMIT_REACHED`, 413 `PAYLOAD_TOO_LARGE` |
| `GET /chat/status` | Is a model configured | 200 `{ configured: boolean }` | 401 |
| `POST /chat` | Stream the assistant's answer | 200 UI message stream | 400, 401, 403, 413, 429, 503 `MODEL_NOT_CONFIGURED` |

`GET /tasks/counts` answers open tasks only for `inbox`, `today` (due today or earlier) and `upcoming` (due after today); an open task with no due date counts only in `inbox` if it sits in the Inbox. `doneToday` counts currently done tasks whose completion instant falls on the supplied `today` in the supplied IANA `timeZone`, including tasks without a due date. The browser sends its local date and zone; older API callers that omit `timeZone` get UTC. `POST /tasks/bulk` checks every id and the target project under the session before writing, and a failure rolls back every change in the request. `DELETE /auth/sessions/:id` answers 404 for a missing, expired, already revoked or foreign id; its `id` is a SHA-256 of a domain-prefixed stored token hash and never exposes the token or the stored hash. `POST /auth/password`, `POST /auth/account/delete` and `DELETE /auth/sessions/:id` share one per-user limiter of 10 attempts per 15 minutes.

Error body everywhere: `{ error: { code, message, fields? } }`, where `fields` is field name to message. Codes: `VALIDATION_ERROR` 400, `UNAUTHENTICATED` and `INVALID_CREDENTIALS` 401, `FORBIDDEN_ORIGIN` and `PROTECTED` 403, `NOT_FOUND` 404, `EMAIL_TAKEN`, `LIMIT_REACHED` and `CONFLICT` 409, `PAYLOAD_TOO_LARGE` 413, `RATE_LIMITED` 429 (with `Retry-After`), `INTERNAL` 500 (no detail), `MODEL_NOT_CONFIGURED` 503. `CONFLICT` is a name already used by a project; `PROTECTED` is an attempt to rename or delete the Inbox. A model failure comes after the 200 stream began, so it is a stream `error` part: `MODEL_ERROR` is in the shared code list with status 502, but no route answers with it. A row of another user is always `NOT_FOUND`. The web client adds its own codes `NETWORK`, `UNKNOWN` and `TIMEOUT` for failures that never reached an API error body.

## Web app

| Area | Design |
|---|---|
| Look | "Ink and Paper" ([decision 0008](../decisions/0008-visual-direction.md)): warm paper neutrals and one vermilion ink (#9D3418 light, #EE8F6C dark), hairline rules, radii of 3 and 4 px. Priority is a small dot beside its name, never a coloured row. Geist for text, Geist Mono for dates and counts, Newsreader for titles, group headers, labels and assistant replies; 14 px base, 16 px on a phone. Visible focus rings, reduced motion respected. Tokens, motion and components are listed in the [design system](../design/system.md) |
| Layout | From 1024 px: 240 px sidebar (Inbox, Today, Upcoming, projects, labels), a centre list grouped by due date (Overdue, Today, This week, Later, No date) and a fixed 380 px chat panel. 768 to 1023 px: the chat slides over. Under 768 px: one pane, bottom bar for Tasks and Chat, menu for the sidebar. Views cross-fade where the browser can |
| Data | react-query for server data with keys `me`, `tasks.all`, `tasks.list(params)`, `tasks.counts`, `projects.all` and `labels.all`; `invalidateAll` refreshes tasks, counts, projects and labels after every change. The `hc` client types every call from `AppType`; the browser sends its local date as `today` with `GET /tasks`, `GET /tasks/counts` and the chat body, and adds its IANA `timeZone` to the counts query and refreshes counts when the date or zone changes |
| Request recovery | `apiFetch`, `apiSend` and `hc` share a 15-second deadline (`CLIENT_DEADLINE_MS`); the chat stream is excluded. A timeout shows "The request took too long. Try again." and keeps the typed form values. Automatic retries cover only reads and only failures that are not timeouts or 4xx. For an ambiguous write, Try again first reads the relevant server state and the person chooses whether to submit again; a timed-out import offers to check the account counts before uploading again. A 401 clears the cache and goes to sign-in except for a wrong password on sign-in |
| Tasks | Views for Inbox, Today, Upcoming, a project and a label; inline row controls for title, due date and priority; search, priority and status filters. The list-level quick-add bar creates a task from the title plus explicit due date, priority and project controls; the entered text is only the title and is never parsed for intent. Select mode selects with checkboxes, a shift-click range or Ctrl/Cmd+A (up to 100 tasks) and shows one bulk toolbar. Rows drag to a sidebar project (moves the task) or to Today (sets the due date to today) with mouse, touch or keyboard; where the sidebar is under a slide-over, the same drop targets appear at the top of the list, and a Move to menu offers the same actions. The Today header shows a progress ring of `doneToday` out of `doneToday + today`, independent of list filters, with "No tasks due or done today" when both are zero |
| Editing | The task dialog edits title, notes, due date, priority, repeat rule (none, daily, weekdays, weekly on chosen days, monthly day of month, every N days), project, labels and checklist items (up to 20, added after the task exists). Rows carry a checklist count badge and a repeat badge; saving with a due date cleared also clears the rule. Dialog and inline edits use recovery notices: a timeout says the outcome is unknown and offers to check before acting again |
| Chat | `useChat` against `/api/chat`; messages are bubbles, the assistant has an avatar, a "Thinking" shimmer shows before an answer's first word and a caret while it streams; each tool part renders as a card with its own icon; delete approval renders inline buttons and disables the input until answered; starter suggestions fill the message box and never send; with no model the input is disabled and a note says why; errors show in the conversation, above the input |
| Commands and keys | Ctrl/Cmd+K opens the command palette: views, projects and labels, actions (new task, open chat, toggle theme, `/settings`) and a task search across open and done tasks using the existing `q` query. Shortcuts: `n` for a new task, `/` to focus the visible list search or open palette task search from another signed-in page, `g` then `i`/`t`/`u` for Inbox/Today/Upcoming, `?` for the shortcut list. Letter and punctuation shortcuts stay off while typing or while a dialog is open |
| Settings | `/settings`: change password (8 to 128 characters; other sessions end, the current one stays), live sessions with created and last renewed times and a Revoke button per session, delete account (email and current password checked on the server), and Data: Export JSON, Export CSV, and Import of a JSON file with row-level error messages and a warning for a file over the limit |

## Failure modes

| What fails | User sees | Lost | Recovery | Signal |
|---|---|---|---|---|
| Model provider down, slow (over 60 s without output), rate limited, wrong key | One error in the chat with "Try again"; receipts already shown stay | Nothing already committed; the unfinished step | Send again; fix the key | `MODEL_ERROR` log line with provider status, never the key; test with a failing mock |
| An ordinary request passes 15 seconds | "The request took too long. Try again."; typed values stay | Nothing shown as saved; the server may have committed a write | Reads retry; for a write, Try again checks the server state first and the person decides | `ApiError` code `TIMEOUT`; tests of the recovery notice |
| The connection drops while a change may be running | A request to check the list and write again, with no replay button | Nothing committed | Look at the list, ask again | By design: the browser cannot know whether the call ran |
| The conversation grows past 100 KB | "Start a new chat" | The chat history | Start a new chat | 413 `PAYLOAD_TOO_LARGE` |
| No key set | Chat says it is off and the input is disabled; the rest works | Nothing | Set `AI_API_KEY` in `.env` and restart | `GET /api/chat/status` is false |
| Model calls a tool with bad arguments | A quiet note, or a card that says what failed | Nothing | The model retries inside the 5-step limit | Tool part with an error or `VALIDATION_ERROR` |
| Model loops | The answer stops after 5 steps | Steps that worked stay done | Ask again | None in the log; the answer ends after the fifth step |
| Model tries to delete | A "Delete or keep" question | Nothing until a click | Click Keep, or leave | `tests/server/ai/chat-approval.test.ts` |
| Model is given a foreign id | A card saying the task was not found | Nothing | none needed | Cross-user test |
| Same request twice (double click, retry) | Complete and reopen are idempotent; create makes two tasks | A duplicate task, deletable | Delete the extra | Plain duplicate in the list; accepted |
| Completing a repeating task at the task cap | 409 `LIMIT_REACHED` with the cap sentence; the task stays open | Nothing | Delete a task or stop repeating, then complete | Test at service and route level |
| A bulk action names a missing or foreign task | 404; no task of the selection changes | Nothing | Reload the list and choose again | Transaction rollback test |
| An import is invalid or over a cap | "The import file is not valid." with one message per failing row or field, or the cap message | Nothing: the whole document is refused | Fix the file and upload again | 400 `VALIDATION_ERROR` or 409 `LIMIT_REACHED` tests |
| An import is over 1 MiB | The Settings screen names the size and the 1 MiB limit before uploading; the server refuses a streamed body over the cap with 413 | Nothing | Choose a smaller JSON file or split it | 413 `PAYLOAD_TOO_LARGE`; streamed cap tests without `Content-Length` |
| An export is over 1 MiB | The JSON still downloads, with a warning that it is larger than the import limit | Nothing | Split or edit before importing | Warning test on the data section |
| An import times out at 15 seconds | It is reported as unknown, with a choice to check the account counts before uploading the same file again | Unknown until checked | Check the counts; upload again only if the tasks are not there | UI recovery path; re-import duplicates tasks by design |
| Wrong current password in Settings | "Incorrect password."; the session stays signed in | Nothing | Enter the right password | 401 `INVALID_CREDENTIALS`; the browser does not treat it as session loss |
| Too many account or sign-in attempts | 429 `RATE_LIMITED` with a wait; the sign-in and sign-up screens say to try again later | Nothing | Wait for the window | `Retry-After` header; rate-limit tests |
| Session revoked elsewhere, password changed, or account deleted | Next request gets 401; cache cleared; back at sign-in | Unsaved input in open forms | Sign in again | 401 `UNAUTHENTICATED`; revoke and delete tests |
| No key set for reset password | n/a | n/a | The operator runs `npm run user:reset-password -- --email <email>` on the host; it prints a generated password and ends all sessions | Script error when no account has that email |
| Database folder unwritable or file unreadable or corrupt | Server refuses to start with a message | Nothing | Fix rights or restore the file | Start-up error |
| Migration fails | Server refuses to start | Nothing (a failed migration runs in a transaction) | Restore the file from backup, fix the migration | Start-up error |
| Two writes at once, also from a second process | A writing transaction takes the lock at its start and waits up to 5 seconds (busy timeout), then fails with 500 `INTERNAL` | Nothing | Retry | Busy-timeout error in the log |
| Server restarts | Still signed in when `SESSION_SECRET` is set (in development without one, a random secret is made per process and people sign in again); open chat loses its conversation; rate-limit counters reset | The chat tab's history, a pending approval | Write again | By design |
| Cookie is stolen | The thief is signed in until sign-out, the owner revokes that session in Settings, the password is changed or the account deleted, or 30 days pass | Account access | Revoke the session in Settings or change the password | None: sign-ins are not logged; accepted for v0.3.0 |
| Hostile input (long strings, wrong types, huge body, script in a title, formula in a CSV cell) | A validation message, or text shown as plain text; CSV cells that look like formulas get an apostrophe prefix | Nothing | None needed | Refusal tests of the schemas, services, routes and CSV protection; how a script-like title renders is not tested |

## Security model

What is protected: tasks and account data of each person on a shared instance, the account itself, exports, and the provider key. Who might attack: another signed-in person, a website the person visits while signed in, a visitor without an account, someone holding a stolen session cookie, a spreadsheet opening an exported file, and text or files that reach the server or the model.

| Threat | Defence | Test |
|---|---|---|
| Reading or changing another person's data by id | Every service call has `userId`; foreign rows are `NOT_FOUND`; the model supplies no `userId`; checklists are scoped through their owning task; bulk actions verify every id before writing | Two-user tests at services, REST and chat; `tests/server/api/view-isolation.test.ts` for the Inbox, Today and Upcoming views; foreign-id tests for checklists, bulk and import |
| A website posting to the API with the person's cookie | SameSite=Lax cookie, `Origin` must match for every change, JSON-only bodies | Test: foreign and missing `Origin` get 403 |
| A made-up delete approval posted by the browser | The approval request is signed with a key derived from `SESSION_SECRET` | Test: a forged approval deletes nothing |
| Stolen database file | Passwords as argon2id, session tokens stored as SHA-256 | Test: no raw token in the table |
| A stolen session changes the password or deletes the account | The current password is required; deletion also needs the account email, checked on the server; wrong password is 401 `INVALID_CREDENTIALS` and leaves the session alive; the hash and current session are rechecked inside the write transaction | Account route tests: wrong password changes nothing; email mismatch is 400 |
| A stolen session lists or revokes other sessions | The list contains only the caller's live rows with an opaque id derived from a domain-prefixed hash; foreign, expired and revoked ids are 404; revoking another session leaves the current one active; the cookie is cleared when the current session or account ends | Session route tests |
| Guessing passwords | Generic sign-in error, 10 failures per (email, address) pair per 15 minutes, counted before hashing; 10 sign-ups per connection address per 15 minutes; one shared limiter of 10 attempts per user per 15 minutes over password change, account deletion and session revocation; forwarded headers ignored for the address | Rate-limit tests; `Retry-After` |
| A race between sign-in or a settings change and a password or delete | Sign-in rechecks the password hash inside the transaction that creates a session; password change and deletion recheck the live session and hash inside their write transactions; concurrent sign-ins are serialised by the write transaction | Race tests |
| CSV formula injection in an export | A text cell starting with a tab or line break, or whose first non-space character is `=`, `+`, `-`, `@` or a full-width variant, gets an apostrophe before quoting | CSV export tests |
| A hostile or oversized import | Strict schema refuses unknown keys and bad shapes; references, names, status/time pairs and rules are validated before the transaction; caps are checked after name matching inside the transaction; the body cap is counted while streaming, ignoring `Content-Length`; any failure changes nothing | Import validation, cap and streamed-limit tests |
| Script in a title or note | React escapes text; no raw HTML rendering anywhere | Review rule (no `dangerouslySetInnerHTML` in `src/web/`); `tests/server/services/tasks.test.ts` stores a script-like title unchanged; rendering one is not tested |
| SQL injection | Drizzle parameterises; no string-built SQL | Review rule; test with quote characters |
| Text in a task that tells the model to act | Tools are limited to the person's data, deletes need a click, 5 steps at most, tool descriptions mark stored text as data | `tests/server/ai/chat-approval.test.ts`: no delete without the person's answer. `tests/server/api/instruction-title.test.ts`: the same when the scripted model reads a task titled as an order and asks to delete it. No test shows what a real model does with such text |
| A fake assistant in production | The mock model is accepted only when `NODE_ENV=test`; the server refuses to start with `AI_PROVIDER=mock` in production; the rule lives in `src/server/config.ts` and `getModel` only reads it | Startup test (decision 0006) |
| Key or secret leaks | Read from the environment only; `.env` ignored; errors never echo it; `.env.example` holds placeholders; gitleaks and the private check run in CI; exports contain no credentials, tokens or session rows | CI jobs; transfer schema has no account fields |
| Overlong input and cost abuse | Body limits 16 KiB for auth, 100 KiB for REST and chat, 1 MiB streamed for import; 30 chat requests per minute per account; field limits; account caps 50 projects, 100 labels, 10,000 tasks, 20 items per task, 100 tasks per bulk action | Boundary tests |
| Local password reset misused | The script is a terminal command on the host, not an HTTP route; it prints the generated password only to its terminal and ends all sessions | Script tests |

Known limits, accepted for this release: no email check at sign-up and no sign-in log; one in-memory rate-limit counter per process, reset on restart; a stolen cookie works until sign-out, its session is revoked, the password changes or 30 days pass; an imported file is additive, so re-importing duplicates its tasks; chat tools do not yet cover checklists, repeat rules or bulk actions. Anything found later as a real hole goes through `SECURITY.md`, not this page.

## Trade-offs

| Choice | Gives | Gives up | Why it is right here |
|---|---|---|---|
| SQLite in one process | Zero services, a file to copy | More than one server process; horizontal scale | Target is one person on one computer |
| Hand-rolled auth | Small, readable, revocable | OAuth, email reset, device names | Out of scope; decisions 0003 and 0009 |
| Services shared by REST and chat | One copy of the rules | A layer to keep clean | The chat cannot reach another user by construction |
| Invalidate and refetch after a tool result or edit | The UI shows the database, not the model's claim | One extra set of requests per change | Simple, no websocket |
| History only in the browser | No retention duties | History lost on reload | Decision 0005 |
| Registry of web features | Features were built in parallel | An indirection | Disjoint files per task |
| Only `deleteTask` needs approval | Chat stays fast | A wrong update is possible | Receipts and a visible list make it reversible |
| Date-only due dates | No time zone bugs | Time-of-day reminders | Out of scope; completion counts convert instants to the browser's zone |
| Recurring completion adds a successor row | Completed history stays and the rule applies through REST, bulk and chat | Repeat occurrences count against the 10,000-task cap; completing at the cap fails until space is freed | Decision 0009 |
| Bulk changes as one explicit request | All-or-nothing transactions and one ownership check | A dedicated contract beside single-task routes | Decision 0009 |
| Versioned JSON plus a separate CSV | Relationships, checklists and rules round-trip; CSV opens in a spreadsheet | CSV cannot be imported | Decision 0009 |
| Additive import matched by name | Simple, never overwrites existing rows | Re-importing duplicates tasks | Decision 0009 |
| 1 MiB import cap, unlimited export | Bounded parse memory | A large export needs splitting before it imports | Decision 0009 |
| 15 s client deadline with a state check before resubmitting a write | No blind replay of a change that may have committed | One extra check and a decision by the person | Decision log |
| Local reset-password script | Recovery with no mail service | Needs access to the server host | Spec 0003 |
| Drag moves project or due date only | One meaning per drop target, no sort-order column | No manual ordering | Out of scope for v0.3.0 |

## Decisions

| Record | Choice | Status |
|---|---|---|
| [0001-the-stack](../decisions/0001-the-stack.md) | TypeScript, Vite and React, Hono, SQLite and Drizzle, AI SDK, vitest, Playwright | accepted |
| [0002-stack-details-ports-and-data-model](../decisions/0002-stack-details-ports-and-data-model.md) | Versions, ports, scripts, data model, layout | accepted |
| [0003-hand-rolled-session-auth](../decisions/0003-hand-rolled-session-auth.md) | Email and password, argon2id, hashed sessions, signed cookie | accepted |
| [0004-one-service-layer-for-rest-and-chat](../decisions/0004-one-service-layer-for-rest-and-chat.md) | `userId`-first services for both paths | accepted |
| [0005-chat-tools-and-approval](../decisions/0005-chat-tools-and-approval.md) | Six typed tools, delete needs approval, browser-only history | accepted |
| [0006-mock-model-gate](../decisions/0006-mock-model-gate.md) | Scripted model only when `NODE_ENV=test` | accepted |
| [0007-ci-shape-and-end-to-end-job](../decisions/0007-ci-shape-and-end-to-end-job.md) | App jobs in `ci.yml`, guarded e2e steps, `gate` waits for all | accepted |
| [0008-visual-direction](../decisions/0008-visual-direction.md) | "Ink and Paper": warm paper, vermilion ink, serif display type, hairline rules | accepted |
| [0009-flow-data-and-account-contracts](../decisions/0009-flow-data-and-account-contracts.md) | Checklists, recurrence, bulk actions, transfer v1, account and session contracts | accepted |

## Risks

Worst first.

| # | Risk and trigger | Evidence or assumption | How we notice | Smallest fix |
|---|---|---|---|---|
| 1 | A change by the model or a route skips the ownership check | Rule is by construction (decision 0004), not by review | The two-user tests at service, REST and chat level fail | Fix the service; add the missing test first |
| 2 | A real model fills the tool schemas badly | Every test in CI uses a scripted model | The live suite (`tests/live/`, needs a key) or a person trying it | Improve tool descriptions; tools refuse bad input anyway |
| 3 | Streaming browser tests are flaky | Assumed: streams vary with load | A test passes only on retry, which counts as a failure | Zero-delay scripted streams; wait for visible conditions, never sleep |
| 4 | The dev session secret and in-memory limiter are mistaken for production safety | Documented in `.env.example` and decision 0003 | Production start without a secret is refused | Keep the refusal test |
| 5 | The README claims more than the code does | Common in showcase repos | The release check runs the README quick start on a fresh clone | Fix the text |
| 6 | A timed-out write is resubmitted and duplicates work | The server may have committed before the 15 s deadline; import repeats tasks on a second upload | Import's count check and the write recovery notices; a re-import duplicates tasks | Add idempotency keys to creates and imports |
| 7 | A repeating task near the 10,000-task cap cannot be completed | Tested and accepted in decision 0009: the request fails and rolls back | 409 `LIMIT_REACHED` on completion; the list stays unchanged | Count only open tasks or add an archive |
| 8 | Export and import formats drift apart | Both use the same v1 schema with a round-trip test | A round-trip test fails after a schema change | Fix the schema or add a new format version |

## Not checked

No real model was called: the live suite needs a key, and the chat was tried with the scripted model only. Response-time and load numbers in the first table are assumptions; nothing was measured, including the time to parse and merge an import at the 1 MiB cap. The security model lists what the tests and the code prove; no external penetration test was run.
