// Manual-only command sources: load flat commands/*.md and directory-shaped
// commands/<name>/SKILL.md (with optional companion resources), parsing minimal frontmatter.
import { readFile, readdir } from "node:fs/promises";
import path from "node:path";
import { directDirectories } from "./fs-tree.mjs";
import { gitIgnoredPaths } from "./proc.mjs";
import { relative, root } from "./registry.mjs";
import { insideRepo, readSkillResources } from "./skills.mjs";
import { exists } from "./util.mjs";

// Private operator commands are intentionally excluded from Git and npm, while a maintainer
// checkout may still distribute its local copies to generated targets under `--category private`.
export const localCommandOverlays = new Set(["commands/ops-server.md", "commands/ops-swarm/SKILL.md"]);

function toRepoPosix(file) {
  return path.relative(root, file).split(path.sep).join("/");
}

export async function readCommands() {
  const commandsRoot = path.join(root, "commands");
  if (!(await exists(commandsRoot))) return [];

  const entries = await readdir(commandsRoot, { withFileTypes: true });
  const flatFiles = entries
    .filter((entry) => entry.isFile() && entry.name.endsWith(".md"))
    .map((entry) => path.join(commandsRoot, entry.name))
    .sort();
  const filterFlatIgnored = insideRepo(commandsRoot);
  const ignoredFlat = filterFlatIgnored ? gitIgnoredPaths(flatFiles.map(toRepoPosix)) : new Set();

  const commands = [];
  for (const file of flatFiles) {
    const rel = toRepoPosix(file);
    if (filterFlatIgnored && ignoredFlat.has(rel) && !localCommandOverlays.has(rel)) continue;
    const text = await readFile(file, "utf8");
    commands.push(parseCommand(file, text));
  }

  const directories = await directDirectories(commandsRoot);
  const filterDirIgnored = insideRepo(commandsRoot);
  const ignoredDirs = filterDirIgnored && directories.length > 0
    ? gitIgnoredPaths(directories.flatMap((dir) => [`${toRepoPosix(dir)}/`, toRepoPosix(path.join(dir, "SKILL.md"))]))
    : new Set();

  for (const directory of directories) {
    const file = path.join(directory, "SKILL.md");
    const relDir = `${toRepoPosix(directory)}/`;
    const relFile = toRepoPosix(file);
    const isLocalOverlay = localCommandOverlays.has(relFile);
    if (filterDirIgnored && !isLocalOverlay && (ignoredDirs.has(relDir) || ignoredDirs.has(relFile))) {
      continue;
    }
    let text;
    try {
      text = await readFile(file, "utf8");
    } catch (error) {
      if (error.code === "ENOENT") continue;
      throw error;
    }
    const resources = await readSkillResources(directory, file, {
      filterIgnored: insideRepo(directory) && !isLocalOverlay,
    });
    commands.push(parseCommand(file, text, { name: path.basename(directory), resources }));
  }

  return commands.sort(
    (left, right) => left.name.localeCompare(right.name) || left.relativePath.localeCompare(right.relativePath),
  );
}

export function parseCommand(file, text, options = {}) {
  const name = options.name ?? path.basename(file, ".md");
  const resources = options.resources ?? [];
  const metadata = {
    name,
    aliases: [],
    phase: commandPhaseFromName(name),
    description: null,
  };
  const frontmatterErrors = [];
  let body = text;
  let hasFrontmatter = false;

  if (text.startsWith("---\n")) {
    const end = text.indexOf("\n---\n", 4);
    if (end === -1) {
      frontmatterErrors.push("frontmatter not closed");
    } else {
      hasFrontmatter = true;
      const parsed = parseSimpleFrontmatter(text.slice(4, end), frontmatterErrors);
      Object.assign(metadata, parsed);
      body = text.slice(end + 5).replace(/^\s+/, "");
    }
  }

  metadata.name ??= name;
  metadata.aliases ??= [];

  return {
    file,
    relativePath: relative(file),
    name,
    body,
    metadata,
    hasFrontmatter,
    frontmatterErrors,
    resources,
    sourceKind: "commands",
  };
}

export function parseSimpleFrontmatter(text, errors) {
  const out = {};
  const lines = text.split(/\r?\n/);
  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index];
    if (!line.trim()) continue;
    const scalar = line.match(/^([A-Za-z_][A-Za-z0-9_-]*):\s*(.*?)\s*$/);
    if (!scalar) {
      errors.push(`unsupported frontmatter line: ${line}`);
      continue;
    }

    const [, key, rawValue] = scalar;
    if (rawValue === "") {
      const values = [];
      for (let itemIndex = index + 1; itemIndex < lines.length; itemIndex += 1) {
        const item = lines[itemIndex].match(/^\s+-\s*(.*?)\s*$/);
        if (!item) break;
        values.push(parseFrontmatterScalar(item[1]));
        index = itemIndex;
      }
      out[key] = values;
      continue;
    }

    out[key] = parseFrontmatterScalar(rawValue);
  }
  return out;
}

export function parseFrontmatterScalar(value) {
  const trimmed = value.trim();
  if (trimmed === "true") return true;
  if (trimmed === "false") return false;
  if ((trimmed.startsWith('"') && trimmed.endsWith('"')) || (trimmed.startsWith("'") && trimmed.endsWith("'"))) {
    return trimmed.slice(1, -1);
  }
  return trimmed;
}

export function commandPhaseFromName(name) {
  if (name === "boot-concept") return "bootstrap";
  const prefix = name.split("-")[0];
  const map = {
    arch: "decide",
    boot: "observe",
    dev: "build",
    flow: "decide",
    lint: "verify",
    ops: "improve",
    qa: "review",
    ship: "ship",
    verify: "verify",
    workflow: "arbitrate",
  };
  return map[prefix] ?? "misc";
}
