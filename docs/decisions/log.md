# Decision log

Choices that shaped the work, oldest first: the owner's own and those made for them. Add rows at the end; never rewrite one. A choice that is hard to undo also gets a numbered decision record in this folder.

| Date | Release, issue or PR | Question | Decision | Reason | Decided by | How to undo |
|---|---|---|---|---|---|---|
| 2026-12-16 | setup | Public or private repo? | Public, showing the harness at work | The owner wants the process visible | owner | Make the repo private in its settings |
| 2026-12-16 | setup | Which stack? | TypeScript in one npm package: Vite and React, Hono, SQLite with Drizzle, Vercel AI SDK, vitest, Playwright; see 0001 | One language and one install for the whole app | owner | Write a new decision that replaces 0001 |
| 2026-12-16 | setup | How does CI scan for private items without publishing the owner's private words? | CI runs the harness private-check with no settings file, so only the built-in rules (keys, home paths, emails, private links) run; the word list stays on the owner's computer and runs in the pre-commit hook | A word list stored in the repo would itself leak the words | decider | Store the words as an encrypted repo secret and write them to a settings file in the job |
