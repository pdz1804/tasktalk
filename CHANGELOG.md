# Changelog

All released versions, newest first. The notes for each are in `docs/releases/`.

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
