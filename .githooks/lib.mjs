// Shared helpers for the git hooks. Plain Node with no dependencies, so the hooks run the same on Windows and Linux.
import { spawnSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";

const pdzHome = () => process.env.PDZ_HOME || join(homedir(), ".pdz");

export const gitOut = (args) => {
  const r = spawnSync("git", args, { encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
  if (r.status !== 0) throw new Error(`git ${args[0]} failed: ${(r.stderr || "").trim()}`);
  return r.stdout;
};

export const repoRoot = () => gitOut(["rev-parse", "--show-toplevel"]).trim();

export function warn(text) {
  process.stderr.write(`hook: ${text}\n`);
}

// The harness lives in $PDZ_HOME/harness or ~/.pdz/harness. Without it the harness part is skipped, never faked.
export function harnessScript(name) {
  const file = join(pdzHome(), "harness", "scripts", name);
  if (existsSync(file)) return file;
  warn(`pdz harness not found at ${join(pdzHome(), "harness")}; skipping ${name}. Install it with: npx -y github:pdz1804/pdz-harness install`);
  return null;
}

export function runHarness(name, args, cwd) {
  const file = harnessScript(name);
  if (!file) return 0;
  return spawnSync(process.execPath, [file, ...args], { cwd, stdio: "inherit" }).status ?? 1;
}

export function userSettings() {
  const file = join(pdzHome(), "settings.json");
  if (!existsSync(file)) return {};
  try {
    return JSON.parse(readFileSync(file, "utf8"));
  } catch {
    warn(`${file} is not valid JSON; ignoring it`);
    return {};
  }
}

// Git points GIT_DIR and friends at this repo while a hook runs; tests that make their own repos would use it.
export function clearGitEnv() {
  for (const name of gitOut(["rev-parse", "--local-env-vars"]).split(/\s+/).filter(Boolean)) delete process.env[name];
}

export function packageScripts(root) {
  const file = join(root, "package.json");
  if (!existsSync(file)) return null;
  return JSON.parse(readFileSync(file, "utf8")).scripts ?? {};
}

export function npm(args, cwd) {
  return spawnSync("npm", args, { cwd, stdio: "inherit", shell: true }).status ?? 1;
}
