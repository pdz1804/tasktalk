// Fast checks only, so nobody is tempted to skip them: private items, a secret pattern scan, and an optional repo script.
import { gitOut, npm, packageScripts, repoRoot, runHarness } from "./lib.mjs";

const root = repoRoot();
let failed = false;

if (runHarness("private-check.mjs", ["--staged"], root) !== 0) failed = true;

// Patterns for the common key shapes. A line that is safe on purpose carries "secret-scan-ok".
const PATTERNS = [
  ["private key", /-----BEGIN [A-Z ]*PRIVATE KEY-----/],
  ["GitHub token", /\b(?:ghp|gho|ghu|ghs|ghr)_[A-Za-z0-9]{36}\b|\bgithub_pat_[A-Za-z0-9_]{40,}/],
  ["API key", /\bsk-(?:proj-|ant-)?[A-Za-z0-9_-]{20,}|\bAKIA[0-9A-Z]{16}\b|\bxox[abps]-[A-Za-z0-9-]{10,}|\bAIza[0-9A-Za-z_-]{35}\b/],
  ["assigned secret", /\b(?:api[_-]?key|secret|token|password|passwd)\b["']?\s*[:=]\s*["'][A-Za-z0-9+/_=.-]{20,}["']/i],
];

const diff = gitOut(["diff", "--cached", "--no-color", "-U0", "--diff-filter=ACMR"]);
let file = "";
for (const line of diff.split(/\r?\n/)) {
  if (line.startsWith("+++ b/")) file = line.slice(6);
  if (!line.startsWith("+") || line.startsWith("+++") || line.includes("secret-scan-ok")) continue;
  for (const [name, re] of PATTERNS) {
    if (re.test(line)) {
      process.stderr.write(`secret scan: ${name} in ${file}\n`);
      failed = true;
    }
  }
}

const scripts = packageScripts(root);
if (scripts?.precommit && npm(["run", "--silent", "precommit"], root) !== 0) failed = true;

process.exit(failed ? 1 : 0);
