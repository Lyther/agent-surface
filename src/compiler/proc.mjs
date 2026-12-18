// Subprocess helpers: git queries. Thin wrappers over spawnSync so callers
// don't repeat encoding/cwd/error handling.
import { spawnSync } from "node:child_process";
import { realpathSync } from "node:fs";
import path from "node:path";
import { root } from "./registry.mjs";

export function gitSubmoduleStatusMap() {
  const result = spawnSync("git", ["submodule", "status"], { encoding: "utf8", cwd: root });
  if (result.status !== 0 || !result.stdout) return new Map();
  const map = new Map();
  for (const line of result.stdout.split("\n")) {
    const match = line.match(/^[+\-U ]?([0-9a-f]{40})\s+(\S+)/);
    if (match) map.set(match[2], match[1]);
  }
  return map;
}

export function gitStagedGitlinkMap() {
  const result = spawnSync("git", ["ls-files", "--stage", "external"], { encoding: "utf8", cwd: root });
  if (result.status !== 0 || !result.stdout) return new Map();
  const map = new Map();
  for (const line of result.stdout.split("\n")) {
    const match = line.match(/^160000 ([0-9a-f]{40}) \d+\t(.+)$/);
    if (match) map.set(match[2], match[1]);
  }
  return map;
}

export function gitValue(args) {
  const result = spawnSync("git", args, { encoding: "utf8" });
  if (result.status !== 0) return null;
  return result.stdout.trim() || null;
}

let cachedRepoRootMatch;

function isRepoRoot() {
  if (cachedRepoRootMatch !== undefined) return cachedRepoRootMatch;
  const topLevel = spawnSync("git", ["rev-parse", "--show-toplevel"], {
    cwd: root,
    encoding: "utf8",
  });
  if (topLevel.status !== 0) {
    cachedRepoRootMatch = false;
    return false;
  }
  try {
    cachedRepoRootMatch = realpathSync(topLevel.stdout.trim()) === realpathSync(root);
  } catch {
    cachedRepoRootMatch = false;
  }
  return cachedRepoRootMatch;
}

export function gitIgnoredPaths(paths, { spawn = spawnSync } = {}) {
  if (paths.length === 0 || !isRepoRoot()) return new Set();
  const input = `${paths.join("\0")}\0`;
  const maxBuffer = Math.max(16 * 1024 * 1024, Buffer.byteLength(input, "utf8") + 65536);
  const result = spawn("git", ["check-ignore", "--stdin", "-z"], {
    cwd: root,
    encoding: "utf8",
    input,
    maxBuffer,
  });
  if (result.error) {
    throw new Error(`git check-ignore failed: ${result.error.message}`, { cause: result.error });
  }
  if (![0, 1].includes(result.status)) {
    const detail = result.stderr?.trim() || `exit ${result.status}`;
    throw new Error(`git check-ignore failed (${detail})`);
  }
  return new Set((result.stdout ?? "").split("\0").filter(Boolean));
}
