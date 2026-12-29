// The executables a registry service needs: where each one is on this machine, and the launch command
// that gives a host config. A host starts an MCP server without a shell and often with a minimal
// PATH, so its config carries the absolute path found here, never a bare name.
import { accessSync, constants, statSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { expandHome } from "./util.mjs";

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

// A usable launch binary must be a regular file the OS will actually execute: on POSIX
// execute access for the current user, on Windows a PATHEXT extension. A directory, a non-executable
// regular file, and (on Windows) an extensionless or non-PATHEXT file are all not usable — so a declared POSIX-style
// location such as `~/.local/bin/rea` is correctly rejected on Windows instead of counting as found.
// Only the executability rule is platform-driven; path mechanics stay native (on real Windows the
// native path API is already the win32 one), so this is testable against a real filesystem.
export function isExecutableFile(target, platform = process.platform, env = process.env) {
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
export function whichSync(command, { platform = process.platform, env = process.env } = {}) {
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
// binaries carry a PATHEXT extension the registry name never has (`npx` → `npx.cmd`, `rea` →
// `rea.cmd`), so it is stripped there; on POSIX this is just the file name.
export function launchNameOf(target, platform = process.platform, env = process.env) {
  const base = (platform === "win32" ? path.win32 : path).basename(target);
  if (platform !== "win32") return base;
  const ext = path.win32.extname(base).toLowerCase();
  return ext && windowsExtensions(env).includes(ext) ? base.slice(0, -ext.length) : base;
}

/**
 * What this machine has of a service's prerequisites: the `missing` ones and, from the others, the
 * absolute `command` its config launches and the `args` that point it at the rest, such as a
 * browser's path. A prerequisite is looked up in its declared paths, then as a command on PATH.
 */
export function checkPrerequisites(service, { platform = process.platform, homedir = os.homedir(), env = process.env } = {}) {
  const located = (service.prerequisites ?? []).map((prerequisite) => {
    const { command, paths = [] } = prerequisite;
    const declared = paths.map((candidate) => expandHome(candidate, homedir)).find((candidate) => isExecutableFile(candidate, platform, env));
    return { ...prerequisite, file: declared ?? (command ? whichSync(command, { platform, env }) : null) };
  });
  const found = located.filter((item) => item.file !== null);
  // Compared by launch name, so a Windows binary (npx.cmd) still matches its registry command.
  const launchName = service.mcp && launchNameOf(service.mcp.server.command, platform, env);
  return {
    missing: located.filter((item) => item.file === null),
    command: found.find((item) => launchNameOf(item.file, platform, env) === launchName)?.file,
    args: found.flatMap((item) => (item.launch_arg ? [item.launch_arg, item.file] : [])),
  };
}
