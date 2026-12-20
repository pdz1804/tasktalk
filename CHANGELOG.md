# Changelog

All released versions, newest first. The notes for each are in `docs/releases/`.

## 0.3.0 - 2026-12-20

The Flow release: checklists, repeat rules, quick add, bulk changes, drag to move, a command palette, account settings and data export and import. [Notes](docs/releases/v0.3.0.md).

- Checklists of up to 20 items on a task, and repeat rules that keep the done task and create the next occurrence when you complete it.
- Quick add with explicit due date, priority and project controls; bulk changes for up to 100 tasks; drag to move with mouse, touch or keyboard; a progress ring for Today; and a command palette with keyboard shortcuts.
- Settings to change your password, review and revoke live sessions, delete your account, and export your data as JSON v1 or CSV and import a JSON v1 file.
- Ordinary requests stop after 15 seconds with Try again; a write is never replayed automatically and Try again checks server state first.
- The first screen loads 417,203 bytes of JavaScript against the 430,000-byte limit.
- Known limitations include no assistant tools for the new features yet, a 1 MiB JSON import cap, and a development-only esbuild advisory. Real-model chat was not run because no key was available.

## 0.2.0 - 2026-12-17

The interface redesign. [Notes](docs/releases/v0.2.0.md).

- A warmer, more expressive interface with improved motion across screens.
- Starter suggestions fill the message box so you can edit them before sending.
- The first screen loads 413,945 bytes of JavaScript, down from 782,350 bytes.
- Known limitations include brief interaction and task-save feedback quirks during animation or slow saves.
- A development-only esbuild advisory remains. Real-model chat was not run because no key was available.

## 0.1.0 - 2026-12-17

The first release. [Notes](docs/releases/v0.1.0.md).

- Accounts with email and password; each person sees only their own tasks.
- Projects, tasks, labels, due dates and priorities, with Inbox, Today and Upcoming views, search, filters and inline editing.
- An assistant that changes tasks through typed tools, shows a receipt for each change and asks before it deletes. It needs a model key and has not been run with a real model.
- Light and dark, keyboard use, and layouts for desktop, tablet and phone.
