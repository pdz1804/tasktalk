---
id: 0008
title: Ink and Paper as the visual direction of v0.2.0
status: accepted
date: 2026-12-17
---

# Ink and Paper as the visual direction of v0.2.0

This record replaces the row "What does the interface look like?" of 2026-12-16 in [log.md](log.md): warm stone neutrals, one ink-teal accent and Geist type. That row stays as it was written.

## Context

Spec 0002 asks for a redesign that looks intended, in light and dark, on a phone and on a desktop, with behaviour frozen. Three directions were built as self-contained pages in `docs/design/mockups/`, sharing one structure and the same data: A "Aurora", B "Ink and Paper" and C "Midnight Pro". Each was rendered at 360, 768 and 1280 px in both themes and scored against the spec's weighted rubric in [judging.md](../design/judging.md). The app is React with Tailwind 4. It ships Geist and Geist Mono today, and the script loaded before the sign-in screen has a byte budget (story 7).

## Options

| Option | Good | Bad |
|---|---|---|
| A "Aurora": soft gradient sky, frosted panels, violet accent, round pills (66.0 of 100) | Polished. A rich spring motion story | The violet gradient is the most common AI-product look. Each task is a card, so it is the least dense. Glass over a gradient leaves the axe check unsure. A gradient bubble and blur add token kinds Tailwind colours cannot hold |
| B "Ink and Paper": warm paper, one vermilion ink, serif display, hairline rules (83.5 of 100) (chosen) | The most distinctive, and equally strong in dark. The clearest hierarchy. Flat tokens that map onto today's names. A "pen and paper" motion story within 250 ms. Opaque surfaces axe can check | Needs one self-hosted serif. The mockup breaks story 4 (bare assistant text, hairline receipts) and uses small italic serif for dates and labels; both must be fixed in the build |
| C "Midnight Pro": dark-first, cyan glow, dense one-line rows (73.5 of 100) | The best work tool: dense, tabular, scannable. The closest to today's tokens | The light theme is a generic blue admin panel. Weak group headers and view title. The least memorable motion |

## Decision

B "Ink and Paper" is the look of v0.2.0, built with the required fixes listed in [judging.md](../design/judging.md#what-to-fix-when-building-b). In short:

- Assistant replies are bubbles and every action receipt is a boxed card with its icon (story 4).
- Dates and counts use Geist Mono with tabular figures.
- Priority text is in sentence case.
- Label chips are at least 13 px.
- A focused row shows the focus ring.

### Fonts

A font package is needed. B's character depends on a serif display face, and the mockup's Palatino and Iowan Old Style exist only on Windows and Apple systems. Android and Linux would fall back to whatever serif they have.

- Add `@fontsource-variable/newsreader` at 5.3.1 (OFL-1.1). The family name is `'Newsreader Variable'`, weights 200 to 800.
- Import both `@fontsource-variable/newsreader` (upright) and `@fontsource-variable/newsreader/wght-italic.css`. B uses italics for group headers and labels, and without the italic file the browser fakes them by slanting the upright.
- The Latin files are 58,084 bytes (upright) and 64,520 bytes (italic) of woff2. They load through CSS with `unicode-range` and `font-display: swap`, so they are not part of story 7's script budget. The package also covers Vietnamese.
- Keep `@fontsource-variable/geist` and `@fontsource-variable/geist-mono`. Geist replaces the mockup's Segoe UI for all sans text, and Geist Mono stays the `--font-mono`, not the serif the mockup put there.
- The `opsz` files of Newsreader are not imported.

### Tokens

The build uses the values of `b-ink-and-paper.html`'s `:root` and `.dark` blocks verbatim, with two exceptions: the three font stacks, and five renamed variables.

Five of the mockup's names are already defined in Tailwind 4.3.5's own theme: `--radius`, `--radius-lg`, `--shadow`, `--shadow-lg` and `--ease-out`. The app's unlayered `:root` would override them and quietly change every `rounded-lg`, `shadow-lg` and `ease-out` in the app. They are renamed as follows, with their values unchanged:

| Mockup | Build |
|---|---|
| `--radius` | `--paper-radius` |
| `--radius-lg` | `--paper-radius-lg` |
| `--shadow` | `--paper-shadow` |
| `--shadow-lg` | `--paper-shadow-lg` |
| `--ease-out` | `--ease-settle` |

The values:

| Token | Light | Dark |
|---|---|---|
| `--canvas` | `#f8f3e8` | `#181511` |
| `--panel` | `#f0e9da` | `#1f1b16` |
| `--raised` | `#fdfaf3` | `#25201a` |
| `--hover` | `#ece3d0` | `#302a21` |
| `--line` | `#d8ccb4` | `#403829` |
| `--control` | `#857861` | `#8c806a` |
| `--fg` | `#231d15` | `#f1e9d8` |
| `--fg-muted` | `#5b5040` | `#bcb09a` |
| `--accent` | `#9d3418` | `#ee8f6c` |
| `--accent-hover` | `#832a12` | `#f6a688` |
| `--accent-fg` | `#fdfaf3` | `#221008` |
| `--accent-soft` | `#f0ddcd` | `#40291f` |
| `--danger` | `#a11d2b` | `#f58a8a` |
| `--danger-fg` | `#fdfaf3` | `#2a0a0a` |
| `--danger-soft` | `#f3dcd6` | `#422421` |
| `--priority-urgent` | `#a8361a` | `#f2885f` |
| `--priority-high` | `#91590a` | `#e8b04c` |
| `--priority-medium` | `#6b6150` | `#b0a58f` |
| `--bubble-me` | `#2c251b` | `#e9dfc8` |
| `--bubble-me-fg` | `#fbf6ea` | `#221c13` |
| `--scrim` | `#2a20104d` | `#0000008c` |
| `--paper-shadow` | `0 1px 2px #3a2c1014` | `0 1px 2px #00000040` |
| `--paper-shadow-lg` | `8px 8px 0 #2a201033` | `8px 8px 0 #00000080` |

These values are the same in both themes:

- Shape: `--paper-radius: 3px`, `--paper-radius-lg: 4px`, `--check-radius: 2px`, and `--stroke: 1.6`, the icon stroke width that gives B its thin, pen-like lines.
- Motion: `--dur-fast: 120ms`, `--dur-med: 260ms`, `--dur-done: 250ms`, `--ease-settle: cubic-bezier(.25,.6,.3,1)`, `--ease-spring: cubic-bezier(.22,1,.36,1)`.

The font tokens differ from the mockup. They go in `@theme`:

- `--font-sans: 'Geist Variable', ui-sans-serif, system-ui, sans-serif` (unchanged from today)
- `--font-mono: 'Geist Mono Variable', ui-monospace, 'SFMono-Regular', monospace` (unchanged from today)
- `--font-display: 'Newsreader Variable', Georgia, 'Times New Roman', serif` (new)

New names to add to `@theme inline`, next to the existing ones:

- Colours: `--color-danger-soft`, `--color-bubble-me`, `--color-bubble-me-fg`, `--color-scrim`.
- Shadows: `--shadow-paper: var(--paper-shadow)` and `--shadow-sheet: var(--paper-shadow-lg)`.
- Radii: `--radius-control: var(--paper-radius)`, `--radius-panel: var(--paper-radius-lg)` and `--radius-check: var(--check-radius)`.

The durations and easings stay plain custom properties, used as `duration-(--dur-fast)` and `ease-(--ease-settle)`. None of the build's names is in Tailwind's default theme, so the existing utilities keep their meaning. Every colour was checked against the four surfaces (`canvas`, `panel`, `raised`, `hover`). In both themes the text colours (`fg`, `fg-muted`, `accent`, `danger`) reach at least 5.60 to 1, and control borders at least 3.39 to 1 (see judging.md). The priority colours colour a dot next to `fg` text. If one is ever used for text, check it again: `--priority-high` on `--hover` is 4.53 to 1 in light.

## Consequences

The ink-teal accent and stone neutrals of v0.1.0 go away. Every component that names a colour must use the semantic utilities, so that only the variables change. One font package is added. Its bytes are CSS-loaded font files, not script, but the sign-in page's serif headline fetches the upright file on first paint. The look was verified with Newsreader, Geist and Geist Mono in place of the mockup's computer fonts, but only for the desktop scene; the axe and contrast checks of story 2 must run on the built app in both themes. To return to another direction, write a record that replaces this one and change the token block in `src/web/styles/index.css`. The layout and behaviour do not depend on it.
