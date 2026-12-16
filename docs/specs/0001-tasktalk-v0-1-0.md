---
id: 0001
title: TaskTalk v0.1.0
status: done
version: 1.1
created: 2026-12-16
updated: 2026-12-17
target_release: v0.1.0
---

# TaskTalk v0.1.0

## Problem

People keep their to-dos in apps where every change is a form: open the task, find the field, pick a date, save. Adding five tasks, moving two of them to Friday and finishing one takes a dozen clicks, so people stop keeping the list up to date and it stops being trusted. A chat box that understands "move the rent task to Friday and mark the laundry done" removes most of that work, but only if it never changes the wrong task, never deletes anything without asking, and the normal list stays fully usable when the chat is unavailable. TaskTalk gives both: a plain, fast task list and an assistant that drives the same list by conversation.

## Who it is for

| Who | What they need |
|---|---|
| A person who keeps a personal to-do list (the user) | Capture tasks quickly, see what is due today and soon, finish them, and trust that nobody else sees their list |
| A person without a model key, for example a reviewer who clones the repo | Start the app with one command, look around with made-up data, and see clearly that chat is off, not broken |
| An owner with a model key | Turn the assistant on by setting one environment variable, and see which task each chat action changed |
| A reader of this public repo | See a product built end to end with the pdz harness, with a spec, decisions, a test map and a plan to check the code against |

## User stories

Words used below: a **view** is a list of tasks chosen by the sidebar (Inbox, Today, Upcoming, a project or a label). A **receipt** is the small card the chat shows for every action the assistant took. "Refused" always means: an error message the person can read, and nothing was changed.

| # | As a user I want to | Done when |
|---|---|---|
| 1 | Sign up with an email and a password | A valid email and a password of 8 to 128 characters create the account, an "Inbox" project, and a session, and the person lands on the empty Inbox. An invalid email, a short or long password, or an email already in use is refused with a message next to the field, and no account or session is created. Email matching ignores letter case. |
| 2 | Sign in, sign out, and stay signed in | A correct email and password open the app. A wrong password and an unknown email give the same message ("Incorrect email or password"). After 10 failed attempts for one email from one address within 15 minutes (and after 10 sign-up attempts from one address in that time) the next attempt is refused with a "try again later" message, even with the right password. Reloading the page, or restarting a server that has `SESSION_SECRET` set, keeps the person signed in. A session unused for 30 days, a cookie that was changed, and a session that was signed out all lead to the sign-in page, and every task route answers 401. Signing out removes the session on the server, so the old cookie no longer works. |
| 3 | Organise tasks in projects | I can create, rename and delete projects. Names are 1 to 60 characters and unique for me ignoring letter case. The Inbox cannot be renamed or deleted. Deleting a project asks for confirmation and moves its tasks to the Inbox. A project id that belongs to somebody else is treated as not found. |
| 4 | Add a task with a due date, priority, notes and labels | A title of 1 to 200 characters is enough. Optional: notes (up to 2000 characters), a due date (a calendar day), a priority (low, medium, high or urgent, medium by default), a project (the one I am looking at, else the Inbox) and up to 5 labels. The task shows in the matching views at once. An empty title, a malformed date, an unknown priority or a too long field is refused. |
| 5 | Edit and delete a task | I can change the title, due date and priority in the list row, and every field in a dialog, including clearing the due date and moving the task to another project. A change that fails validation keeps the old values. Delete asks for confirmation and removes the task from every view. Editing or deleting a task that no longer exists shows "task not found" and refreshes the list. |
| 6 | Complete and reopen a task | A checkbox completes a task: it leaves the open views, records when it was completed, and appears under the "Completed" filter. Reopening clears the completion time and puts it back. Completing a completed task, or reopening an open one, changes nothing and gives no error. |
| 7 | Use labels | I can attach and remove labels (1 to 30 characters, unique for me ignoring letter case) from the task dialog and see them in the sidebar with the number of open tasks. Picking a label shows its tasks. Deleting a label removes it from its tasks and deletes no task. |
| 8 | See the right tasks in Inbox, Today, Upcoming, a project and a label | Inbox shows open tasks of the Inbox. Today shows open tasks due today or earlier, grouped as "Overdue" and "Today". Upcoming shows open tasks due after today, grouped by day. Inbox, project and label views group by "Overdue" (before today), "Today", "This week" (the next 7 days after today), "Later" (after that) and "No date", leave out empty groups, and sort inside a group by priority, then title. Each sidebar entry shows its count of open tasks. "Today" is the calendar day on the person's own device. |
| 9 | Search and filter | A search box finds tasks by words in the title or notes, ignoring letter case, in the view I am in. I can also filter by priority and by status (open, completed, all); choosing a status other than open overrides the view's open-only rule. Filters combine, show how many tasks match, and can be cleared in one action. No match shows an empty state that says so. |
| 10 | Manage tasks by chatting | I write a request and the assistant answers while it is still being produced (streamed). It creates, updates, completes, reopens and lists tasks, and lists my projects, by calling typed tools. It understands a request with several steps ("add Buy milk and Call Ana on Friday, then mark Buy milk done") and does each step, up to 5 model steps in one request. It never guesses ids: it looks tasks up first. A step that fails is reported in plain words, and the steps that worked stay done. |
| 11 | Be asked before anything is deleted by chat | When the assistant wants to delete a task, the chat shows the task title with "Delete" and "Keep" buttons and nothing is deleted yet. Delete removes it and a receipt says so. Keep, or leaving the page, deletes nothing and the assistant says it was kept. Approval is checked on the server: a request that claims approval without a user response deletes nothing. |
| 12 | See what the assistant changed | Each tool call becomes a receipt in the chat, for example "Created 'Pay rent' - Fri - High", "Completed 'Buy milk'", or "Could not find that task". A receipt of a task that still exists, when clicked, scrolls to the row and highlights it for 2 seconds. The task list, the sidebar counts and the labels update when the assistant finishes a change, with no page reload. |
| 13 | Know when no model is configured | Without `AI_API_KEY` the app starts without error, `GET /api/chat/status` says it is not configured, the chat panel shows "No AI model configured - set AI_API_KEY in .env" and its input is disabled, and `POST /api/chat` answers 503 with the code `MODEL_NOT_CONFIGURED`. Every other feature works. |
| 14 | Understand when the model fails | When the model service is unreachable, rejects the key, is rate limited, times out after 60 seconds or sends a broken answer, the chat shows one readable error with a "Try again" button. Changes already made by earlier steps stay and keep their receipts. The error never contains the key or a stack trace. The next message works normally. |
| 15 | Be sure nobody else can see or change my data | With two accounts A and B, every REST route that takes an id of B's project, task or label answers 404 to A and changes nothing, list routes never include B's rows, and the assistant, even when A writes B's task id in a message, finds nothing and changes nothing. Routes other than sign-up, sign-in, sign-out and the health check answer 401 without a session. A request that changes data and comes from another site is refused. |
| 16 | See clear empty, loading and error states | Every view shows a helpful empty state with a next step ("Add your first task"), a loading skeleton while data arrives, and, when a request fails, an error message with a "Try again" button that does not lose what the person typed. A 401 anywhere leads to sign-in. |
| 17 | Use light or dark | The app follows the device setting at first, has a toggle for light, dark or system, and remembers the choice. Text and controls have at least 4.5 to 1 contrast in both themes. |
| 18 | Work by keyboard and with assistive technology | Every action is reachable by keyboard in a sensible order with a visible focus ring. Dialogs hold focus and close with Escape. Chat streaming and receipts are announced politely to screen readers. Animations stop when the device asks for reduced motion. An automated axe check finds no serious or critical violation on sign-in, sign-up, the task list, the task dialog and the chat panel, in light and in dark. |
| 19 | Use it on a desktop, a tablet and a phone | From 1024 px wide: three panes (sidebar, tasks, chat). From 768 to 1023 px: sidebar and tasks, with the chat as a panel that slides over. Under 768 px: one pane at a time, with a bottom bar that switches Tasks and Chat and a menu for the sidebar. There is no sideways scrolling at 360 px wide, and touch targets are at least 40 px. |
| 20 | Start it with one command and try it with made-up data | After `npm install`, `npm run dev` creates the database folder, applies migrations and starts both servers with no other setup. `npm run db:seed` adds one demo account, with the address and password printed on screen, 3 projects, about 20 tasks and several labels, all made up, and running it again adds nothing twice. `npm run build` then `npm start` run API and web app in one process. The seed command refuses to run when `NODE_ENV` is production. |

## Not in scope

- Sign-in with Google, GitHub or any other provider (OAuth), and password reset by email. A person who forgets the password makes a new account in v0.1.0.
- Email, push or any other reminders and notifications.
- Teams, sharing a project, assigning tasks, comments.
- Recurring tasks, reminders at a time of day, time zones per task. Due dates are calendar days.
- Mobile apps. The web app is responsive, nothing more.
- Saving chat history. A reload starts an empty conversation. Tasks are saved, chat is not.
- File attachments, images, links with previews.
- Voice input and speech output.
- Import and export of tasks, offline use, drag and drop ordering, sub-tasks, project folders.
- More than one language. The interface is in English.
- Running more than one server process, and hosting for other people. SQLite on one computer is the target.

## Constraints

- The assistant decides what a message means by choosing typed tool calls on the Vercel AI SDK. Matching words or patterns in the message to find an intent is not allowed anywhere in the product. The scripted model used by tests is a fixture, not product code: it picks its script by an explicit marker at the start of a test message (`[script:<name>]`), never by the meaning of the words.
- The app must start and be fully usable without any model key.
- Tests never call a real model, except an opt-in live suite that runs only when `AI_API_KEY` is set and is never run by CI.
- All demo, seed and test data is made up. The repo is public: no personal data, no real addresses, no keys, no home folder paths.
- One computer, one process, no external services: Node 24, SQLite file.
- The stack, data model and ports are fixed by the accepted decisions 0001 and 0002. The model provider key and name are read from the environment only.

## Assumptions

| Assumption | Why |
|---|---|
| A due date is a calendar day (`YYYY-MM-DD`), not a moment | A person thinks "Friday", not "Friday 09:00 UTC". It avoids every time zone bug, and recurring tasks and reminders are out of scope. |
| "Today" is decided by the browser's local date, which the web app sends to the server with a view request and with each chat request | The server may run in another time zone. The chat needs the same "today" to turn "tomorrow" into a date. |
| Deleting a project moves its tasks to the Inbox | Safer than deleting work with a one-line confirmation. The task-level delete is the only one that destroys tasks. |
| Passwords need 8 to 128 characters and no composition rules | Length is what protects a password. 128 bounds the cost of hashing. |
| Sign-up needs no email check | There is no email sending in v0.1.0. The address is only a login name. |
| Telling a visitor that an email is already taken at sign-up is acceptable | It is needed for a usable sign-up. Sign-in never says which part was wrong, and attempts are rate limited. |
| The assistant gets at most 5 model steps per message and at most 30 chat requests per minute per account | It keeps cost and loops bounded. 5 steps allow "look up, then change two things". |
| A task has at most 5 labels and a person has at most 100 labels, 50 projects and 10,000 tasks | Keeps lists and prompts small. These are limits to refuse beyond, not tested scale targets. |
| Chat history lives only in the browser tab | Saved history means retention, deletion and privacy rules that are not worth it for a first release. |
| The live-model suite is run by the owner by hand when a key exists | A key must never reach CI of a public repo. |

## Open points

| Question | Default until decided |
|---|---|
| None that only the owner can answer. | - |

## Changes

| Version | Date | Change |
|---|---|---|
| 1.0 | 2026-12-16 | First version |
| 1.1 | 2026-12-17 | Status from accepted to done after the release check; no change to the content |
