# TaskTalk

Chat with your tasks: a to-do list you can click or talk to, built end to end with the [pdz harness](https://github.com/pdz1804/pdz-harness).

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/assets/screenshots/desktop-dark.png">
  <img alt="Three panes: views and projects, the Inbox grouped by due date, and the assistant with receipts for what it did and a Delete or Keep question" src="docs/assets/screenshots/desktop-light.png" width="880">
</picture>

## What it is

- **A task list** with projects, labels, due dates and priorities; Inbox, Today and Upcoming views; search and filters; inline editing.
- **An assistant** that acts through six typed tools and shows a receipt for every change. It asks before it deletes anything.
- **Private per account.** Every query is limited to the signed-in person, and the model never chooses whose data it touches.
- **Runs on your computer.** One Node process and one SQLite file. Without a model key everything works except the chat, which says so.
- Light and dark, keyboard friendly, and laid out for desktop, tablet and phone. The look, "Ink and Paper", is described in the [design system](docs/design/system.md).

## Quick start

You need [Node.js](https://nodejs.org) 24.15 or later (or 22.22.2 or later in the 22 line) and Git. No account and no key.

```sh
git clone https://github.com/pdz1804/tasktalk.git
cd tasktalk
npm install
npm run db:seed
npm run dev
```

Open <http://localhost:4311> and sign in with the demo account, or create your own.

| Email | Password |
|---|---|
| `sam.demo@example.com` | `tasktalk-demo-pass` |

`npm run db:seed` adds that account with made-up projects and tasks. `npm run dev` runs the API on port 4310 and the web app on port 4311; both must be free. Without a `.env` file the server warns that it made a random session secret, so you sign in again after a restart.

To run the built app on one port instead: `npm run build`, then `npm start`, then open <http://localhost:4310>.

## Turn on the assistant

Copy `.env.example` to `.env`, set the key and restart the server.

```ini
AI_API_KEY=your-key
# Optional: the model name, gpt-4.1-mini by default
AI_MODEL=
# Optional: the base URL of an OpenAI-compatible provider
AI_BASE_URL=
# Recommended: 32 characters or more, so sign-ins survive a restart
SESSION_SECRET=
```

With a key, your messages, your project names and the task details the assistant looks up are sent to that provider, and you pay it for the calls. The key is read from the environment only; it never reaches the browser and `.env` is not committed.

## Commands

| Command | What it does |
|---|---|
| `npm run dev` | API and web app with reload |
| `npm run build` | Builds the web app into `dist/` |
| `npm start` | Serves the API and the built web app on port 4310 (`PORT` changes it) |
| `npm run db:seed` | Adds the demo account and data |
| `npm run db:generate` | Writes a new migration after a schema change |
| `npm run lint` / `npm run format` | ESLint and Prettier check / rewrite |
| `npm run screenshots` | Retakes the pictures on this page (port 4314, its own database) |

## Test

| Command | What it does |
|---|---|
| `npm run typecheck` | TypeScript |
| `npm test` | Unit, component and integration tests; the model is a scripted stand-in |
| `npm run test:e2e` | Browser journeys with Playwright; run `npx playwright install chromium` once first |

What each test proves is in the [test map](docs/architecture/tests.md).

## Screenshots

Made by `npm run screenshots` from the running app at 1280, 768 and 360 px, in light and dark (the page shows the set that matches your theme), with made-up data. The assistant's replies come from the scripted test model, which plays fixed steps and does not read the words, so no key is needed and no real model was run; the tools and the database behind them are the real ones. With a model configured, an empty chat also offers starter suggestions: choosing one fills the message box, and you send it yourself.

| Phone: tasks | Phone: chat |
|---|---|
| <picture><source media="(prefers-color-scheme: dark)" srcset="docs/assets/screenshots/phone-tasks-dark.png"><img alt="The Inbox on a phone, grouped by due date, with a bottom bar for Tasks and Chat" src="docs/assets/screenshots/phone-tasks-light.png" width="300"></picture> | <picture><source media="(prefers-color-scheme: dark)" srcset="docs/assets/screenshots/phone-chat-dark.png"><img alt="The chat on a phone with receipts and the Delete or Keep question" src="docs/assets/screenshots/phone-chat-light.png" width="300"></picture> |

Tablet: the chat slides over the sidebar and the list.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/assets/screenshots/tablet-dark.png">
  <img alt="The assistant open as a panel over the dimmed sidebar and task list on a tablet" src="docs/assets/screenshots/tablet-light.png" width="640">
</picture>

## Architecture

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/assets/architecture-dark.svg">
  <img alt="The React app talks to one Node process (auth, REST routes, chat route, shared services, Drizzle), which keeps a SQLite file and calls an optional model provider" src="docs/assets/architecture-light.svg" width="880">
</picture>

Clicking and chatting go through the same services, so there is one copy of every rule and ownership check.

**A chat message.** The model only asks for tools; the server runs them, at most five steps per message, and holds a delete until you answer.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/assets/chat-tool-path-dark.svg">
  <img alt="A message goes from the person through the chat route, the model, a tool and a service to the database; a delete stops for the answer Delete or Keep" src="docs/assets/chat-tool-path-light.svg" width="880">
</picture>

**Live update.** The list never trusts the model's words: after a receipt it reads the database again.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/assets/live-update-dark.svg">
  <img alt="A receipt invalidates the cached lists, the app fetches them again from the database and highlights the changed row" src="docs/assets/live-update-light.svg" width="880">
</picture>

Stack: TypeScript, React and Vite, Tailwind CSS, Hono, SQLite with Drizzle, the Vercel AI SDK, zod, vitest and Playwright. Details, API routes and the threat list are in the [architecture overview](docs/architecture/overview.md).

## How it was built

This repo is a worked example of the [pdz harness](https://github.com/pdz1804/pdz-harness): skills and checks that take a request to a merged pull request. A [spec](docs/specs/0001-tasktalk-v0-1-0.md) came first, then the [architecture](docs/architecture/overview.md), the [test map](docs/architecture/tests.md), [decision records](docs/decisions/README.md) and a [plan](plans/v0.1.0/plan.md) cut into twelve tasks. The plan cut the tasks into six waves of at most three, each task with its own files; the chat panel was still being fixed while wave 5 was built. Every pull request was reviewed by a fresh agent and merged only when the merge gate found its checks green. Choices made on the way are in the [decision log](docs/decisions/log.md).

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/assets/how-it-was-built-dark.svg">
  <img alt="The stages from spec to release with the files each one left, and the six waves of tasks with their pull requests" src="docs/assets/how-it-was-built-light.svg" width="880">
</picture>

To use the same way of working in your own project, start at [pdz-harness](https://github.com/pdz1804/pdz-harness).

## Limits of this version

No password reset or email check, no reminders or recurring tasks, no sharing between accounts. The chat history lives in the browser tab only. The rate limits are counted in memory, for one server process.

## Contributing and security

See [CONTRIBUTING.md](CONTRIBUTING.md) and [SECURITY.md](SECURITY.md). Licensed under [MIT](LICENSE).

---

Phu Nguyen — HCMC, VN
