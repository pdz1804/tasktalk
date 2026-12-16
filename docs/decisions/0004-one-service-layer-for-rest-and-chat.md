---
id: 0004
title: One service layer for REST routes and chat tools
status: accepted
date: 2026-12-16
---

# One service layer for REST routes and chat tools

## Context

Tasks change in two ways: a person clicks in the web app (REST), and the assistant calls tools. If each path writes to the database in its own way, the rules (validation, ownership, completion time, the Inbox) drift apart, and the chat path becomes the place where an access check is forgotten. The model must never be trusted with an id.

## Options

| Option | Good | Bad |
|---|---|---|
| The chat tools call the REST API over HTTP | One set of rules | A network hop and a cookie dance inside one process; errors lose their type |
| The tools and the routes each query the database | Fast to write | Two copies of every rule; the most likely place for a data leak |
| Both call `src/server/services` (chosen) | One copy of every rule and every ownership check | The service functions must stay free of HTTP and AI types |

## Decision

All reads and writes of projects, tasks and labels go through functions in `src/server/services`. Every function takes `userId` as its first argument and puts it in every query (`WHERE user_id = ?`). A row that exists but belongs to another user is reported exactly as a row that does not exist (`NOT_FOUND`). The REST routes get `userId` from the session; the chat tools get it from a closure created per request, never from model output. Inputs are validated by the zod schemas in `src/shared`. The services take the database as an argument, so tests use an in-memory database.

## Consequences

Ownership is tested once, at the service level, with two users, and again through REST and chat. A new tool or route is a few lines. Services must not import Hono or the AI SDK (a lint rule checks it). If a rule needs request context (for example the browser's date), the route or tool passes it in as an argument.
