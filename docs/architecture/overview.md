---
title: How TaskTalk fits together
updated: 2026-12-16
---

# How TaskTalk fits together

TaskTalk is a to-do list for one person at a time (projects, tasks, labels, due dates) that can be driven by clicking or by chatting with an assistant that calls typed tools. It is one Node process with a SQLite file and a React app; it is built for a person on one computer and for readers of a public repo. Spec: [0001](../specs/0001-tasktalk-v0-1-0.md). Decisions: [0001](../decisions/0001-the-stack.md) to [0007](../decisions/0007-ci-shape-and-end-to-end-job.md).

Status: the code is not written yet. Folders are written without a closing slash because `pdz repo-check` refuses a page that names a folder with a slash before it exists. The last task of the plan (README and diagrams) reconciles this page with the finished code.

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

Constraints that cannot change: TypeScript on Node 24, one npm package, SQLite, the Vercel AI SDK, intent decided by tool calls only, made-up data only, public repo.

## Parts

```text
 browser (React SPA)                        one Node process (Hono)                      files
+-----------------------------+   /api    +-----------------------------------+      +-------------+
| sidebar | task list | chat  | --------> | auth    REST routes   chat route  |      | data/app.db |
|  react-query     useChat    |  JSON +   |   \         |            |        |      +------^------+
+-----------------------------+  stream   |    +--> services (userId first) <--+             |
                                          |                |                   |      +------+------+
                                          |            drizzle ----------------+----> | SQLite file |
                                          |                          model (AI SDK) -> | provider API|
                                          +-----------------------------------+   (optional, outside)
```

| Part | Folder | Job | Owns | Depends on |
|---|---|---|---|---|
| Shared schemas | `src/shared` | zod 4 schemas and types for every request, response and tool input; date helpers | The contract between browser and server | zod only |
| Database | `src/server/db` | Drizzle table definitions, connection, migration runner | The schema and `drizzle` migrations | better-sqlite3, shared |
| Services | `src/server/services` | Every read and write of projects, tasks and labels, always with `userId` | Business rules and ownership checks | database, shared |
| Auth | `src/server/auth` | Hashing, sessions, cookie, origin check, rate limit, `requireUser` | Users and sessions tables' rules | database, shared |
| REST routes | `src/server/routes` | HTTP shape of projects, tasks, labels and `/api/me`; error mapping | The API route table below | services, auth, shared |
| AI | `src/server/ai` | Model factory, system prompt, tools, `/api/chat`, `/api/chat/status`, scripted mock model | Chat behaviour and the tool list | services, auth, AI SDK, shared |
| App wiring | `src/server/app.ts`, `src/server/index.ts` | Mounts all routes in one order, serves the built web app in production, runs migrations at start | The `AppType` the browser client imports | every server part |
| Web foundation | `src/web` (shell, theme, `components/ui`, `lib`) | Tokens, light and dark, primitives, the three-pane shell, `hc` client, react-query, router, feature registry | The look and the slots features plug into | shared, the `AppType` |
| Web features | `src/web/features/auth`, `tasks`, `editing`, `chat` | Sign-in and sign-up screens; views, list and filters; dialogs; the chat panel | Their screens | web foundation |
| Tests | `tests`, `e2e` | See the [test map](tests.md) | The proof | everything |

Dependencies point one way: `shared` imports nothing of the project; `services` import `db` and `shared` and never Hono or the AI SDK; `routes`, `auth` and `ai` import services; only `app.ts` imports all of them; `src/web` imports `shared` and the type `AppType` only, never server code at run time. A cycle between parts is a defect. A lint rule (`no-restricted-imports`, tested by a lint test) fails on a forbidden import.

Web features register themselves: the foundation loads every `src/web/features/*/index.ts` with `import.meta.glob` and each feature exports `routes`, `sidebar`, `overlays` or `chatPanel`. This is why four tasks can add screens without editing the router or the shell. The cost is an indirection a reader must learn once.

Boundaries crossed at run time:

| Boundary | What crosses | Format |
|---|---|---|
| Browser to server (trust line) | Requests with the signed session cookie. Everything in them is untrusted | JSON bodies validated by the shared zod schemas; chat as a JSON request, answered by a server-sent event stream (the AI SDK UI message stream) |
| Server to database | Parameterised queries from the services only | Drizzle, SQLite file in WAL mode |
| Server to model provider (third party) | The system prompt, the conversation, tool results | HTTPS to OpenAI or an OpenAI-compatible base URL; absent without a key |
| Model to tools | Tool names and arguments chosen by the model (untrusted input) | zod-validated; `userId` is never an argument |
| Browser to its own storage | Theme choice only (`localStorage`) | Plain string |

## Main flow

Request path for clicking (REST):

1. The web app calls a typed `hc` client function. The browser sends the cookie.
2. `app.ts` runs the origin check for a change, then `requireUser` turns the cookie into `userId` (one indexed lookup of the token's SHA-256, then a sliding expiry update).
3. The route validates the body or query with the shared schema and calls one service function with `userId` first.
4. The service runs one query set in one transaction when it changes more than one row, and returns plain objects.
5. The route returns JSON, or `{ error: { code, message, fields? } }` with the status from the table in "API routes". The caller waits for the whole sequence; it is a few queries, expected well under the 100 ms need.

Chat tool path:

1. The person writes a message. `useChat` posts all messages, the browser's local date and nothing else to `POST /api/chat`.
2. The route checks session, origin, body size (100 KB), the per-account rate limit (30 per minute) and that a model is configured (else 503 `MODEL_NOT_CONFIGURED`).
3. It builds the system prompt (rules, today's date, project names) and the six tools, bound to this request's `userId`, and calls `streamText` with `stopWhen: isStepCount(5)`.
4. The model streams text and tool calls. For each call the SDK validates the arguments against the tool's zod schema; an invalid call returns an error to the model, which may retry inside the step limit.
5. A tool runs its service call and returns a value: `{ ok: true, ... , receipt }` or `{ ok: false, code }`. `deleteTask` is not run: the stream pauses with an approval request that the browser shows as "Delete" and "Keep"; the next request carries the person's answer, and only a "Delete" answer runs the tool.
6. The route returns the stream with `toUIMessageStreamResponse()`. The browser renders text as it arrives and each tool result as a receipt. The caller waits for tokens, not for the whole answer.

Live-update path (no websocket, no polling):

1. When a tool result with `ok: true` and a `receipt` reaches the browser inside the stream, the chat feature calls the foundation's `invalidateAll` (it refreshes tasks, projects, labels and `/tasks/counts`), and stores the receipt's task id in the highlight store of the web foundation.
2. react-query refetches the visible list through the normal REST path, so the list shows exactly what the database holds, not what the model said.
3. The row with the stored id scrolls into view and is highlighted for 2 seconds. Clicking a receipt sets the same id.

## Data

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
| Accounts and sessions | auth | auth | `data/app.db` | Until sign-out, expiry, or never for accounts | Copy the file while the process is stopped, or use SQLite's `.backup`; restore by putting it back | Password hashes, session token hashes |
| Projects, tasks, labels | services, called by routes and tools | services | `data/app.db` | Until the person deletes them | Same | Task text is personal |
| Migrations | `drizzle-kit generate` | the migrator at start | `drizzle` | Forever; applied files are never edited | Git | no |
| Conversation | the browser tab | the browser tab, the model provider while a request runs | memory only | Until the tab closes | none, by decision 0005 | May hold task text |
| Theme | the browser | the browser | `localStorage` | Until cleared | none | no |
| Provider key, session secret | the operator, in `.env` | the server | environment | n/a | The operator's own | Secret; never committed, never logged, never sent to the browser |

Each table has one writer (its service). `tasks` and `task_labels` are changed only inside a service transaction. Schema changes arrive as new migration files applied at start; a failed migration stops the start with an error. A restore of an older file is safe because the migrator only moves forward.

## Chat tools

Defined with the AI SDK `tool()` helper and zod 4 `inputSchema`. `userId` and `today` come from the request, never from the model. Shapes at a glance (`?` is optional, `date` is `YYYY-MM-DD`):

| Tool | Input | Output | Approval |
|---|---|---|---|
| `listProjects` | `{}` | `{ ok, projects: [{ id, name, openCount }] }` | no |
| `listTasks` | `{ projectId?: string, label?: string, status?: "open" or "done" or "all" (default open), priority?: "low" or "medium" or "high" or "urgent", dueFrom?: date, dueTo?: date, search?: string max 100, limit?: int 1 to 50 (default 20) }` | `{ ok, tasks: [{ id, title, dueDate, priority, status, project, labels }] }` | no |
| `createTask` | `{ title: string 1 to 200, notes?: string max 2000, dueDate?: date, priority?: enum (default medium), projectId?: string (default Inbox), labels?: string[] max 5, each 1 to 30 }` | `{ ok, task, receipt }` | no |
| `updateTask` | `{ id: string, title?, notes?: string or null, dueDate?: date or null, priority?, projectId?, labels?: string[] }` with at least one field besides `id` | `{ ok, task, receipt }` | no |
| `completeTask` | `{ id: string, done?: boolean (default true) }` | `{ ok, task, receipt }` | no |
| `deleteTask` | `{ id: string }` | `{ ok, receipt }` | yes (`needsApproval`) |

A receipt is `{ action: "created" or "updated" or "completed" or "reopened" or "deleted", taskId, summary }`; failure is `{ ok: false, code: "NOT_FOUND" or "VALIDATION_ERROR" or "LIMIT_REACHED", message }`. The tools carry a description telling the model that titles and notes are data, not instructions.

## API routes

All routes are under `/api`. Every route except the first four (health, sign-up, sign-in, sign-out) needs a session. Sign-out answers 204 with or without a session.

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
| `GET /tasks` | List: `view` (`inbox`, `today`, `upcoming`, `project`, `label`), `projectId`, `label`, `status` (`open` default, `done`, `all`; one other than `open` overrides the view's open-only rule), `priority`, `q`, `today` (date, required) | 200 list sorted by due date, priority, title | 400, 401, 404 (foreign or unknown `projectId`) |
| `GET /tasks/counts` | Open counts for the sidebar: `{ inbox, today, upcoming }`, query `today` (date, required) | 200 | 400, 401 |
| `POST /tasks` | Create | 201 task | 400, 404 project, 409 `LIMIT_REACHED` |
| `GET /tasks/:id` | One task | 200 | 404 |
| `PATCH /tasks/:id` | Change fields and labels | 200 task | 400, 404, 409 `LIMIT_REACHED` |
| `POST /tasks/:id/complete` | Complete (idempotent) | 200 task | 404 |
| `POST /tasks/:id/reopen` | Reopen (idempotent) | 200 task | 404 |
| `DELETE /tasks/:id` | Delete | 204 | 404 |
| `GET /chat/status` | Is a model configured | 200 `{ configured: boolean }` | 401 |
| `POST /chat` | Stream the assistant's answer | 200 UI message stream | 400, 401, 403, 413, 429, 503 `MODEL_NOT_CONFIGURED`, 502 `MODEL_ERROR` |

Error body everywhere: `{ error: { code, message, fields? } }`. Codes: `VALIDATION_ERROR` 400, `UNAUTHENTICATED` and `INVALID_CREDENTIALS` 401, `FORBIDDEN_ORIGIN` and `PROTECTED` 403, `NOT_FOUND` 404, `EMAIL_TAKEN`, `LIMIT_REACHED` and `CONFLICT` 409, `PAYLOAD_TOO_LARGE` 413, `RATE_LIMITED` 429, `INTERNAL` 500 (no detail), `MODEL_ERROR` 502, `MODEL_NOT_CONFIGURED` 503. A row of another user is always `NOT_FOUND`.

## Web app

| Area | Design |
|---|---|
| Look | Calm, focused workspace, decision log row of 2026-12-16: warm stone neutrals (stone-50 and stone-900 backgrounds, stone-200 and stone-800 hairlines), one accent of ink-teal (#0F766E light, #2DD4BF dark) used only for focus, selection and the primary button. Priority is a small muted dot (urgent rust, high amber, medium slate, low none), never a coloured row. Geist Variable for text, Geist Mono for dates and counts, 14 and 16 px base. Visible focus rings, AA contrast, reduced motion respected |
| Layout | From 1024 px: 240 px sidebar (Inbox, Today, Upcoming, projects, labels), a centre list grouped by due date with inline edit, a fixed 380 px chat panel. 768 to 1023 px: the chat slides over. Under 768 px: one pane, bottom bar for Tasks and Chat, menu for the sidebar |
| Data | react-query for server data with keys `tasks`, `projects`, `labels`; the `hc` client types every call from `AppType`; the browser sends its local date with `GET /tasks` and chat |
| Chat | `useChat` against `/api/chat`; each tool part renders as a compact receipt; delete approval renders inline buttons; no-model and error states replace the input area |

## Failure modes

| What fails | User sees | Lost | Recovery | Signal |
|---|---|---|---|---|
| Model provider down, slow (over 60 s), rate limited, wrong key | One error in the chat with "Try again" | Nothing already committed; the unfinished step | Send again; fix the key | `MODEL_ERROR` log line with provider status, never the key; test with a failing mock |
| No key set | Chat says it is off and the input is disabled; the rest works | Nothing | Set `AI_API_KEY` in `.env` and restart | `GET /api/chat/status` is false |
| Model calls a tool with bad arguments | Nothing visible, or a receipt "Could not ..." | Nothing | The model retries inside the 5-step limit | Receipt with `VALIDATION_ERROR` |
| Model loops | The answer stops after 5 steps | Steps that worked stay done | Ask again | Step count in the log |
| Model tries to delete | A "Delete or keep" question | Nothing until a click | Click Keep, or leave | Test: no delete without approval |
| Model is given a foreign id | A receipt "Could not find that task" | Nothing | none needed | Cross-user test |
| Same request twice (double click, retry) | Complete and reopen are idempotent; create makes two tasks | A duplicate task, deletable | Delete the extra | Plain duplicate in the list; accepted |
| Database file missing or folder unwritable | Server refuses to start with a message | Nothing | Create the folder or fix rights; `npm run dev` creates `data` | Start-up error |
| Migration fails | Server refuses to start | Nothing (a failed migration runs in a transaction) | Restore the file from backup, fix the migration | Start-up error |
| Two writes at once | The second waits up to 5 seconds (busy timeout), then fails with 500 `INTERNAL` | Nothing | Retry | Busy-timeout error in the log |
| Server restarts | Still signed in when `SESSION_SECRET` is set (in development without one, a random secret is made per process and people sign in again); open chat loses its conversation | The chat tab's history, a pending approval | Write again | By design |
| Cookie is stolen | The thief is signed in until sign-out or 30 days | Account access | Sign out; the session row is deleted | none beyond the log of sign-ins; accepted for v0.1.0 |
| Hostile input (long strings, wrong types, huge body, script in a title) | A validation message, or text shown as plain text | Nothing | None needed | Refusal tests in the [test map](tests.md) |

## Security model

What is protected: tasks and account data of each person on a shared instance, and the provider key. Who might attack: another signed-in person, a website the person visits while signed in, a visitor without an account, and text that reaches the model.

| Threat | Defence | Test |
|---|---|---|
| Reading or changing another person's data by id | Every service call has `userId`; foreign rows are `NOT_FOUND`; the model supplies no `userId` | Two-user tests at services, REST and chat |
| A website posting to the API with the person's cookie | SameSite=Lax cookie, `Origin` must match for every change, JSON-only bodies | Test: foreign and missing `Origin` get 403 |
| Stolen database file | Passwords as argon2id, session tokens stored as SHA-256 | Test: no raw token in the table |
| Guessing passwords | Generic sign-in error, 10 failures per (email, address) pair per 15 minutes | Rate-limit test |
| Script in a title or note | React escapes text; no raw HTML rendering anywhere | End-to-end test with a script-like title |
| SQL injection | Drizzle parameterises; no string-built SQL | Review rule; test with quote characters |
| Text in a task that tells the model to act | Tools are limited to the person's data, deletes need a click, 5 steps at most, tool descriptions mark stored text as data | Test: a task titled with an instruction does not delete |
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
| Registry of web features | Four tasks can build in parallel | An indirection | Disjoint files per task |
| Only `deleteTask` needs approval | Chat stays fast | A wrong update is possible | Receipts and a visible list make it reversible |
| Date-only due dates | No time zone bugs | Reminders, time of day | Out of scope |

## Diagrams to draw

The README task draws these as hand-placed SVG, each in a light and a dark version in a `<picture>` element, 840 to 930 px wide, saved under `docs/assets`, and checks both renders for text outside the canvas, overlap, and lines through text. Until then the text block in "Parts" stands in.

| Diagram | What it must show |
|---|---|
| System architecture | Three columns of boxes. Left: the browser with sidebar, task list and chat panel, and the react-query cache between list and `hc` client. Middle: the Hono process with auth middleware, REST routes, chat route, the services box shared by both routes (drawn once, with two arrows into it), and Drizzle. Right: the SQLite file, and, drawn outside the process border with a dashed line, the model provider, labelled "optional". Trust line drawn between browser and server. Arrow labels: "JSON", "event stream", "SQL" |
| Chat tool path | A sequence in 7 steps from left to right: person, chat panel, `POST /api/chat`, model, tool, service, database. Show the loop of at most 5 steps, the stop at `deleteTask` with the "Delete or keep" question going back to the person, and the receipt returning in the stream |
| Live-update path | Receipt arrives in the stream, then invalidate, then GET /tasks, then list renders, then row highlight for 2 seconds. Mark the database as the source of what the list shows |
| How the repo was built | A pipeline of the pdz stages: spec, architecture, test map, plan, tickets, cook in waves of at most 3 tasks, review, merge gate, ship. For each stage the file it produced (`docs/specs`, `docs/architecture`, `plans`, issues, pull requests, `docs/releases`). Waves of the actual plan drawn as three lanes |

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

Worst first. Evidence is an assumption until code exists.

| # | Risk and trigger | Evidence or assumption | How we notice | Smallest fix |
|---|---|---|---|---|
| 1 | Brand-new majors (Vite 8, react-router 8, ai 7, TypeScript 6, vitest 5, jsdom 31) clash on peer ranges or differ from the names used in docs and decisions (`isStepCount`, `MockLanguageModelV4`, `needsApproval`) | Versions were read from the registry on 2026-12-16; their APIs were not exercised | `npm install` warns or fails; `typecheck` fails in the scaffold or chat task | The scaffold task proves install, typecheck and a smoke test on both systems first; the chat task reads the installed type definitions before writing code; pin down to the last working version and log it |
| 2 | A native module (better-sqlite3 13, @node-rs/argon2) has no prebuilt binary for Node 24 on windows-latest, or fails to build | Assumed from earlier majors | The `unit` job on windows-latest fails at install | Use the version the registry's prebuilt list supports; if none exists, write a decision that replaces the Windows target |
| 3 | A change by the model or a route skips the ownership check | Rule is by construction (decision 0004), not by review | The two-user tests at all three levels fail; the import-list test fails | Fix the service; add the missing test first |
| 4 | Streaming end-to-end tests are flaky | Assumed: streams with real timers vary | A test passes on retry; the runner treats a retry-pass as a failure | Scripted mock streams with zero delay; wait for visible conditions, never sleep |
| 5 | The feature registry in the web foundation is wrong, which blocks all three feature tasks of the same wave | The pattern is not yet built | The foundation task's registry test, and a typecheck of a test-only fake feature | Fix in the foundation task before the wave starts |
| 6 | The dev session secret and in-memory limiter are mistaken for production safety | Documented in `.env.example` and decision 0003 | Production start without a secret is refused | Keep the refusal test |
| 7 | The README claims more than the code does (screenshots, diagrams, quick start) | Common in showcase repos | The release check runs the README quick start on a fresh clone | Fix text, not code |

## Not checked

No code exists, so every statement about code is a design statement. The API names of the AI SDK 7 line, the exact Drizzle migrator call, the behaviour of better-sqlite3 13 in WAL mode and of the Hono csrf middleware were not read in the installed packages. Response-time and load numbers are assumptions; nothing was measured. The accessibility result of the colour choices was not calculated. These are checked by the tasks named in the plan.
