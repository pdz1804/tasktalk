# Design system: Ink and Paper

Warm paper, one vermilion ink, a serif display face and hairline rules. Why this look was chosen is in [decision 0008](../decisions/0008-visual-direction.md) and [judging.md](judging.md). This page lists what the code does; the values live in [`src/web/styles/index.css`](../../src/web/styles/index.css), and that file wins if the two differ.

## Colour

Each token is a CSS variable set in `:root` (light) and `.dark` (the class on `<html>`). `@theme inline` exposes it as a Tailwind colour of the same name: `--canvas` is used as `bg-canvas`, `--fg-muted` as `text-fg-muted`.

| Token | Light | Dark | Use |
|---|---|---|---|
| `--canvas` | `#f8f3e8` | `#181511` | Page background, sticky group headers |
| `--panel` | `#f0e9da` | `#1f1b16` | Sidebar, chat, bottom bar |
| `--raised` | `#fdfaf3` | `#25201a` | Inputs, cards, dialogs, menus, assistant replies |
| `--hover` | `#ece3d0` | `#302a21` | Pointer over a row, button or menu item |
| `--line` | `#d8ccb4` | `#403829` | Hairline rules and card borders |
| `--control` | `#857861` | `#8c806a` | Borders of controls |
| `--fg` | `#231d15` | `#f1e9d8` | Text, strong rules, the primary button's offset shadow |
| `--fg-muted` | `#5b5040` | `#bcb09a` | Secondary text |
| `--accent` | `#9d3418` | `#ee8f6c` | Primary button, focus ring, current view, icons |
| `--accent-hover` | `#832a12` | `#f6a688` | Primary button under the pointer |
| `--accent-fg` | `#fdfaf3` | `#221008` | Text on the accent |
| `--accent-soft` | `#f0ddcd` | `#40291f` | Highlighted task row, chosen labels |
| `--danger` | `#a11d2b` | `#f58a8a` | Overdue dates, errors, delete |
| `--danger-fg` | `#fdfaf3` | `#2a0a0a` | Text on danger |
| `--danger-soft` | `#f3dcd6` | `#422421` | Icon tile of the delete question |
| `--priority-urgent` | `#a8361a` | `#f2885f` | Priority dot |
| `--priority-high` | `#91590a` | `#e8b04c` | Priority dot |
| `--priority-medium` | `#6b6150` | `#b0a58f` | Priority dot (low has an empty ring in `--control`) |
| `--bubble-me` | `#2c251b` | `#e9dfc8` | The person's chat bubble |
| `--bubble-me-fg` | `#fbf6ea` | `#221c13` | Text in that bubble |
| `--scrim` | `#2a20104d` | `#0000008c` | Behind dialogs and slide-overs |
| `--paper-shadow` (`shadow-paper`) | `0 1px 2px #3a2c1014` | `0 1px 2px #00000040` | The error bar at the top of the page |
| `--paper-shadow-lg` (`shadow-sheet`) | `8px 8px 0 #2a201033` | `8px 8px 0 #00000080` | Dialogs, menus, toasts, slide-overs, the sign-in sheet |

The theme test (`tests/web/foundation/theme.test.tsx`) reads these blocks and asserts at least 4.5 to 1 for its text pairs and 3 to 1 for control borders.

## Type

| Token | Family | Used for |
|---|---|---|
| `--font-sans` | Geist Variable | Body text and controls |
| `--font-mono` | Geist Mono Variable | Dates and counts, through the `.tabular` class (tabular figures) |
| `--font-display` | Newsreader Variable, upright and italic | View titles, group headers (italic), task titles, label chips (italic), dialog titles, assistant replies |

All three are served by the app from `@fontsource-variable` packages. Body text is 16 px on a phone and 14 px from 768 px.

## Shape

| Token | Value | Utility |
|---|---|---|
| `--paper-radius` | `3px` | `rounded-control` |
| `--paper-radius-lg` | `4px` | `rounded-panel` |
| `--check-radius` | `2px` | `rounded-check` |
| `--stroke` | `1.6` | Stroke width of every lucide icon (`.lucide`); a stroke class on one icon still wins |

`cn()` does not know `rounded-control` or `shadow-paper`, so a caller's `rounded-*` or `shadow-*` class does not override them.

## Motion

| Token | Value |
|---|---|
| `--dur-fast` | `120ms` |
| `--dur-med` | `260ms` |
| `--dur-done` | `250ms` |
| `--dur-shimmer` | `1.4s` |
| `--dur-blink` | `1s` |
| `--ease-settle` | `cubic-bezier(0.25, 0.6, 0.3, 1)` |
| `--ease-spring` | `cubic-bezier(0.22, 1, 0.36, 1)` |

| Utility | What moves | Timing | Where |
|---|---|---|---|
| `animate-draw` | The tick is drawn like a pen stroke | `--dur-done`, settle | Checkbox, only after it has been unticked on screen |
| `animate-rise` | Fades in and moves up 8 px | `--dur-med`, settle | Chat rows and cards, menus, select lists, toasts |
| `animate-lay` | Fades in, moves up and grows from 97% | `--dur-med`, spring | Dialogs, the sign-in sheet |
| `animate-shimmer` | Light passes over a surface or words | `--dur-shimmer`, linear, repeats | Skeletons, "Thinking…" |
| `animate-blink` | A caret blinks | `--dur-blink`, steps, repeats | End of an answer while it streams |

Other motion:

- **Completing a task:** a line is drawn through the title and, when the list holds open tasks only, the row fades before it leaves. Both take `--dur-done`; the wait before the list is read again follows that token and is capped at 250 ms.
- **Buttons** change colour in `--dur-fast` and shrink to 97% while pressed.
- **Slide-overs** (the menu below 768 px, the chat from 768 to 1023 px) move by `translate` in `--dur-med`. On a phone the chat does not slide: it is shown in place.
- **Changing view** cross-fades the main area in `--dur-med` with the View Transitions API. It is skipped where the browser lacks it, with reduced motion, and while a slide-over is in the way.
- **Reduced motion:** every animation and transition lasts 0.01 ms, with no delay and one iteration, and scrolling does not glide.

## Components

Primitives in `src/web/components/`, built on Radix where one exists. Sizes are phone first: 40 px tall, 32 px from 768 px, unless said otherwise.

| Component | What it is |
|---|---|
| `ui/button` `Button` | Variants `primary` (accent with a 2 px offset shadow that goes when pressed or disabled), `secondary` (default, bordered), `ghost`, `danger`. Sizes `md` (default) and `icon`. `asChild` gives a link the look |
| `ui/checkbox` `Checkbox` | 20 px box with a 40 px touch area below 768 px |
| `ui/input` `Input` | Bordered field; `aria-invalid` turns the border to danger |
| `ui/select` `Select` | Single-choice list on a sheet |
| `ui/dropdown-menu` | Menu, item, radio item, label and separator; the highlighted item has an inset accent ring |
| `ui/dialog` `Dialog`, `DialogContent` | Centred sheet with a serif italic title; traps focus, closes with Escape and gives focus back to what opened it |
| `ui/toast` `toast()`, `Toaster` | Short message for 5 seconds; an error has a danger border |
| `ui/skeleton` `Skeleton` | Shimmering placeholder, hidden from screen readers |
| `empty-state` `EmptyState`, `ErrorState` | A drawing, a serif heading and a next step; an error state offers "Try again" |

One focus ring serves everything: 2 px of `--accent`, 2 px outside (`:focus-visible` in the base styles).

## Patterns

- **Layout:** from 1024 px, a 240 px sidebar, the list and a 380 px chat. From 768 to 1023 px the chat slides in from the right over a scrim. Below 768 px there is one pane, a menu for the sidebar (288 px, at most 85% of the screen) and a bottom bar for Tasks and Chat whose current tab has an accent line on top.
- **List:** a large serif view title over a `--fg` rule; group headers in italic serif that stay on top; rows separated by hairlines. The edit button shows on hover or keyboard focus with a mouse, and always on touch devices and below 768 px. A row with keyboard focus has an inset accent ring.
- **Chat:** the person's words are a `--bubble-me` bubble. An answer sits beside a round avatar: text in a bordered `--raised` bubble, and each action as a bordered card with its own icon. A card for a task that still exists is a button that shows it in the list.
- **Delete question:** a card with a 4 px `--danger` rule on top, a serif question and the buttons "Delete" and "Keep". Keep comes first in the keyboard order. A destructive confirm dialog has the same top rule.
- **Starter suggestions:** shown in an empty chat when a model is configured. Choosing one fills the message box and focuses it; the person sends it.
