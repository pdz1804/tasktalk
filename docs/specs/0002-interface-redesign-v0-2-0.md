---
id: 0002
title: TaskTalk v0.2.0, interface redesign
status: done
version: 1.2
created: 2026-12-17
updated: 2026-12-17
target_release: v0.2.0
---

# TaskTalk v0.2.0 "Glow": interface redesign

## Problem

v0.1.0 does what it promises, but its interface is plain: it gives little sense of polish or progress, the chat looks like a form, and every visitor downloads the whole app (about 780 KB of script) before seeing the sign-in page.

## Who it is for

| Who | What they need |
|---|---|
| A person who keeps a personal to-do list | A list and a chat that are pleasant and clear to use every day, on a phone and on a desktop |
| A person who opens the app for the first time | A fast first screen and a design that looks intended |
| A reader of this public repo | The design choice and its reasons, not only the result |

## User stories

"The screens" means sign-in, sign-up, the task list, a dialog, the chat, the approval question and an empty view.

| # | As a user I want | Done when |
|---|---|---|
| 1 | A design picked on purpose | Three directions exist as self-contained pages in `docs/design/mockups/`: A "Aurora" (soft gradient, frosted panels), B "Ink and Paper" (editorial, warm paper, serif display) and C "Midnight Pro" (dark-first, glow accent, dense). Each shows the desktop list with chat, the phone list, a dialog and the chat approval card, in light and dark, and was looked at rendered at 360, 768 and 1280 px. A judge scored them against the rubric below in `docs/design/judging.md`, and a decision record names the winner and why |
| 2 | The new look in both themes | The winning direction's colours, type and shape are live. An automated axe check finds no serious or critical issue on the screens in light and dark. Text has at least 4.5 to 1 contrast and controls at least 3 to 1 |
| 3 | A list that feels good | Rows show actions on hover and on keyboard focus, and always on touch devices and below 768 px. Completing a task draws the check, strikes the title and fades the row in 250 ms or less. Group headers stay on screen while scrolling. An empty view has a drawing and a next step. Loading shows shimmering placeholders |
| 4 | A chat that feels alive | Messages are bubbles with an assistant avatar, a caret shows while an answer streams and a "thinking" shimmer before its first word. Each action is a card with its own icon. The approval question keeps the buttons "Delete" and "Keep". Starter suggestions fill the message box and move focus to it; they never send. Nothing reads their words. This replaces the send on click of v0.1.0, on purpose |
| 5 | Motion with respect | Panels slide and views cross-fade where the browser can. With reduced motion asked for, animation and transition durations are under 1 ms and nothing animates |
| 6 | It works on every width | At 360, 390, 768, 900 and 1280 px nothing scrolls sideways and touch targets are at least 40 px below 768 px wide. The phone's bottom bar stays clear of the system gesture area |
| 7 | A faster first load | The script loaded before the sign-in screen (the entry chunk, its static imports and the chunks of the sign-in route, from `build.manifest`) is at most 430,000 bytes minified (1 KB = 1000 bytes), at least 45% less than v0.1.0's 782,350. Zod, the notification area, the app shell, the task page, the chat and the dialogs load after it. The build fails above the recorded budget: the measured size plus 10%, never above 430,000 bytes |
| 8 | No rough edges left from v0.1.0 | After deleting the open project, keyboard focus goes to the Inbox heading. A task titled `<img src=x onerror=alert(1)>` shows as plain text |
| 9 | A clean delete of the project on screen | Deleting the open project asks the server nothing more about that project: no 404 appears in the console |

## Judging rubric

| Criterion | Weight |
|---|---|
| Appeal | 30 |
| Clarity of hierarchy | 20 |
| Still a work tool | 15 |
| Accessibility headroom in both themes | 15 |
| Fit with design tokens (Tailwind) | 10 |
| Quality of the motion story | 10 |

## Not in scope

- New features, and any change to the API, the database or the chat tools. Behaviour is frozen: every story of spec 0001 still passes. The one deliberate exception is the starter suggestions of story 4, which now fill the box instead of sending.
- A command palette and keyboard shortcuts: planned for v0.3.0.
- An animation library, and pixel comparison tests (they differ between operating systems).

## Constraints

- Animations use CSS and the Web Animations API only.
- A new font is added only when the chosen direction needs one, served by the app itself.
- Intent still comes only from typed tool calls; spec 0001's rule stands.

## Assumptions

| Assumption | Why |
|---|---|
| The visual direction is chosen by an AI judge, not the owner | The owner authorised decisions to be made for them |
| "First load" means the script needed to show the first screen, not the chunks fetched afterwards | That is what delays the first paint |

## Open points

| Question | Default until decided |
|---|---|
| None that only the owner can answer. | - |

## Changes

| Version | Date | Change |
|---|---|---|
| 1.0 | 2026-12-17 | First version |
| 1.1 | 2026-12-17 | Story 7 defines first load and its limit and moves zod off the first load. Story 4 changes the starter suggestions from send on click to fill only. Stories 3, 5 and 6 are made precise. The first-load limit of 430,000 bytes comes from measured builds; the class merging library stays, to avoid a change of behaviour |
| 1.2 | 2026-12-17 | Status from accepted to done after the release check; no change to the content |
