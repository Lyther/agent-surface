// Canonical Agent Skills: load direct skills/<name>/SKILL.md entries and parse
// their standard frontmatter. Validation lives in the check layer.
import { readFile, readdir, stat } from "node:fs/promises";
import path from "node:path";
import { directDirectories, SKIPPED_TREE_DIRS } from "./fs-tree.mjs";
import { parseSimpleFrontmatter } from "./commands.mjs";
import { gitIgnoredPaths } from "./proc.mjs";
import { relative, root } from "./registry.mjs";

// A skill is a directory, so it may carry the material its SKILL.md references. Companion files are
// admitted by the same extension allowlist the external packs use and read as UTF-8 text: what ships
// is reviewable source, and binary assets are simply not carried rather than carried unverified. A bare
// NOTICE is admitted because Apache-2.0 requires a redistribution to carry the work's NOTICE file.
export const SKILL_RESOURCE_EXTENSIONS = [".md", ".mdx", ".json", ".yaml", ".yml", ".toml", ".txt", ".html", ".css", ".svg", ".sh", ".py", ".js", ".cjs", ".mjs", ".ts", ".ps1", "LICENSE", "NOTICE"];

function toRepoPosix(file) {
  return path.relative(root, file).split(path.sep).join("/");
}

export function insideRepo(dir) {
  const rel = path.relative(root, dir);
  return rel === "" || (!rel.startsWith("..") && !path.isAbsolute(rel));
}

// Private operator skills are intentionally excluded from Git and npm, while a maintainer checkout
// may distribute its local copies under `--category private`. Each overlay declares its exact
// companion payload narrowly so unrelated local notes, drafts, or editor files are never opened or copied.
export const localSkillOverlayCompanions = new Map([
  ["skills/ops-server/SKILL.md", new Set()],
  ["skills/ops-swarm/SKILL.md", new Set([
    "references/report-template.md",
    "references/runtime-catalog.md",
    "references/runtime-launch.md",
  ])],
  ["skills/pentest-vuln-ctf/SKILL.md", new Set([
    "references/historical-experiences.md",
    "references/ttps-cloud.md",
    "references/ttps-linux.md",
    "references/ttps-macos-ics.md",
    "references/ttps-recon-ti.md",
    "references/ttps-windows.md",
  ])],
]);
export const localSkillOverlays = new Set(localSkillOverlayCompanions.keys());

export async function readSkills() {
  return readSkillsUnder(path.join(root, "skills"), { filterIgnored: true, allowLocalOverlays: true });
}

export async function readPackSkills(packSkillRoot = path.join(root, "mcps", "grimoire", "skills")) {
  return readSkillsUnder(packSkillRoot, { filterIgnored: insideRepo(packSkillRoot) });
}

export async function readDeclaredOverlayResources(directory, declaredPaths) {
  const resources = [];
  for (const resourcePath of [...declaredPaths].sort()) {
    const file = path.join(directory, ...resourcePath.split("/"));
    let text;
    try {
      text = await readFile(file, "utf8");
    } catch (error) {
      if (error.code === "ENOENT") continue;
      throw error;
    }
    resources.push({
      file,
      relativePath: relative(file),
      resourcePath,
      text,
      executable: ((await stat(file)).mode & 0o111) !== 0,
    });
  }
  return resources;
}

async function readSkillsUnder(skillRoot, { filterIgnored = false, allowLocalOverlays = false } = {}) {
  const skills = [];

  let directories;
  try {
    directories = await directDirectories(skillRoot);
  } catch (error) {
    if (error.code === "ENOENT") return [];
    throw error;
  }

  let ignored = new Set();
  if (filterIgnored && directories.length > 0) {
    const probes = directories.flatMap((dir) => [`${toRepoPosix(dir)}/`, toRepoPosix(path.join(dir, "SKILL.md"))]);
    ignored = gitIgnoredPaths(probes);
  }

  const loaded = [];
  for (const directory of directories) {
    const file = path.join(directory, "SKILL.md");
    const relDir = `${toRepoPosix(directory)}/`;
    const relFile = toRepoPosix(file);
    const isLocalOverlay = allowLocalOverlays && localSkillOverlays.has(relFile);
    if (filterIgnored && !isLocalOverlay && (ignored.has(relDir) || ignored.has(relFile))) {
      continue;
    }
    let text;
    try {
      text = await readFile(file, "utf8");
    } catch (error) {
      if (error.code === "ENOENT") continue;
      throw error;
    }
    loaded.push({ directory, file, relFile, isLocalOverlay, parsed: parseSkill(file, text) });
  }

  const regularEntries = loaded
    .filter((entry) => !entry.isLocalOverlay)
    .map(({ directory, file }) => ({ directory, skillFile: file }));
  const batchedResources = await readBatchedSkillResources(regularEntries, { filterIgnored });

  for (const entry of loaded) {
    const resources = entry.isLocalOverlay
      ? await readDeclaredOverlayResources(entry.directory, localSkillOverlayCompanions.get(entry.relFile))
      : batchedResources.get(entry.directory) ?? [];
    skills.push({ ...entry.parsed, resources });
  }

  return skills.sort((left, right) => left.name.localeCompare(right.name));
}

export async function readBatchedSkillResources(entries, { filterIgnored = false } = {}) {
  const results = new Map(entries.map(({ directory }) => [directory, []]));
  if (entries.length === 0) return results;

  let frontier = entries.map(({ directory, skillFile }) => ({ dir: directory, rootDir: directory, skillFile }));
  const candidates = [];

  while (frontier.length > 0) {
    const dirEntriesList = await Promise.all(
      frontier.map((item) => readdir(item.dir, { withFileTypes: true })),
    );
    const levelSubDirs = [];
    for (let index = 0; index < frontier.length; index += 1) {
      const item = frontier[index];
      for (const entry of dirEntriesList[index]) {
        if (SKIPPED_TREE_DIRS.has(entry.name)) continue;
        const full = path.join(item.dir, entry.name);
        if (entry.isDirectory()) {
          levelSubDirs.push({ dir: full, rootDir: item.rootDir, skillFile: item.skillFile });
          continue;
        }
        if (
          entry.isFile()
          && full !== item.skillFile
          && (SKILL_RESOURCE_EXTENSIONS.includes(path.extname(full)) || SKILL_RESOURCE_EXTENSIONS.includes(entry.name))
        ) {
          candidates.push({ rootDir: item.rootDir, file: full });
        }
      }
    }
    if (levelSubDirs.length > 0 && filterIgnored) {
      const ignoredDirs = gitIgnoredPaths(levelSubDirs.map(({ dir }) => `${toRepoPosix(dir)}/`));
      frontier = levelSubDirs.filter(({ dir }) => !ignoredDirs.has(`${toRepoPosix(dir)}/`));
    } else {
      frontier = levelSubDirs;
    }
  }

  const ignoredFiles = filterIgnored && candidates.length > 0
    ? gitIgnoredPaths(candidates.map(({ file }) => toRepoPosix(file)))
    : new Set();

  const filesByRoot = new Map(entries.map(({ directory }) => [directory, []]));
  for (const { rootDir, file } of candidates) {
    if (filterIgnored && ignoredFiles.has(toRepoPosix(file))) continue;
    filesByRoot.get(rootDir).push(file);
  }

  for (const [directory, files] of filesByRoot) {
    files.sort();
    const resources = [];
    for (const file of files) {
      // POSIX separators: this is the path the skill body references and the suffix of the installed
      // output, so it must read the same way on every platform.
      const resourcePath = path.relative(directory, file).split(path.sep).join("/");
      resources.push({
        file,
        relativePath: relative(file),
        resourcePath,
        text: await readFile(file, "utf8"),
        // Carried so a referenced script stays runnable where the filesystem expresses that bit.
        executable: ((await stat(file)).mode & 0o111) !== 0,
      });
    }
    results.set(directory, resources);
  }
  return results;
}

export function parseSkill(file, text) {
  const name = path.basename(path.dirname(file));
  const metadata = {};
  const frontmatterErrors = [];
  let body = text;
  let hasFrontmatter = false;

  if (text.startsWith("---\n")) {
    const end = text.indexOf("\n---\n", 4);
    if (end === -1) {
      frontmatterErrors.push("frontmatter not closed");
    } else {
      hasFrontmatter = true;
      Object.assign(metadata, parseSimpleFrontmatter(text.slice(4, end), frontmatterErrors));
      body = text.slice(end + 5).replace(/^\s+/, "");
    }
  }

  return {
    file,
    relativePath: relative(file),
    name,
    text,
    body,
    metadata,
    hasFrontmatter,
    frontmatterErrors,
    sourceKind: "skills",
  };
}
