---
id: 0002
title: Stack details, ports and data model
status: accepted
date: 2026-12-16
---

# Stack details, ports and data model

Refines [0001](0001-the-stack.md); it does not replace it. 0001 names the stack, this record pins what an implementer needs: versions, ports, the data model and the layout. Decided by the decider, versions checked against the npm registry on 2026-12-16.

## Context

Twelve tasks write code in parallel. If each picks its own versions, folders and table shapes, they collide. One task (the scaffold) must be able to install every dependency up front so that later tasks never edit `package.json` at the same time.

## Options

| Option | Good | Bad |
|---|---|---|
| Next.js full-stack | One framework, one server | Hides the API boundary the chat tools and the REST routes share; heavier for a showcase of boundaries |
| Vite and React SPA with a separate Hono API (chosen) | Clear client and server boundary, typed client from the Hono app type, one Node process in production | Two dev servers, a proxy in development |
| npm workspaces | Strict package boundaries | More config, more files shared between tasks, no gain at this size |
| Postgres | Real concurrency | An external service, against "one computer, one process" |

## Decision

| Area | Choice |
|---|---|
| Layout | One npm package, no workspaces. `src/server`, `src/web`, `src/shared` (zod 4 schemas and types, imported by both sides), `drizzle/` (generated SQL migrations), `e2e/`, `tests/` |
| Runtime | Node 24 (`.nvmrc`), `engines` >= 22.12. CI on ubuntu-latest and windows-latest, Node 24 |
| Language | TypeScript ~6.0.3. Not 7: typescript-eslint's peer range stops below 6.1 |
| Web | Vite 8, React 19, react-router 8.5.4 in library mode, @tanstack/react-query 5.108.7, lucide-react |
| API | Hono 5 on @hono/node-server 2. The web app uses the Hono `hc` typed client. In production one Node process serves the API and the built app |
| Storage | SQLite through better-sqlite3 13.2.0, drizzle-orm 0.45.4, drizzle-kit 0.31.11. The generated SQL in `drizzle/` is committed and applied at start by the Drizzle migrator. The file is `data/app.db` (ignored by git). Tests use `:memory:` or a temporary file |
| AI | ai 7.1.7, @ai-sdk/react 4.0.203 (useChat), @ai-sdk/openai 4.0.136, @ai-sdk/openai-compatible 3.0.106 |
| Styling | Tailwind CSS 4.3.5 through @tailwindcss/vite; shadcn-style components copied into the repo on radix-ui 1.8.4 (Dialog, DropdownMenu, Select, Popover, Checkbox); Geist Variable and Geist Mono through @fontsource-variable/geist 5.3.1 |
| Tests | vitest 5.1.2 with two projects (server in node; web in jsdom 31 with @testing-library/react 16); @playwright/test 1.66 on Chromium only; @axe-core/playwright 4.14 |
| Environment | `AI_API_KEY`, `AI_MODEL` (default gpt-4.1-mini), `AI_BASE_URL` (optional, then `createOpenAICompatible`, else `createOpenAI`), `AI_PROVIDER` (only `mock`, see 0006), `SESSION_SECRET`, `PORT`, `DATABASE_PATH` (default `data/app.db`), `APP_ORIGINS` (optional comma list of extra allowed origins, for a deployment behind a proxy). All documented in `.env.example` |
| Ports | API 4310; Vite dev server 4311 with a proxy of `/api` to 4310; Playwright 4312 (scripted model, fresh `data/e2e.db`) and 4313 (no model, fresh `data/e2e-nomodel.db`); the README screenshot script uses 4314 with `data/screenshots.db` |
| Scripts | `dev` (concurrently, API under tsx watch), `build`, `start`, `db:generate`, `db:migrate`, `db:seed`, `test`, `test:e2e`, `typecheck`, `lint`, `format`. `db:seed` runs `src/server/seed.ts` |
| Data model | `users`, `sessions`, `projects`, `tasks`, `labels`, `task_labels` (columns in the architecture overview). Every user gets an "Inbox" project at sign-up. A project is a flat list, with no nesting. A task has a title, notes, a due date (`YYYY-MM-DD`), a priority (low, medium, high, urgent), a status (open, done) and `completedAt`. Chat history is not stored |

Every dependency version above is pinned exactly in `package.json`. Tooling this record does not name (eslint, prettier, typescript-eslint, tsx, concurrently, zod, @vitejs/plugin-react, jsdom helpers) is pinned exactly by the scaffold task after `npm view`.

## Consequences

One install and one type system cover both sides. `src/shared` may import nothing from `src/server` or `src/web`, and the two apps never import each other, except that `src/web` imports the type `AppType` from `src/server/app.ts`. SQLite and an in-memory rate limit limit the app to one process. Several of these are brand-new majors, so the first risk of the plan is peer-range or API drift at install time; the scaffold task proves a clean install, typecheck and test run on both operating systems before anything else starts. Changing any row means a new decision that replaces this one.
