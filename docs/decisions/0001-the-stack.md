---
id: 0001
title: The stack
status: accepted
date: 2026-12-16
---

# The stack

## Context

TaskTalk is a todo list with a chat front: a person writes what they want and a model turns it into task changes. It must run on one computer with no external database, and a reader of the repo should see one language end to end.

## Decision

- TypeScript everywhere, in one npm package, on Node 24.
- Web: Vite and React, a single-page app.
- API: Hono.
- Storage: SQLite through Drizzle, with migrations in `drizzle/`.
- Chat: the Vercel AI SDK (v7), so the model provider can change without touching the task logic.
- Tests: vitest for unit and integration, Playwright for end-to-end.
- Folders: `src/server`, `src/web`, `src/shared`, `drizzle/`, `e2e/`, `tests/`.

## Consequences

One install and one type system cover both sides, and `src/shared/` holds the types they exchange. SQLite limits the app to a single server process, which is accepted for this scope. Changing the database or the framework means a new decision that replaces this one.
