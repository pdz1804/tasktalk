---
title: How TaskTalk fits together
updated: 2026-12-17
---

# How TaskTalk fits together

TaskTalk is a to-do list for one person at a time (projects, tasks, labels, due dates) that can be driven by clicking or by chatting with an assistant that calls typed tools. It is one Node process with a SQLite file and a React app; it is built for a person on one computer and for readers of a public repo. Spec: [0001](../specs/0001-tasktalk-v0-1-0.md). Decisions: [0001](../decisions/0001-the-stack.md) to [0007](../decisions/0007-ci-shape-and-end-to-end-job.md).

Status: this page describes the code of v0.1.0. Where the [decision log](../decisions/log.md) changed a choice of an accepted record, this page follows the log. The browser suite (e2e, Playwright) is described in the [test map](tests.md).

## What forces the design

| Need | Number | Source (or "assumed") |
|---|---|---|
| Runs with no external service and no model key | 0 services; `npm run dev` after `npm install` | spec story 13 and 20 |
| One person's data is never visible to another | 0 cross-user rows in any REST or chat result | spec story 15 |
| A delete by chat never runs without a click | 0 deletes without an approval response | spec story 11 |
| Task list response time on a typical account | under 100 ms for 1,000 tasks, on a laptop | assumed |
| Largest account supported | 10,000 tasks, 100 labels, 50 projects | spec assumptions |
| First streamed chat token after the model starts | no added wait: tokens are forwarded as they come | assumed |
| Data loss allowed | none for a committed write; the file is the only copy | assumed |
| Downtime allowed | restart of one process, seconds | assumed |
| Concurrent users | a handful, one process, SQLite in WAL mode | assumed |
| Chat cost bound | at most 5 model steps per message, 30 chat requests per minute per account | spec assumptions |
| Cost ceiling | 0 currency units without a key; the key owner pays for model calls | owner |

Constraints that cannot change: TypeScript on Node (`^22.22.2` or `>=24.15.0`; `.nvmrc` pins 24), one npm package, SQLite, the Vercel AI SDK, intent decided by tool calls only, made-up data only, public repo.

## Parts

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="../assets/architecture-dark.svg">
  <img alt="The React app talks to one Node process (auth, REST routes, chat route, shared services, Drizzle), which keeps a SQLite file and calls an optional model provider" src="../assets/architecture-light.svg" width="880">
</picture>

| Part | Folder | Job | Owns | Depends on |
|---|---|---|---|---|
| Shared schemas | `src/shared/` | zod 4 schemas and types for requests, responses and tool inputs; limits, error codes, date helpers | The contract between browser and server | zod only |
| Database | `src/server/db/` | Drizzle table definitions, connection, migration runner | The schema and the `drizzle/` migrations | better-sqlite3, shared |
| Services | `src/server/services/` | Every read and write of projects, tasks and labels, always with `userId` | Business rules and ownership checks | database, shared |
| Auth | `src/server/auth/` | Hashing, sessions, cookie, origin check, sign-up, sign-in, sign-out, `/api/me`, `requireUser` | Users and sessions tables' rules | database, services, shared |
| REST routes | `src/server/routes/` | HTTP shape of projects, tasks and labels, JSON-only bodies, serving the built web app (`src/server/routes/site.ts`) | The API route table below | services, shared |
| AI | `src/server/ai/` | Model factory, system prompt, tools, `/api/chat`, `/api/chat/status`, scripted mock model | Chat behaviour and the tool list | services, AI SDK, shared |
| App wiring | `src/server/app.ts`, `src/server/index.ts` | `createApp` mounts all routes in one order and runs migrations; `index.ts` reads `.env` and listens | The `AppType` the browser client imports | every server part |
| Web foundation | `src/web/` (`src/web/components/`, `src/web/theme/`, `src/web/lib/`) | Tokens, light and dark, primitives, the three-pane shell, `hc` client, react-query, router, feature registry | The look and the slots features plug into | shared, the `AppType` |
| Web features | `src/web/features/auth/`, `src/web/features/tasks/`, `src/web/features/editing/`, `src/web/features/chat/` | Sign-in and sign-up screens; views, list and filters; dialogs; the chat panel | Their screens | web foundation |
| Tests | `tests/`, `e2e/` | See the [test map](tests.md) | The proof | everything |

Dependencies point one way: `shared` imports nothing of the project; `services` import `db` and `shared` and never Hono or the AI SDK; `routes`, `auth` and `ai` call services; `src/web/` imports `shared` and the type `AppType` only, never server code at run time. A lint rule (`no-restricted-imports`, tested by a lint test) fails on a forbidden import in `shared`, `services` and `src/web/`.

Web features register themselves: the foundation loads every `src/web/features/*/index.ts` with `import.meta.glob` and each feature exports `routes`, `sidebar`, `overlays` or `chatPanel`. This is why the features could be built side by side without editing the router or the shell. The cost is an indirection a reader must learn once.

Boundaries crossed at run time:

| Boundary | What crosses | Format |
|---|---|---|
| Browser to server (trust line) | Requests with the signed session cookie. Everything in them is untrusted | JSON bodies validated by the shared zod schemas; chat as a JSON request `{ messages, today }`, answered by a server-sent event stream (the AI SDK UI message stream) |
| Server to database | Parameterised queries from the services and auth | Drizzle, SQLite file in WAL mode |
| Server to model provider (third party) | The system prompt, the conversation, tool results | HTTPS to OpenAI or an OpenAI-compatible base URL; absent without a key |
| Model to tools | Tool names and arguments chosen by the model (untrusted input) | zod-validated; `userId` is never an argument |
| Browser to its own storage | Theme choice only (`localStorage`) | Plain string |

## Main flow

Request path for clicking (REST):

1. The web app calls a typed `hc` client function. The browser sends the cookie.
2. `app.ts` runs the origin check for a change and refuses a body that is not `application/json`, then `requireUser` turns the cookie into `userId` (one indexed lookup of the token's SHA-256, and a sliding expiry update at most once an hour).
3. The route validates the body or query with the shared schema and calls one service function with `userId` first.
4. The service runs one query set in one transaction when it changes more than one row, and returns plain objects.
5. The route returns JSON, or `{ error: { code, message, fields? } }` with the status from the table in "API routes". The caller waits for the whole sequence; it is a few queries, expected well under the 100 ms need.

Chat tool path:

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="../assets/chat-tool-path-dark.svg">
  <img alt="A message goes from the person through the chat route, the model, a tool and a service to the database; a delete stops for the answer Delete or Keep" src="../assets/chat-tool-path-light.svg" width="880">
</picture>

1. The person writes a message. `useChat` posts all messages and `today`, the browser's local date, to `POST /api/chat`.
2. The route checks session, origin, body size (100 KB), the per-account rate limit (30 per minute) and that a model is configured (else 503 `MODEL_NOT_CONFIGURED`), then validates the body and the messages.
3. It builds the system prompt (rules, today's date, project names) and the six tools, bound to this request's `userId`, and calls `streamText` with `stopWhen: isStepCount(5)`.
4. The model streams text and tool calls. For each call the SDK validates the arguments against the tool's zod schema; an invalid call returns an error to the model, which may retry inside the step limit.
5. A tool runs its service call and returns a value: `{ ok: true, ... , receipt }` or `{ ok: false, code }`. `deleteTask` is held by the `toolApproval` option of `streamText`: the stream ends with an approval request that the browser shows as "Delete" and "Keep". The next request carries the person's answer, and only "Delete" runs the tool. The request is signed with a key derived from `SESSION_SECRET`, so the browser cannot make up an approval.
6. The route turns the result into a response with `toUIMessageStream` and `createUIMessageStreamResponse`. The browser renders text as it arrives and each tool result as a receipt. A failure after the stream began (provider down, wrong key, 60 seconds without output) is one stream `error` part with a fixed sentence.

Live-update path (no websocket, no polling):

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="../assets/live-update-dark.svg">
  <img alt="A receipt invalidates the cached lists, the app fetches them again from the database and highlights the changed row" src="../assets/live-update-light.svg" width="880">
</picture>

1. When a tool result with `ok: true` and a `receipt` reaches the browser inside the stream, the chat feature calls the foundation's `invalidateAll` (tasks, projects, labels and `/tasks/counts`) and, unless the task was deleted, puts the receipt's task id in the highlight store. A stopped or broken answer invalidates too, since something may have changed before its receipt could arrive.
2. react-query refetches the visible list through the normal REST path, so the list shows exactly what the database holds, not what the model said.
3. The row with the stored id is highlighted for 2 seconds. Clicking a receipt sets the same id and also takes the list to where the task is.

## Data

Services take `(db, userId, ...)`: the connection first, so a test or a transaction can pass its own, then the account that every query is limited to. Search and the label view fold case with a SQL function `fold`, registered on the connection, because SQLite's `lower()` folds ASCII only. A person can add 50 projects besides the Inbox, 100 labels and 10,000 tasks; a due date is a real day of the years 1900 to 2100.

Tables (SQLite; ids are `crypto.randomUUID()` text; times are ISO strings in UTC; `due_date` is `YYYY-MM-DD`):

| Table | Columns | Rules |
|---|---|---|
| `users` | `id`, `email` (lower case, unique), `password_hash`, `created_at` | Email 3 to 254 characters |
| `sessions` | `id` (SHA-256 hex of the token), `user_id`, `created_at`, `expires_at`, `renewed_at` | Deleted at sign-out; expired rows are removed when met |
| `projects` | `id`, `user_id`, `name`, `is_inbox`, `created_at` | Unique `(user_id, lower(name))`; exactly one Inbox per user, created at sign-up |
| `tasks` | `id`, `user_id`, `project_id`, `title`, `notes`, `due_date`, `priority`, `status`, `completed_at`, `created_at`, `updated_at` | `status` is `open` or `done`; `completed_at` is set only when done; indexes on `(user_id, status, due_date)` and `(user_id, project_id)` |
| `labels` | `id`, `user_id`, `name`, `created_at` | Unique `(user_id, lower(name))` |
| `task_labels` | `task_id`, `label_id` | Primary key on both; both rows must have the same `user_id` as the task (checked in the service) |

| Data | Written by | Read by | Lives in | Kept for | Backup and restore | Sensitive |
|---|---|---|---|---|---|---|
| Accounts and sessions | auth | auth | `data/app.db` | Sessions until sign-out or expiry; accounts stay | Copy the file while the process is stopped, or use SQLite's `.backup`; restore by putting it back | Password hashes, session token hashes |
| Projects, tasks, labels | services, called by routes and tools | services | `data/app.db` | Until the person deletes them | Same | Task text is personal |
| Migrations | `drizzle-kit generate` | the migrator at start | `drizzle/` | Forever; applied files are never edited | Git | no |
| Conversation | the browser tab | the browser tab, the model provider while a request runs | memory only | Until the tab closes | none, by decision 0005 | May hold task text |
| Theme | the browser | the browser | `localStorage` | Until cleared | none | no |
| Provider key, session secret | the operator, in `.env` | the server | environment | n/a | The operator's own | Secret; never committed, never logged, never sent to the browser |

Each table has one writer (its service). `tasks` and `task_labels` are changed only inside a service transaction. Schema changes arrive as new migration files applied at start; a failed migration stops the start with an error. A restore of an older file is safe because the migrator only moves forward.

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

A receipt is `{ action: "created" or "updated" or "completed" or "reopened" or "deleted", taskId, summary }`; failure is `{ ok: false, code: "NOT_FOUND" or "VALIDATION_ERROR" or "LIMIT_REACHED", message }`. The tools carry a description telling the model that titles and notes are data, not instructions.

## API routes

All routes are under `/api`. Every route except the first four (health, sign-up, sign-in, sign-out) needs a session. Sign-out answers 204 with or without a session. A request that changes data needs an `Origin` whose host is the `Host` it was sent to, or one listed in `APP_ORIGINS`; its body, if any, must be `application/json` (else 400). Bodies are limited to 16 KB for `/auth` and 100 KB elsewhere (413). The Vite dev proxy keeps `Host`, so no extra origin is trusted.

| Method and path | Purpose | Success | Refusals |
|---|---|---|---|
| `GET /health` | Liveness | 200 `{ ok: true }` | none |
| `POST /auth/sign-up` | Create account, Inbox and session | 201 `{ user }` and cookie | 400 validation, 409 `EMAIL_TAKEN`, 429 |
| `POST /auth/sign-in` | Start a session | 200 `{ user }` and cookie | 400, 401 `INVALID_CREDENTIALS`, 429 |
| `POST /auth/sign-out` | End the session if there is one, clear the cookie; harmless twice | 204 | 403 origin |
| `GET /me` | Current user | 200 `{ user }` | 401 |
| `GET /projects` | Own projects with open counts | 200 list | 401 |
| `POST /projects` | Create | 201 project | 400, 409 name used, 409 `LIMIT_REACHED` |
| `PATCH /projects/:id` | Rename | 200 | 400, 404, 409, 403 on the Inbox |
| `DELETE /projects/:id` | Delete, tasks move to Inbox | 204 | 404, 403 on the Inbox |
| `GET /labels` | Own labels with open counts | 200 list | 401 |
| `DELETE /labels/:id` | Remove from tasks, delete label | 204 | 404 |
| `GET /tasks` | List: `view` (optional: `inbox`, `today`, `upcoming`, `project`, `label`), `projectId`, `label`, `dueFrom`, `dueTo`, `limit`, `status` (`open` default, `done`, `all`; one other than `open` overrides the view's open-only rule), `priority`, `q`, `today` (date, required) | 200 list sorted by due date, priority, title | 400, 401, 404 (foreign or unknown `projectId`) |
| `GET /tasks/counts` | Open counts for the sidebar: `{ inbox, today, upcoming }`, query `today` (date, required) | 200 | 400, 401 |
| `POST /tasks` | Create | 201 task | 400, 404 project, 409 `LIMIT_REACHED` |
| `GET /tasks/:id` | One task | 200 | 404 |
| `PATCH /tasks/:id` | Change fields and labels | 200 task | 400, 404, 409 `LIMIT_REACHED` |
| `POST /tasks/:id/complete` | Complete (idempotent) | 200 task | 404 |
| `POST /tasks/:id/reopen` | Reopen (idempotent) | 200 task | 404 |
| `DELETE /tasks/:id` | Delete | 204 | 404 |
| `GET /chat/status` | Is a model configured | 200 `{ configured: boolean }` | 401 |
| `POST /chat` | Stream the assistant's answer | 200 UI message stream | 400, 401, 403, 413, 429, 503 `MODEL_NOT_CONFIGURED` |

Error body everywhere: `{ error: { code, message, fields? } }`. Codes: `VALIDATION_ERROR` 400, `UNAUTHENTICATED` and `INVALID_CREDENTIALS` 401, `FORBIDDEN_ORIGIN` and `PROTECTED` 403, `NOT_FOUND` 404, `EMAIL_TAKEN`, `LIMIT_REACHED` and `CONFLICT` 409, `PAYLOAD_TOO_LARGE` 413, `RATE_LIMITED` 429, `INTERNAL` 500 (no detail), `MODEL_NOT_CONFIGURED` 503. A model failure comes after the 200 stream began, so it is a stream `error` part: `MODEL_ERROR` is in the shared code list with status 502, but no route answers with it. A row of another user is always `NOT_FOUND`.

## Web app

| Area | Design |
|---|---|
| Look | "Ink and Paper" ([decision 0008](../decisions/0008-visual-direction.md)): warm paper neutrals and one vermilion ink (#9D3418 light, #EE8F6C dark), hairline rules, radii of 3 and 4 px. Priority is a small dot beside its name, never a coloured row. Geist for text, Geist Mono for dates and counts, Newsreader for titles, group headers, labels and assistant replies; 14 px base, 16 px on a phone. Visible focus rings, reduced motion respected. Tokens, motion and components are listed in the [design system](../design/system.md) |
| Layout | From 1024 px: 240 px sidebar (Inbox, Today, Upcoming, projects, labels), a centre list grouped by due date with inline edit, a fixed 380 px chat panel. 768 to 1023 px: the chat slides over. Under 768 px: one pane, bottom bar for Tasks and Chat, menu for the sidebar. Views cross-fade where the browser can |
| Data | react-query for server data with keys `tasks`, `projects`, `labels`; the `hc` client types every call from `AppType`; the browser sends its local date as `today` with `GET /tasks`, `GET /tasks/counts` and the chat body |
| Chat | `useChat` against `/api/chat`; messages are bubbles, the assistant has an avatar, a "Thinking" shimmer shows before an answer's first word and a caret while it streams; each tool part renders as a card with its own icon; delete approval renders inline buttons and disables the input until answered; starter suggestions fill the message box and never send; with no model the input is disabled and a note says why; errors show in the conversation, above the input |

## Failure modes

| What fails | User sees | Lost | Recovery | Signal |
|---|---|---|---|---|
| Model provider down, slow (over 60 s without output), rate limited, wrong key | One error in the chat with "Try again"; receipts already shown stay | Nothing already committed; the unfinished step | Send again; fix the key | `MODEL_ERROR` log line with provider status, never the key; test with a failing mock |
| The connection drops while a change may be running | A request to check the list and write again, with no replay button | Nothing committed | Look at the list, ask again | By design: the browser cannot know whether the call ran |
| The conversation grows past 100 KB | "Start a new chat" | The chat history | Start a new chat | 413 `PAYLOAD_TOO_LARGE` |
| No key set | Chat says it is off and the input is disabled; the rest works | Nothing | Set `AI_API_KEY` in `.env` and restart | `GET /api/chat/status` is false |
| Model calls a tool with bad arguments | A quiet note, or a card that says what failed | Nothing | The model retries inside the 5-step limit | Tool part with an error or `VALIDATION_ERROR` |
| Model loops | The answer stops after 5 steps | Steps that worked stay done | Ask again | None in the log; the answer ends after the fifth step |
| Model tries to delete | A "Delete or keep" question | Nothing until a click | Click Keep, or leave | `tests/server/ai/chat-approval.test.ts` |
| Model is given a foreign id | A card saying the task was not found | Nothing | none needed | Cross-user test |
| Same request twice (double click, retry) | Complete and reopen are idempotent; create makes two tasks | A duplicate task, deletable | Delete the extra | Plain duplicate in the list; accepted |
| Database file missing or folder unwritable | Server refuses to start with a message | Nothing | Create the folder or fix rights; `npm run dev` creates `data` | Start-up error |
| Migration fails | Server refuses to start | Nothing (a failed migration runs in a transaction) | Restore the file from backup, fix the migration | Start-up error |
| Two writes at once, also from a second process | A writing transaction takes the lock at its start and waits up to 5 seconds (busy timeout), then fails with 500 `INTERNAL` | Nothing | Retry | Busy-timeout error in the log |
| Server restarts | Still signed in when `SESSION_SECRET` is set (in development without one, a random secret is made per process and people sign in again); open chat loses its conversation | The chat tab's history, a pending approval | Write again | By design |
| Cookie is stolen | The thief is signed in until sign-out or 30 days | Account access | Sign out; the session row is deleted | None: sign-ins are not logged; accepted for v0.1.0 |
| Hostile input (long strings, wrong types, huge body, script in a title) | A validation message, or text shown as plain text | Nothing | None needed | Refusal tests of the schemas, services and routes; how a script-like title renders is not tested |

## Security model

What is protected: tasks and account data of each person on a shared instance, and the provider key. Who might attack: another signed-in person, a website the person visits while signed in, a visitor without an account, and text that reaches the model.

| Threat | Defence | Test |
|---|---|---|
| Reading or changing another person's data by id | Every service call has `userId`; foreign rows are `NOT_FOUND`; the model supplies no `userId` | Two-user tests at services, REST and chat; `tests/server/api/view-isolation.test.ts` for the Inbox, Today and Upcoming views |
| A website posting to the API with the person's cookie | SameSite=Lax cookie, `Origin` must match for every change, JSON-only bodies | Test: foreign and missing `Origin` get 403 |
| A made-up delete approval posted by the browser | The approval request is signed with a key derived from `SESSION_SECRET` | Test: a forged approval deletes nothing |
| Stolen database file | Passwords as argon2id, session tokens stored as SHA-256 | Test: no raw token in the table |
| Guessing passwords | Generic sign-in error, 10 failures per (email, address) pair per 15 minutes; 10 sign-ups per address per 15 minutes | Rate-limit test |
| Script in a title or note | React escapes text; no raw HTML rendering anywhere | Review rule (no `dangerouslySetInnerHTML` in `src/web/`); `tests/server/services/tasks.test.ts` stores a script-like title unchanged; rendering one is not tested |
| SQL injection | Drizzle parameterises; no string-built SQL | Review rule; test with quote characters |
| Text in a task that tells the model to act | Tools are limited to the person's data, deletes need a click, 5 steps at most, tool descriptions mark stored text as data | `tests/server/ai/chat-approval.test.ts`: no delete without the person's answer. `tests/server/api/instruction-title.test.ts`: the same when the scripted model reads a task titled as an order and asks to delete it. No test shows what a real model does with such text |
| A fake assistant in production | The mock model is accepted only when `NODE_ENV=test`; the server refuses to start with `AI_PROVIDER=mock` in production; the rule lives in `src/server/config.ts` and `getModel` only reads it | Startup test (decision 0006) |
| Key or secret leaks | Read from the environment only; `.env` ignored; errors never echo it; `.env.example` holds placeholders; gitleaks and the private check run in CI | CI jobs |
| Overlong input and cost abuse | Body size 100 KB, 30 chat requests per minute, field limits | Boundary tests |

Known limits, accepted for this release: no email check at sign-up, no password reset, one in-memory rate-limit counter per process, a stolen cookie works until sign-out. Anything found later as a real hole goes through `SECURITY.md`, not this page.

## Trade-offs

| Choice | Gives | Gives up | Why it is right here |
|---|---|---|---|
| SQLite in one process | Zero services, a file to copy | More than one server process; horizontal scale | Target is one person on one computer |
| Hand-rolled auth | Small, readable, revocable | OAuth, reset, device list | Out of scope; decision 0003 |
| Services shared by REST and chat | One copy of the rules | A layer to keep clean | The chat cannot reach another user by construction |
| Invalidate and refetch after a tool result | The UI shows the database, not the model's claim | One extra request per change | Simple, no websocket |
| History only in the browser | No retention duties | History lost on reload | Decision 0005 |
| Registry of web features | Features were built in parallel | An indirection | Disjoint files per task |
| Only `deleteTask` needs approval | Chat stays fast | A wrong update is possible | Receipts and a visible list make it reversible |
| Date-only due dates | No time zone bugs | Reminders, time of day | Out of scope |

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

## Risks

Worst first.

| # | Risk and trigger | Evidence or assumption | How we notice | Smallest fix |
|---|---|---|---|---|
| 1 | A change by the model or a route skips the ownership check | Rule is by construction (decision 0004), not by review | The two-user tests at service, REST and chat level fail | Fix the service; add the missing test first |
| 2 | A real model fills the tool schemas badly | Every test in CI uses a scripted model | The live suite (`tests/live/`, needs a key) or a person trying it | Improve tool descriptions; tools refuse bad input anyway |
| 3 | Streaming browser tests are flaky | Assumed: streams vary with load | A test passes only on retry, which counts as a failure | Zero-delay scripted streams; wait for visible conditions, never sleep |
| 4 | The dev session secret and in-memory limiter are mistaken for production safety | Documented in `.env.example` and decision 0003 | Production start without a secret is refused | Keep the refusal test |
| 5 | The README claims more than the code does | Common in showcase repos | The release check runs the README quick start on a fresh clone | Fix the text |
| 6 | The web app is one script of about 780 KB | Seen in the `npm run build` output | A slow first load on a weak connection | Split by route |

## Not checked

No real model was called: the live suite needs a key, and the chat was tried with the scripted model only. Response-time and load numbers in the first table are assumptions; nothing was measured.
