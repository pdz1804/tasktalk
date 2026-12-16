# TaskTalk

Chat with your tasks: an AI chatbot todo-list platform, built end to end with the [pdz harness](https://github.com/pdz1804/pdz-harness).

## What it is

TaskTalk is a todo list you talk to. You tell it what you need to do, and it adds, changes and finds tasks for you.

Status: **early setup**. The repo standard, hooks and CI are in place; the app itself is not built yet. This page is a placeholder and will be rewritten when the first version ships.

## Install

Planned: Node 24 (see `.nvmrc`), then `npm install`. Both arrive with the first app commit.

## Run

Planned: `npm run dev` starts the API on port 4310 and the web app on port 4311.

## Test

Planned: `npm run lint`, `npm run typecheck`, `npm test`, `npm run test:e2e`. Until then, `git config core.hooksPath .githooks` turns on the commit hooks.

## Stack

TypeScript, Vite and React, Hono, SQLite with Drizzle, Vercel AI SDK, vitest and Playwright.

## Contributing and security

See [CONTRIBUTING.md](CONTRIBUTING.md) and [SECURITY.md](SECURITY.md). Licensed under [MIT](LICENSE).

---

Phu Nguyen — HCMC, VN
