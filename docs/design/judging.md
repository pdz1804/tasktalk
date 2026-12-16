# Judging the three visual directions

The three mockups in [`mockups/`](mockups/) were scored against the rubric of spec 0002: A "Aurora", B "Ink and Paper" and C "Midnight Pro". The decision is recorded in [decision 0008](../decisions/0008-visual-direction.md).

## What was looked at

- Every direction was rendered by `scripts/render-mockups.ts` at 360, 768 and 1280 px, in light and dark. Each render has one shot per scene: the desktop list with chat, the phone list, the dialog, the approval card, the other states (suggestions, streaming, empty, loading) and the motion notes, plus the whole page. The shots are named `<mockup>-<width>-<theme>[-<scene>].png` and are not committed.
- All 1280 and 360 scene shots were looked at, in both themes. At 768 px the desktop scene was looked at in both themes.
- Text and control contrast was computed from each file's `:root` and `.dark` tokens against `canvas`, `panel`, `raised` and `hover`. For Aurora the translucent `--glass` was also blended over its three sky colours, because its text sits on frosted panels.
- The mockups set the sans text in Segoe UI and Ink and Paper's serif in Palatino, both fonts of the computer. One Ink and Paper scene was therefore rendered again with the fonts the build would ship (Geist, Geist Mono and Newsreader), at 1280 px in both themes, before the scores below were final.

## Scores

Each criterion is scored from 1 to 10. The weighted total is the sum of score / 10 × weight, out of 100.

| Criterion | Weight | A Aurora | B Ink and Paper | C Midnight Pro |
|---|---|---|---|---|
| Appeal | 30 | 7 | **9** | 6 |
| Clarity of hierarchy | 20 | 7 | **9** | 7 |
| Still a work tool | 15 | 6 | 7 | **9** |
| Accessibility headroom in both themes | 15 | 6 | **8** | **8** |
| Fit with design tokens (Tailwind) | 10 | 5 | 8 | **9** |
| Quality of the motion story | 10 | **8** | **8** | 7 |
| **Weighted total** | 100 | 66.0 | **83.5** | 73.5 |

**Winner: B "Ink and Paper", 83.5.** C is second with 73.5 and A third with 66.0.

## Contrast measured from the tokens

The lowest ratio found on any of the four surfaces is shown. Text needs 4.5 to 1 and controls 3 to 1.

| Pair | A light | A dark | B light | B dark | C light | C dark |
|---|---|---|---|---|---|---|
| `fg` | 13.90 | 12.00 | 13.09 | 11.76 | 15.35 | 13.55 |
| `fg-muted` | 6.31 | 6.72 | 6.18 | 6.64 | 6.38 | 6.54 |
| `accent` as text | 5.67 | 6.26 | 5.60 | 5.94 | 5.03 | 8.99 |
| `danger` as text | 5.34 | 6.32 | 6.04 | 6.01 | 5.41 | 6.39 |
| `control` (borders) | 3.20 | 3.46 | 3.39 | 3.66 | 3.27 | 3.33 |
| `accent-fg` on `accent` | 6.87 | 8.35 | 6.86 | 7.66 | 5.98 | 10.65 |
| Aurora: `control` on frosted glass over the sky | 3.21 | 3.67 | - | - | - | - |

Every pair passes in all three directions. The difference is in how sure an automated check can be. Aurora's panels are translucent over a moving gradient with `backdrop-filter`, so axe cannot work out the background colour and reports those nodes as needing review, not as passed. Story 2 asks for an axe check, so that is a real cost.

## Reasons

### A "Aurora", 66.0

- **Appeal 7.** It is pretty and finished: frosted panels, a violet-to-plum gradient for the user's bubbles, round pills. But the violet gradient on lilac is the look of a great many AI products in 2026. It looks generic rather than chosen.
- **Hierarchy 7.** The pill group headers are clear. But every task is its own rounded card with a border and a shadow, so all rows weigh the same and the page is a stack of boxes.
- **Work tool 6.** It is the least dense: with its card padding and gaps, the same eight tasks take about 830 px of height at 1280 px, against about 500 px in C, and about 5 fit on a phone screen. Labels wrap to their own line early at 360 px.
- **Accessibility 6.** The ratios pass, but control borders on glass are close to the limit (3.21) and the frosted panels leave the axe check unsure, as said above. The light theme's lilac on lilac gives little separation between the panel and the canvas.
- **Tokens 5.** `--bubble-me` is a gradient, so it cannot be a `--color-*` utility. It also needs a glass colour, three sky colours and blur values, so it adds the most new token kinds.
- **Motion 8.** It has a rich, consistent story of soft springs, and moves only transform and opacity. `backdrop-filter` on large panels is still the most expensive thing to paint on a cheap phone.

### B "Ink and Paper", 83.5

- **Appeal 9.** It is the one direction that looks designed for this app and not for any app. Warm paper, one vermilion ink, a serif display and hairline rules make a to-do list feel like a notebook, which is what it is. The dark theme (espresso paper, coral ink, cream user bubbles) is as good as the light one, not an inverted afterthought. With Newsreader in place of Palatino the look holds up and is a little crisper.
- **Hierarchy 9.** It has the clearest levels of all three. The large serif view title over a rule comes first, then the italic serif group headers over a rule, then the task titles, then the small metadata. Rows are separated by hairlines instead of boxes, so the eye reads the content, not the containers. The approval card, with a 4 px danger rule on top and a serif question, is the strongest of the three.
- **Work tool 7.** It is denser than A and calm to scan. It loses to C because every row has two lines, and because the italic serif in the mockup's labels and dates is slow to read at small sizes. The fixes below take care of the second point.
- **Accessibility 8.** All pairs pass with room in both themes. The paper surfaces are opaque, so axe can verify every node. Points are lost for italic serif text at about 12 px (labels, dates) and for the hover row being shown only by a shade of paper. Both are fixed below.
- **Tokens 8.** The colours are flat and map one to one onto the app's existing semantic names. The shadows are plain offsets and the radii are tiny. It costs one new font token and one font package.
- **Motion 8.** "Pen and paper" is the most coherent idea of the three: the tick is drawn like a pen stroke, a strike runs through the title, sheets are laid down with a hard shadow, and nothing bounces. It fits the 250 ms limit and has nothing expensive to paint.

### C "Midnight Pro", 73.5

- **Appeal 6.** The dark theme is crisp, and the cyan glow is good. The light theme is a standard blue-on-white admin panel, and since half of all visits are in light, it pulls the score down.
- **Hierarchy 7.** On desktop the one-line rows with metadata in right-hand columns are excellent. But the group headers are small grey mono text, and the view title is not much larger than a task, so the levels above the row are weak. At 360 px the checkbox centres on the whole row instead of the title line.
- **Work tool 9.** It is the most efficient. All 8 tasks fit at 1280 px with room to spare, and the dates and counts line up in tabular mono.
- **Accessibility 8.** All pairs pass and every surface is opaque. Points are lost for 12 px mono group headers and for control borders close to 3 to 1 on hover.
- **Tokens 9.** It is the closest to today's token set: flat colours, with the glow as a shadow value.
- **Motion 7.** "Fast and precise" (90 to 200 ms, a glow instead of movement) is sound and cheap, but it is the least memorable story.

## What to fix when building B

These are required. The first two come from spec 0002, story 4, which the mockup does not meet.

| # | Fix | Why |
|---|---|---|
| 1 | Assistant replies are bubbles again, on `raised` with a `line` border and `--paper-radius` (utility `rounded-control`). The prose inside may stay in the display serif | Story 4: "messages are bubbles with an assistant avatar". The mockup sets the reply as bare text |
| 2 | Each action receipt is a card with its own icon, on `raised` with a `line` border, not a hairline row | Story 4: "each action is a card with its own icon" |
| 3 | Sans text is Geist. The display serif is Newsreader, self-hosted, including its italic file. Dates and counts stay in Geist Mono with `tabular-nums`, through the existing `.tabular` class | The mockup used Segoe UI and Palatino, which only Windows has. Its `--font-mono` points at the serif, which loses aligned figures |
| 4 | Due dates are upright Geist Mono, not italic serif. Overdue dates keep `danger` | Italic serif at 12 px was the slowest text to read in the mockup |
| 5 | Label chips are at least 13 px. Italic serif is allowed from that size on | Small italic text was the main legibility risk |
| 6 | The priority text is in sentence case ("High"), not `font-variant: small-caps` | Geist has no real small caps, so the browser would fake them with scaled capitals |
| 7 | A row shows the focus ring when it has keyboard focus, not only the shade of paper used for hover | The shade alone is the faintest state indicator in the mockup |
| 8 | The primary button's hard offset shadow (`2px 2px 0 var(--fg)`) disappears when the button is pressed or disabled. It is never the only sign of focus | The shadow is decoration; focus keeps the shared ring |
| 9 | Keep from the mockup: sticky group headers on `canvas`, the bottom bar padded by `env(safe-area-inset-bottom)`, 40 px touch targets below 768 px, row actions always shown on touch | These carry stories 3 and 6 and already exist in the shared base |

## What to borrow

- **From C:** tabular mono for every date and count (fix 3), and C's tighter desktop row padding (about 8 px top and bottom), so B keeps more rows on screen at 1280 px.
- **From A and C:** the boxed receipts and bubbles of the shared base (fixes 1 and 2), styled with B's tokens: square corners of `--paper-radius` (utility `rounded-control`) and hairline borders, no shadows.
- **Not borrowed:** A's glass and gradients, and C's glow. Both fight the flat paper idea and would add token kinds that B does not need.
