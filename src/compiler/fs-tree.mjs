// Source-tree traversal: list files by extension and enumerate directories, skipping the
// generated/VCS trees. Pure walkers over the repo root; no parsing, no state.
import { readdir } from "node:fs/promises";
import path from "node:path";
import { root } from "./registry.mjs";
import { exists } from "./util.mjs";

export async function files(dir, extensions, keep) {
  const base = path.join(root, dir);
  if (!(await exists(base))) return [];

  return filesUnder(base, extensions, keep);
}

const SKIPPED_TREE_DIRS = new Set([".git", "dist", "node_modules", ".agent-surface"]);

// Goes level by level: `keep` gets the paths of one level and returns those to go on with, so a folder it
// leaves out is never opened.
export async function filesUnder(base, extensions, keep = (paths) => paths) {
  const out = [];
  let folders = [base];
  while (folders.length > 0) {
    const level = new Map();
    for (const entry of (await Promise.all(folders.map((folder) => readdir(folder, { withFileTypes: true })))).flat()) {
      const admitted = entry.isDirectory()
        ? !SKIPPED_TREE_DIRS.has(entry.name)
        : entry.isFile() && (extensions.includes(path.extname(entry.name)) || extensions.includes(entry.name));
      if (admitted) level.set(path.join(entry.parentPath, entry.name), entry);
    }
    const kept = keep([...level.keys()]);
    out.push(...kept.filter((file) => level.get(file).isFile()));
    folders = kept.filter((file) => level.get(file).isDirectory());
  }
  return out.sort();
}

export async function directDirectories(base) {
  if (!(await exists(base))) return [];

  const entries = await readdir(base, { withFileTypes: true });
  return entries
    .filter((entry) => entry.isDirectory())
    .map((entry) => path.join(base, entry.name))
    .sort();
}
