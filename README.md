# TaskTalk

Chat with your tasks: a to-do list you can click or talk to, built end to end with the [pdz harness](https://github.com/pdz1804/pdz-harness).

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/assets/screenshots/desktop-dark.png">
  <img alt="Three panes: views and projects, the Inbox grouped by due date, and the assistant with receipts for what it did and a Delete or Keep question" src="docs/assets/screenshots/desktop-light.png" width="880">
</picture>

## What it is

- **A task list** with projects, labels, due dates and priorities; Inbox, Today and Upcoming views; search and filters; inline editing; quick add with explicit date, priority and project controls.
- **Details that fit the work.** A task holds up to 20 checklist items and can repeat daily, on weekdays, weekly on chosen days, monthly or every N days when completed. The row shows the checklist count and a repeat mark, and the Today header shows today's progress ring.
- **Changes in batches.** Select several tasks to complete, reopen, move, set priority, set or clear a due date, or delete them together. Drag a row onto a project or Today, with a mouse, touch or the keyboard, or use the Move menu.
- **Keyboard first.** Ctrl/Cmd+K opens a palette that navigates, runs actions and searches tasks. Shortcuts cover new task (`n`), search (`/`), views (`g` then `i`, `t` or `u`) and help (`?`).
- **An assistant** that acts through six typed tools and shows a receipt for every change. It asks before it deletes anything.
- **Your account and data.** Change your password, see and revoke live sessions, or delete your account after confirming your email and password. Export tasks, projects, labels and checklists as JSON or CSV, and import a JSON export back; the [export format](docs/data-export-format.md) describes every field and rule.
- **Private per account.** Every query is limited to the signed-in person, and the model never chooses whose data it touches.
- **Runs on your computer.** One Node process and one SQLite file. Without a model key everything works except the chat, which says so.
- Light and dark, keyboard friendly, and laid out for desktop, tablet and phone. The look, "Ink and Paper", is described in the [design system](docs/design/system.md). Requests recover from a slow answer: ordinary calls stop after 15 seconds with Try again, and writes check before offering to send again.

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
| `npm run user:reset-password -- --email <email>` | Prints a new password for that account in the terminal and ends all its sessions; local operator tooling against the app's database |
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

The task editor shows a repeat rule and checklist while the priority, due date, project and labels stay in one dialog. The command palette searches commands, projects, labels and tasks together.

| Checklist and repeat rules | Command palette |
|---|---|
| <picture><source media="(prefers-color-scheme: dark)" srcset="docs/assets/screenshots/task-dialog-dark.png"><img alt="The Edit task dialog over the Inbox, with a weekly repeat rule on Monday and a checklist item called Check the calendar" src="docs/assets/screenshots/task-dialog-light.png" width="420"></picture> | <picture><source media="(prefers-color-scheme: dark)" srcset="docs/assets/screenshots/palette-dark.png"><img alt="The command palette over the Inbox, listing a matching project and two tasks for the typed letters cl" src="docs/assets/screenshots/palette-light.png" width="420"></picture> |

Select mode changes several tasks from one toolbar, and the Today view shows a progress ring alongside the day's list.

| Select and bulk change | Today and its progress |
|---|---|
| <picture><source media="(prefers-color-scheme: dark)" srcset="docs/assets/screenshots/bulk-dark.png"><img alt="Select mode in the Inbox with two tasks ticked and a bulk actions toolbar showing 2 selected" src="docs/assets/screenshots/bulk-light.png" width="420"></picture> | <picture><source media="(prefers-color-scheme: dark)" srcset="docs/assets/screenshots/today-dark.png"><img alt="The Today view with its progress ring, the tasks due today and the assistant beside it" src="docs/assets/screenshots/today-light.png" width="420"></picture> |

Settings cover the account and its data: change the password, review and revoke live sessions, export everything as JSON or export tasks as CSV, and import a JSON export.

| Settings: password and sessions | Settings: export and import |
|---|---|
| <picture><source media="(prefers-color-scheme: dark)" srcset="docs/assets/screenshots/settings-account-dark.png"><img alt="Settings at tablet width with Change password, the current session and a Revoke button" src="docs/assets/screenshots/settings-account-light.png" width="420"></picture> | <picture><source media="(prefers-color-scheme: dark)" srcset="docs/assets/screenshots/settings-data-dark.png"><img alt="The Data section of Settings with Export JSON and Export CSV buttons and an Import file control" src="docs/assets/screenshots/settings-data-light.png" width="420"></picture> |

## Export and import

Settings exports a portable JSON file (format version 1) with your projects, labels, tasks, checklist items and repeat rules, or a CSV of your tasks for spreadsheets. Import accepts only JSON, up to 1 MiB: Inbox is matched to your existing Inbox, projects and labels are matched by name ignoring case, and tasks are added with fresh ids while keeping their state and timestamps. Row errors name the collection and row that needs fixing. Every field, the merge rules and the limits are in the [export and import format](docs/data-export-format.md).

## Architecture

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/assets/architecture-dark.svg">
  <img alt="The React app talks to one Node process (auth, REST routes, chat route, shared services, Drizzle), which keeps a SQLite file and calls an optional model provider" src="docs/assets/architecture-light.svg" width="880">
</picture>

Clicking and chatting go through the same services, so there is one copy of every rule and ownership check. Bulk actions and imports each run in one transaction, and every route checks ownership and the account limits. Routes, data flow, timeouts and failure modes are in the [architecture overview](docs/architecture/overview.md).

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

Stack: TypeScript, React and Vite, Tailwind CSS, Hono, SQLite with Drizzle, the Vercel AI SDK, zod, vitest and Playwright. The interfaces and contracts of this release are in the [flow spec](docs/specs/0003-tasktalk-v0-3-0-flow.md) and [decision 0009](docs/decisions/0009-flow-data-and-account-contracts.md).

## How it was built

This repo is a worked example of the [pdz harness](https://github.com/pdz1804/pdz-harness): skills and checks that take a request to a merged pull request. A [spec](docs/specs/0001-tasktalk-v0-1-0.md) came first, then the [architecture](docs/architecture/overview.md), the [test map](docs/architecture/tests.md), [decision records](docs/decisions/README.md) and a [plan](plans/v0.1.0/plan.md) cut into twelve tasks. The plan cut the tasks into six waves of at most three, each task with its own files; the chat panel was still being fixed while wave 5 was built. Every pull request was reviewed by a fresh agent and merged only when the merge gate found its checks green. Later cycles kept the same shape: a [redesign spec](docs/specs/0002-interface-redesign-v0-2-0.md) and its [plan](plans/v0.2.0/plan.md), then the [flow spec](docs/specs/0003-tasktalk-v0-3-0-flow.md) and its [plan](plans/v0.3.0/plan.md). Choices made on the way are in the [decision log](docs/decisions/log.md).

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/assets/how-it-was-built-dark.svg">
  <img alt="The stages from spec to release with the files each one left, and the six waves of tasks with their pull requests" src="docs/assets/how-it-was-built-light.svg" width="880">
</picture>

To use the same way of working in your own project, start at [pdz-harness](https://github.com/pdz1804/pdz-harness).

## Limits of this version

- **Account limits.** Up to 50 projects besides Inbox, 100 labels and 10,000 tasks. A task holds at most 5 labels and 20 checklist items; a bulk change covers up to 100 tasks.
- **Import.** JSON only, up to 1 MiB. A JSON export larger than that still downloads, with a warning that it must be split before importing. CSV is for spreadsheets and cannot be imported. Importing the same file twice adds its tasks again. The [export format](docs/data-export-format.md) explains matching and row errors.
- **Account recovery.** No email check or password reset by email, and no sharing between accounts. With access to the server's database, an operator can run `npm run user:reset-password -- --email <email>`; it prints a new password only in the terminal and ends all sessions for that account.
- **Assistant and browser.** The assistant does not yet manage checklists, repeat rules or bulk changes, and there are no time-of-day reminders. The chat history lives in the browser tab only. Ordinary requests time out after 15 seconds, and a chat message stops after 60 seconds of silence.
- **One process.** The rate limits are counted in memory, for a single server process.

## Contributing and security

See [CONTRIBUTING.md](CONTRIBUTING.md) and [SECURITY.md](SECURITY.md). Licensed under [MIT](LICENSE).
