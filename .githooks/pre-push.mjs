// Types and unit tests, once the app exists. Before package.json there is nothing to run.
import { clearGitEnv, npm, packageScripts, repoRoot } from "./lib.mjs";

const root = repoRoot();
clearGitEnv();

if (packageScripts(root) === null) process.exit(0);
process.exit(npm(["run", "typecheck"], root) === 0 && npm(["test"], root) === 0 ? 0 : 1);
