// Shared build steps for the first-party MCP installers: verify the Node floor, then install
// dependencies and compile, on whatever platform the installer is running on.
//
// The installers themselves run under Node — which both MCPs already require — so the same script
// serves POSIX and Windows instead of a shell script plus a PowerShell translation that would drift
// apart. npm's console entry point is a batch shim on Windows, which Node refuses to spawn
// directly, so every command goes through the launcher's own cmd.exe routing.
import { spawnSync } from "node:child_process";
import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, statSync } from "node:fs";
import path from "node:path";
import { launchSpec } from "./mcp-env-launch.mjs";
import { whichSync } from "./prerequisites.mjs";

export const NODE_FLOOR = "22.17";

export function meetsNodeFloor(version = process.versions.node) {
  const [major, minor] = version.split(".").map(Number);
  return major > 22 || (major === 22 && minor >= 17);
}

// A globally disabled TLS check must not silently extend to fetching dependencies: drop it for the
// child rather than inheriting whatever the operator's shell exports.
export function installEnv(base = process.env) {
  const env = { ...base };
  delete env.NODE_TLS_REJECT_UNAUTHORIZED;
  return env;
}

/** Run a command, streaming its output, and fail the installer if it does not succeed. */
export function run(command, args, { cwd, env = installEnv(), label = command } = {}) {
  const spec = launchSpec(command, args);
  const result = spawnSync(spec.file, spec.args, { cwd, env, stdio: "inherit", ...spec.options });
  if (result.error) throw new Error(`${label} could not run: ${result.error.message}`);
  if (result.status !== 0) throw new Error(`${label} failed (exit ${result.status ?? result.signal})`);
}

/** Resolve npm to an absolute path so the build never depends on how the shell spells it. */
export function resolveNpm() {
  const npm = whichSync("npm");
  if (!npm) throw new Error("npm is required to build the first-party MCPs but was not found on PATH");
  return npm;
}

const STAGED_DIST = "dist.next";
const RETIRED_DIST = "dist.prev";
const STAGED_NPM = ".npm-stage";
const RETIRED_MODULES = "node_modules.prev";
// What a build and the package's own tests write beside the sources.
const BUILD_OUTPUT = new Set(["dist", "dist-test", "node_modules", STAGED_DIST, RETIRED_DIST, STAGED_NPM, RETIRED_MODULES]);

// The newest date in a file or folder tree. A folder's own date counts: removing a file changes nothing
// else. Links inside are not followed, as in Grimoire's indexer, because one can lead back up the tree.
function newestChange(target) {
  const info = statSync(target, { throwIfNoEntry: false });
  if (!info?.isDirectory()) return info?.mtimeMs ?? 0;
  const entries = readdirSync(target, { withFileTypes: true }).filter((entry) => !entry.isSymbolicLink());
  return Math.max(info.mtimeMs, ...entries.map((entry) => newestChange(path.join(target, entry.name))));
}

/**
 * Whether `launcher` runs anything but a build of the package as it is now: one in another folder, such as
 * the one this checkout was moved from, one whose entry points or dependencies a clean removed, or one from
 * before the package or a path its build `alsoReads` changed. The launcher is written last, so its date is
 * that of the last finished build. The path is compared from its opening quote, because the end of a longer
 * one can look the same, and without case, because Windows shells spell a drive letter both ways.
 */
export function isBuildOutdated(packageDir, launcher, alsoReads) {
  if (!readFileSync(launcher, "utf8").toLowerCase().includes(`"${packageDir}${path.sep}`.toLowerCase())) return true;
  const manifest = JSON.parse(readFileSync(path.join(packageDir, "package.json"), "utf8"));
  if (![path.join(packageDir, "node_modules"), ...Object.values(binEntries(packageDir, manifest))].every((output) => existsSync(output))) return true;
  const builtAt = statSync(launcher).mtimeMs;
  const sources = readdirSync(packageDir).filter((name) => !BUILD_OUTPUT.has(name)).map((name) => path.join(packageDir, name));
  return [...sources, ...alsoReads].some((source) => newestChange(source) > builtAt);
}

/**
 * `npm ci` when a lockfile is present (reproducible), `npm install` otherwise, staged inside
 * `.npm-stage` so a failed install never deletes the live `node_modules` or breaks the running
 * launcher. After dependencies succeed, compile into `.next` and publish atomically as `dist`.
 */
export function installAndBuild(packageDir, { npm = resolveNpm() } = {}) {
  const locked = existsSync(path.join(packageDir, "package-lock.json"));
  const stageDir = path.join(packageDir, STAGED_NPM);
  const modules = path.join(packageDir, "node_modules");
  const stagedModules = path.join(stageDir, "node_modules");
  const retiredModules = path.join(packageDir, RETIRED_MODULES);
  const staged = path.join(packageDir, STAGED_DIST);
  const rmRetry = (target) => rmSync(target, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });

  rmRetry(stageDir);
  mkdirSync(stageDir, { recursive: true });
  for (const name of ["package.json", "package-lock.json", ".npmrc"]) {
    const src = path.join(packageDir, name);
    if (existsSync(src)) copyFileSync(src, path.join(stageDir, name));
  }

  try {
    run(npm, [locked ? "ci" : "install"], { cwd: stageDir, label: `npm ${locked ? "ci" : "install"}` });
  } catch (error) {
    rmRetry(stageDir);
    throw error;
  }

  // Clear stale build and backup directories before touching live `node_modules` so a cleanup
  // error here fails with the previous dependencies and build still paired and active.
  try {
    rmRetry(retiredModules);
    rmRetry(staged);
  } catch (error) {
    try { rmRetry(stageDir); } catch { /* keep the primary cleanup error */ }
    throw error;
  }

  const hadModules = existsSync(modules);
  if (hadModules) renameSync(modules, retiredModules);
  try {
    if (existsSync(stagedModules)) renameSync(stagedModules, modules);
    run(npm, ["run", "build", "--", "--outDir", STAGED_DIST], { cwd: packageDir, label: "npm run build" });
    publishBuild(packageDir);
  } catch (error) {
    try {
      rmRetry(modules);
    } finally {
      if (hadModules && !existsSync(modules) && existsSync(retiredModules)) {
        renameSync(retiredModules, modules);
      }
    }
    try { rmRetry(staged); } catch { /* preserve primary build/publish error after restoring modules */ }
    try { rmRetry(stageDir); } catch { /* preserve primary build/publish error after restoring modules */ }
    throw error;
  }
  // Publication succeeded: `dist` and `node_modules` are now a paired set, so post-publish cleanup
  // errors never roll `node_modules` back onto the old dependencies while new `dist` stays live.
  let cleanupError = null;
  for (const retired of [stageDir, path.join(packageDir, RETIRED_DIST), retiredModules]) {
    try {
      rmRetry(retired);
    } catch (error) {
      cleanupError ??= error;
    }
  }
  if (cleanupError) throw cleanupError;
}

/** Swap the staged build in for `dist`; restore the previous one if the swap fails. */
function publishBuild(packageDir) {
  const dist = path.join(packageDir, "dist");
  const staged = path.join(packageDir, STAGED_DIST);
  const retired = path.join(packageDir, RETIRED_DIST);
  rmSync(retired, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
  const hadDist = existsSync(dist);
  if (hadDist) renameSync(dist, retired);
  try {
    renameSync(staged, dist);
  } catch (error) {
    if (hadDist) renameSync(retired, dist);
    throw new Error(`could not publish ${staged} as ${dist}: ${error.message}`, { cause: error });
  }
}

/** The bin map from a package manifest, resolved to absolute entry paths. */
export function binEntries(packageDir, manifest) {
  return Object.fromEntries(
    Object.entries(manifest.bin ?? {}).map(([name, rel]) => [name, path.join(packageDir, rel)]),
  );
}

export function assertNodeFloor(name) {
  if (meetsNodeFloor()) return;
  throw new Error(`${name} needs Node >=${NODE_FLOOR} for node:sqlite; this installer is running on ${process.version}`);
}
