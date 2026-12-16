// Checks the pull request title and every commit message in it with the harness commit-message rules.
// Usage: node check-commits.mjs <harness folder> <base sha> <head sha>   (the title comes from PR_TITLE)
// CI has no owner settings file, so the co-author trailer and private words are not required here; the hooks check those on the owner's computer.
import { execFileSync } from "node:child_process";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

const [harness, base, head] = process.argv.slice(2);
if (!harness || !base || !head) {
  process.stderr.write("usage: check-commits.mjs <harness folder> <base sha> <head sha>\n");
  process.exit(2);
}

const { checkMessage } = await import(pathToFileURL(join(harness, "scripts", "commit-msg.mjs")).href);
const git = (...args) => execFileSync("git", args, { encoding: "utf8" });

const failures = [];
const title = process.env.PR_TITLE ?? "";
for (const p of checkMessage(title, {})) failures.push(`pull request title: ${p}`);

for (const sha of git("log", "--no-merges", "--format=%H", `${base}..${head}`).split(/\s+/).filter(Boolean)) {
  if (git("log", "-1", "--format=%an", sha).trim() === "dependabot[bot]") continue;
  for (const p of checkMessage(git("log", "-1", "--format=%B", sha), {})) failures.push(`${sha.slice(0, 8)}: ${p}`);
}

if (failures.length) {
  process.stderr.write(`${failures.map((f) => `- ${f}`).join("\n")}\n`);
  process.exit(1);
}
process.stdout.write("commit messages and title follow the rules\n");
