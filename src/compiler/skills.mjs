// Canonical Agent Skills: load direct skills/<name>/SKILL.md entries and parse
// their standard frontmatter. Validation lives in the check layer.
import { readFile, stat } from "node:fs/promises";
import path from "node:path";
import { directDirectories, filesUnder } from "./fs-tree.mjs";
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
]);
export const localSkillOverlays = new Set(localSkillOverlayCompanions.keys());

export async function readSkills() {
  return readSkillsUnder(path.join(root, "skills"), { filterIgnored: true, allowLocalOverlays: true });
}

export async function readPackSkills(packSkillRoot = path.join(root, "mcps", "grimoire", "skills")) {
  return readSkillsUnder(packSkillRoot, { filterIgnored: insideRepo(packSkillRoot) });
}

async function readDeclaredOverlayResources(directory, declaredPaths) {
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
    const resources = isLocalOverlay
      ? await readDeclaredOverlayResources(directory, localSkillOverlayCompanions.get(relFile))
      : await readSkillResources(directory, file, { filterIgnored });
    skills.push({ ...parseSkill(file, text), resources });
  }

  return skills.sort((left, right) => left.name.localeCompare(right.name));
}

export async function readSkillResources(directory, skillFile, { filterIgnored = false } = {}) {
  const candidates = await filesUnder(directory, SKILL_RESOURCE_EXTENSIONS, {
    shouldSkipDir: filterIgnored ? (dir) => gitIgnoredPaths([`${toRepoPosix(dir)}/`]).size > 0 : undefined,
  });
  const ignored = filterIgnored ? gitIgnoredPaths(candidates.map(toRepoPosix)) : new Set();
  const resources = [];
  for (const file of candidates) {
    if (file === skillFile) continue;
    if (filterIgnored && ignored.has(toRepoPosix(file))) continue;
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
  return resources;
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
