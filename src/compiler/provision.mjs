// Prerequisite provisioning: detect (read-only) each selected MCP service's executable
// requirements + runtime floors, resolve their absolute paths (so IDE launches never depend on an
// interactive shell's PATH), and build a consolidated, per-platform install plan for what is
// missing. Execution (running the recipes) lives in the executor; this module is pure detection +
// planning so the planner can call it in dry-run and headless modes without side effects.
//
// Detection is deliberately strict: an existing path only counts when it is a regular, executable
// file (a directory or a non-executable file is not a usable launch binary), and a declared runtime
// floor is checked against the resolved binary.
// Each platform's recipes are ordered alternatives: the planner selects the first whose `requires`
// command is present (or that declares none), so Linux picks the actual package manager instead of
// assuming apt.
import { spawnSync } from "node:child_process";
import { accessSync, constants, statSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { expandHome } from "./util.mjs";

export const PLATFORM = process.platform; // "darwin" | "linux" | "win32"

// Windows decides executability by extension, not by a permission bit: only a name ending in a
// PATHEXT entry is launchable. The OS value wins when present; the fallback is the conservative
// core set (a machine-agnostic default must not invent script-host extensions). Extensions are
// parsed with the win32 API so a backslash path is split correctly even when this runs on POSIX.
const DEFAULT_PATHEXT = ".COM;.EXE;.BAT;.CMD";
function windowsExtensions(env) {
  return (env.PATHEXT || DEFAULT_PATHEXT).split(";").map((ext) => ext.trim().toLowerCase()).filter(Boolean);
}
function hasWindowsExecutableExtension(target, env) {
  const ext = path.win32.extname(target).toLowerCase();
  return ext !== "" && windowsExtensions(env).includes(ext);
}

function isRegularFile(target) {
  try {
    return statSync(target).isFile();
  } catch {
    return false;
  }
}

// A usable launch binary must be a regular file the OS will actually execute: on POSIX
// execute access for the current user, on Windows a PATHEXT extension. A directory, a non-executable
// regular file, and (on Windows) an extensionless or non-PATHEXT file are all not usable — so a declared POSIX-style
// location such as `~/.local/bin/uv` is correctly rejected on Windows instead of reading satisfied.
// Only the executability rule is platform-driven; path mechanics stay native (on real Windows the
// native path API is already the win32 one), so this is testable against a real filesystem.
export function isExecutableFile(target, platform = PLATFORM, env = process.env) {
  let info;
  try {
    info = statSync(target); // follows symlinks: a symlink to a real executable resolves correctly
  } catch {
    return false;
  }
  if (!info.isFile()) return false;
  if (platform === "win32") return hasWindowsExecutableExtension(target, env);
  // The OS's own answer for this user: a bit set only for group or other (0655) would pass a mode
  // test while launching the file fails with EACCES.
  try {
    accessSync(target, constants.X_OK);
    return true;
  } catch {
    return false;
  }
}

// Dependency-free PATH resolution (no `which`/`command -v` subshell): scan PATH, honoring PATHEXT
// on Windows, and accept only an executable regular file. An input that is already a path is
// returned when it is itself executable. Returns an absolute path or null. This is the same
// resolution the wrapper needs, so the config can point at a real binary.
export function whichSync(command, { platform = PLATFORM, env = process.env } = {}) {
  if (command.includes("/") || command.includes("\\")) {
    return isExecutableFile(command, platform, env) ? path.resolve(command) : null;
  }
  const dirs = (env.PATH || "").split(path.delimiter).filter(Boolean);
  // On Windows a bare name is probed with each PATHEXT suffix; a name that already carries one
  // (e.g. "node.exe") is also probed as-is, so an explicit extension is not double-suffixed.
  const exts = platform === "win32"
    ? [...(hasWindowsExecutableExtension(command, env) ? [""] : []), ...windowsExtensions(env)]
    : [""];
  for (const dir of dirs) {
    for (const ext of exts) {
      const candidate = path.join(dir, command + ext);
      if (isExecutableFile(candidate, platform, env)) return path.resolve(candidate);
    }
  }
  return null;
}

// The launch name a resolved binary provides, for comparison against a registry command. Windows
// binaries carry a PATHEXT extension the registry name never has (`npx` → `npx.cmd`, `uv` →
// `uv.exe`), so it is stripped there; on POSIX this is just the file name.
export function launchNameOf(target, platform = PLATFORM, env = process.env) {
  const base = (platform === "win32" ? path.win32 : path).basename(target);
  if (platform !== "win32") return base;
  const ext = path.win32.extname(base).toLowerCase();
  return ext && windowsExtensions(env).includes(ext) ? base.slice(0, -ext.length) : base;
}

// Read a binary's `--version` (e.g. node) and normalize to a bare "x.y.z". Null on any failure.
export function binaryVersion(binPath) {
  try {
    const res = spawnSync(binPath, ["--version"], { encoding: "utf8" });
    if (res.status !== 0 || typeof res.stdout !== "string") return null;
    const match = res.stdout.match(/(\d+)\.(\d+)\.(\d+)/);
    return match ? `${match[1]}.${match[2]}.${match[3]}` : null;
  } catch {
    return null;
  }
}

// Compare a bare version against a ">=x.y.z" floor. Unknown/malformed inputs fail closed (false).
export function satisfiesFloor(actual, floor) {
  const f = /^>=(\d+)\.(\d+)\.(\d+)$/.exec(floor ?? "");
  const a = /^(\d+)\.(\d+)\.(\d+)$/.exec(actual ?? "");
  if (!f || !a) return false;
  for (let i = 1; i <= 3; i += 1) {
    const av = Number(a[i]);
    const fv = Number(f[i]);
    if (av > fv) return true;
    if (av < fv) return false;
  }
  return true;
}

// Choose the applicable recipe for a platform from its ordered alternatives: the first whose
// `requires` command resolves on PATH (or that declares no `requires`). Returns null when the
// platform has no alternative that can run here (e.g. Linux with none of apt/dnf/pacman/zypper) —
// a genuine "cannot provision here" that surfaces as a blocker for a required prerequisite.
export function selectRecipe(candidates, { platform = PLATFORM, env = process.env } = {}) {
  for (const candidate of candidates ?? []) {
    if (!candidate.requires || whichSync(candidate.requires, { platform, env })) return candidate;
  }
  return null;
}

// Detect one prerequisite (read-only): resolve its executable path (explicit locations first, then
// PATH) and check any runtime floor against the resolved binary. Returns the selected recipe
// alternative for the current platform when it is missing/unsatisfied (null when nothing here can
// install it).
export function detectPrerequisite(prereq, { platform = PLATFORM, homedir = os.homedir(), env = process.env, execPath = process.execPath, cwd = process.cwd() } = {}) {
  const detect = prereq.detect ?? {};
  const declaresPath = (detect.paths?.length ?? 0) > 0 || Boolean(detect.command);
  let resolvedPath = null;
  for (const candidate of detect.paths ?? []) {
    const abs = expandHome(candidate, homedir);
    if (isExecutableFile(abs, platform, env)) { resolvedPath = abs; break; }
  }
  if (!resolvedPath && detect.command) resolvedPath = whichSync(detect.command, { platform, env });
  // The Node runtime itself is also the Node running this CLI, which the MCP shims pin, so a PATH
  // without node (a GUI or minimal shell) still has a runtime and no recipe installs another.
  const nodeItself = detect.command === "node";
  if (!resolvedPath && nodeItself && isExecutableFile(execPath, platform, env)) resolvedPath = execPath;
  const pathOk = declaresPath ? resolvedPath !== null : true;

  const declaresFiles = (detect.files?.length ?? 0) > 0;
  let resolvedFile = null;
  for (const candidate of detect.files ?? []) {
    const abs = detect.dir_env && env[detect.dir_env] !== undefined
      ? path.join(path.resolve(cwd, env[detect.dir_env]), path.win32.basename(candidate))
      : expandHome(candidate, homedir);
    if (isRegularFile(abs)) { resolvedFile = abs; break; }
  }
  const filesOk = declaresFiles ? resolvedFile !== null : true;

  let nodeActual = null;
  let nodeOk = true;
  if (detect.node) {
    // Prefer the resolved runtime binary, the CLI's own Node when the floor is on Node itself and PATH
    // has none; a tool such as npx runs on PATH's node.
    const probe = resolvedPath && (nodeItself || /node(\.exe)?$/.test(resolvedPath)) ? resolvedPath : whichSync("node", { platform, env });
    nodeActual = probe ? binaryVersion(probe) : null;
    nodeOk = satisfiesFloor(nodeActual, detect.node);
  }

  const satisfied = pathOk && filesOk && nodeOk;
  const candidates = prereq.recipes?.[platform] ?? [];
  return {
    id: prereq.id,
    kind: prereq.kind,
    optional: prereq.optional === true,
    launchArg: prereq.launch_arg ?? null,
    satisfied,
    resolvedPath,
    resolvedFile,
    nodeFloor: detect.node ?? null,
    nodeActual,
    nodeOk,
    recipe: satisfied ? null : selectRecipe(candidates, { platform, env }),
    recipeCandidates: candidates.length,
  };
}

// Build the provisioning status for the selected services. `serviceEntries` are [id, service]
// pairs (only services with a `provisioning` block contribute). Returns per-service detection with
// the missing prerequisites' selected recipes, in dependency order (registry order: tools/runtimes
// before the binary that needs them).
export function provisioningStatus(serviceEntries, options = {}) {
  const services = [];
  for (const [id, service] of serviceEntries) {
    if (!service.provisioning) continue;
    services.push({ id, prerequisites: service.provisioning.prerequisites.map((prereq) => detectPrerequisite(prereq, options)) });
  }
  return services;
}

// The missing required prerequisites across all services that have no runnable recipe on this
// platform — an install cannot complete them, so they must fail the run (headless) or be surfaced
// as blockers. "No runnable recipe" covers both an undeclared platform and a declared platform
// whose alternatives all require an absent package manager.
export function unrecipedRequired(status, platform = PLATFORM) {
  const blockers = [];
  for (const service of status) {
    for (const prereq of service.prerequisites) {
      if (!prereq.satisfied && !prereq.optional && !prereq.recipe) {
        blockers.push({ service: service.id, id: prereq.id, platform });
      }
    }
  }
  return blockers;
}

// The ordered list of install actions (missing, has a runnable recipe) — each with its service, the
// selected step, and whether it needs elevation. Optional-missing prerequisites are included so the
// plan surfaces them, flagged optional.
export function provisioningActions(status) {
  const actions = [];
  for (const service of status) {
    for (const prereq of service.prerequisites) {
      if (prereq.satisfied || !prereq.recipe) continue;
      const step = prereq.recipe;
      actions.push({
        service: service.id,
        prerequisite: prereq.id,
        optional: prereq.optional,
        run: step.run,
        cwd: step.cwd ?? null,
        elevation: step.elevation === true,
        source: step.source,
      });
    }
  }
  return actions;
}

// Human-readable plan lines (names + sources + elevation only; never secrets). One line per
// prerequisite of each selected provisioned service.
export function formatProvisioningPlan(status) {
  const lines = [];
  for (const service of status) {
    for (const prereq of service.prerequisites) {
      if (prereq.satisfied) {
        const shownPath = prereq.resolvedPath ?? prereq.resolvedFile;
        lines.push(`  ${service.id}: ${prereq.id} ok${shownPath ? ` (${shownPath})` : ""}`);
      } else if (prereq.recipe) {
        const elevated = prereq.recipe.elevation ? " [needs elevation]" : "";
        lines.push(`  ${service.id}: ${prereq.id} MISSING → ${prereq.recipe.source}${elevated}${prereq.optional ? " (optional)" : ""}`);
      } else {
        const why = prereq.nodeFloor && !prereq.nodeOk
          ? `needs node ${prereq.nodeFloor} (found ${prereq.nodeActual ?? "none"})`
          : prereq.recipeCandidates > 0
            ? "no supported package manager found"
            : "no recipe for this platform";
        lines.push(`  ${service.id}: ${prereq.id} MISSING → ${why}${prereq.optional ? " (optional)" : ""}`);
      }
    }
  }
  return lines;
}
