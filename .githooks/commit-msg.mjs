// Conventional Commits, no AI or tool attribution, and the owner's co-author trailer.
// With the harness present its checker does all of it (it also scans for private words). Without it, a built-in check covers the same rules.
import { readFileSync } from "node:fs";
import { harnessScript, repoRoot, runHarness, userSettings } from "./lib.mjs";

const file = process.argv[2];
if (!file) {
  process.stderr.write("usage: commit-msg <message file>\n");
  process.exit(2);
}

if (harnessScript("commit-msg.mjs")) process.exit(runHarness("commit-msg.mjs", [file], repoRoot()) === 0 ? 0 : 1);

const TYPES = "feat|fix|docs|style|refactor|perf|test|build|ci|chore|revert";
const HEADER = new RegExp(`^(${TYPES})(\\([a-z0-9][a-z0-9-]*\\))?!?: \\S.{0,70}$`);
const ATTRIBUTION = /co-authored-by:.*\b(claude|anthropic|copilot|codex|chatgpt|openai)\b|generated (with|by) (claude|chatgpt|copilot|codex)|claude-session:/i;

const lines = readFileSync(file, "utf8").split(/\r?\n/).filter((l) => !l.startsWith("#"));
const header = lines[0] ?? "";
const problems = [];
if (!/^(Merge|Revert) /.test(header)) {
  if (!HEADER.test(header) || header.length > 72) problems.push(`first line must be "type(scope): summary", at most 72 characters, type one of ${TYPES.replaceAll("|", ", ")}`);
  if (lines[1]?.trim()) problems.push("second line must be empty");
  if (ATTRIBUTION.test(lines.join("\n"))) problems.push("no tool or AI attribution lines");
  const owner = userSettings().coAuthor;
  const last = lines.filter((l) => l.trim()).at(-1)?.trim();
  if (owner && last !== `Co-authored-by: ${owner}`) problems.push(`the last line must be "Co-authored-by: ${owner}"`);
}
if (problems.length) {
  process.stderr.write(`commit message:\n${problems.map((p) => `  - ${p}`).join("\n")}\n`);
  process.exit(1);
}
