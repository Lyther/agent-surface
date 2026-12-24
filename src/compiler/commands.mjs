// Manual-only command sources: load flat commands/*.md and directory-shaped
// commands/<name>/SKILL.md (with optional companion resources), parsing minimal frontmatter.
import { readFile, readdir } from "node:fs/promises";
import path from "node:path";
import { directDirectories } from "./fs-tree.mjs";
import { gitIgnoredPaths } from "./proc.mjs";
import { relative, root } from "./registry.mjs";
import { insideRepo, readBatchedSkillResources, readDeclaredOverlayResources } from "./skills.mjs";
import { exists } from "./util.mjs";

// Private operator commands are intentionally excluded from Git and npm, while a maintainer
// checkout may distribute its local copies under `--category private`. Each overlay declares its
// exact companion payload narrowly so local scripts, drafts, or editor files are never copied.
export const localCommandOverlayCompanions = new Map([
  ["commands/pentest-init/SKILL.md", new Set()],
  ["commands/pentest-report/SKILL.md", new Set([
    "references/report-profiles.md",
  ])],
]);
export const localCommandOverlays = new Set(localCommandOverlayCompanions.keys());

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
  const directories = await directDirectories(commandsRoot);
  const filterIgnored = insideRepo(commandsRoot);
  const probes = [
    ...flatFiles.map(toRepoPosix),
    ...directories.flatMap((dir) => [`${toRepoPosix(dir)}/`, toRepoPosix(path.join(dir, "SKILL.md"))]),
  ];
  const ignored = filterIgnored && probes.length > 0 ? gitIgnoredPaths(probes) : new Set();

  const commands = [];
  for (const file of flatFiles) {
    const rel = toRepoPosix(file);
    if (filterIgnored && ignored.has(rel) && !localCommandOverlays.has(rel)) continue;
    const text = await readFile(file, "utf8");
    commands.push(parseCommand(file, text));
  }

  const dirCommands = [];
  for (const directory of directories) {
    const file = path.join(directory, "SKILL.md");
    const relDir = `${toRepoPosix(directory)}/`;
    const relFile = toRepoPosix(file);
    const isLocalOverlay = localCommandOverlays.has(relFile);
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
    dirCommands.push({ directory, file, relFile, text, isLocalOverlay });
  }

  const regularDirCommands = dirCommands
    .filter((item) => !item.isLocalOverlay)
    .map(({ directory, file }) => ({ directory, skillFile: file }));
  const batchedResources = await readBatchedSkillResources(regularDirCommands, { filterIgnored });

  for (const item of dirCommands) {
    const resources = item.isLocalOverlay
      ? await readDeclaredOverlayResources(item.directory, localCommandOverlayCompanions.get(item.relFile))
      : batchedResources.get(item.directory) ?? [];
    commands.push(parseCommand(item.file, item.text, { name: path.basename(item.directory), resources }));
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
