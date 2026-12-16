---
id: 0005
title: Chat by typed tool calls, approval before delete, history only in the browser
status: accepted
date: 2026-12-16
---

# Chat by typed tool calls, approval before delete, history only in the browser

## Context

The assistant must change tasks, but it is a model: it can misread, be talked into things by text stored in a task, or loop. The owner also requires that the model decides intent through tool calls, never through matching words in the message.

## Options

| Option | Good | Bad |
|---|---|---|
| Parse the reply text or the message with patterns | No tool plumbing | Forbidden by the constraint; breaks on any rewording |
| One generic "run a command" tool | Few tools | The model can do anything; no per-tool approval; untyped |
| A small set of typed tools with zod input schemas (chosen) | Each action is checkable, testable and approvable | More schema code |
| Save the conversation on the server | Survives reload | Retention and deletion rules, a new table, more privacy surface |

## Decision

- `POST /api/chat` uses `streamText` with typed `tool()` definitions, `stopWhen: isStepCount(5)`, and returns `toUIMessageStreamResponse()`.
- Tools: `listProjects`, `listTasks`, `createTask`, `updateTask`, `completeTask`, `deleteTask`. Their inputs are zod 4 schemas, listed in the architecture overview. Every mutating tool returns a receipt (action, task id, a one-line summary) so the web app can show it and highlight the row. A failed lookup returns `{ ok: false, code }` as a value, not a thrown error, so the model can explain it.
- Only `deleteTask` has `needsApproval: true`. The server never runs it until the user's approval response arrives in a later request. Updates, completions and creations run at once because the receipt makes them visible and an update can be undone by another message.
- The system prompt carries the browser's date and the list of the person's project names so the model can turn "Friday" into a date. Text from tasks comes back to the model only as tool output and is described to the model as data, not instructions.
- The conversation lives in the browser tab. Each request sends the messages; nothing is saved. At most 30 chat requests per minute per account, and a request body above 100 KB is refused.

## Consequences

A prompt injection through a task title can at worst create or edit tasks of that same person, which a receipt shows, and cannot delete without a click or reach another person's data (decision 0004). A reload loses a pending approval and deletes nothing. Adding a tool means a schema, a service call, a receipt and tests with the mock model. We would know this was wrong if a delete ran without an approval response; there is a named test for it.
