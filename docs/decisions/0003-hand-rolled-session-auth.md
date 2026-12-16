---
id: 0003
title: Hand-rolled email and password auth with server-side sessions
status: accepted
date: 2026-12-16
---

# Hand-rolled email and password auth with server-side sessions

## Context

TaskTalk needs accounts so that one person's tasks are never shown to another, and so that the chat tools can be tied to a person. OAuth and password reset by email are out of scope for v0.1.0. The repo is public and meant to be read, so the whole mechanism should fit in a few hundred lines that a reader can check.

## Options

| Option | Good | Bad |
|---|---|---|
| An auth library (Better Auth, Lucia style kits) | Less code to write, more features | Its tables, routes and upgrade path become ours; hides the part a reviewer should see; extra dependency in a security-critical spot |
| Stateless signed tokens (JWT) | No session table | Cannot be revoked at sign-out; token theft lasts until expiry |
| Hand-rolled sessions, argon2id, hashed tokens (chosen) | Small, revocable, readable, a fixed set of tests can cover it | We own the mistakes; no OAuth or reset without more work |

## Decision

- Email and password only. Passwords are hashed with argon2id through @node-rs/argon2 2.2.2, which ships prebuilt binaries for Windows and Linux.
- A sign-in creates a random 32-byte token. The `sessions` table stores only its SHA-256, so a stolen database file holds no usable token. The cookie holds the token, signed with `SESSION_SECRET` through Hono's `setSignedCookie`: HttpOnly, SameSite=Lax, `Secure` in production, path `/`.
- Sessions last 30 days and slide: each use renews the expiry, at most once per hour to avoid a write on every request. Sign-out deletes the row.
- Every request that changes data must carry an `Origin` whose host equals the request's `Host` header or is listed in `APP_ORIGINS`; a missing or foreign one gets 403 (a custom Origin-guard middleware, not Hono's csrf middleware, which checks only form content types; it covers JSON bodies too). Sign-out is public and idempotent: it answers 204 with or without a session, still after the origin check.
- Sign-in failures are counted in memory, one counter per (email, address) pair, and sign-up attempts one counter per address; 10 in 15 minutes give 429. The address is the connection's remote address; forwarded headers are ignored, so behind a proxy all people share one address and the limit becomes per email in practice (accepted, and written in `.env.example`). The counter resets when the process restarts, which is accepted.
- Sign-in never says which part was wrong. Sign-up does say that an email is taken.
- In production the server refuses to start when `SESSION_SECRET` is missing or shorter than 32 characters. In development a random secret is made per process and a warning is printed, so sessions end on restart.

## Consequences

Owners must set `SESSION_SECRET` for any real deployment. Moving to OAuth later adds a column and a route and keeps the `sessions` table. We must keep a test for each refusal listed above. We would know this was wrong if a session survived sign-out or if one account's cookie opened another's data; both have a named test.
