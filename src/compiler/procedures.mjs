// Skills and manual commands. Each is a <folder>/<name>/SKILL.md with the files it references beside it,
// or, for a command, also a single commands/<name>.md. Validation lives in the check layer.
import { readFile, stat } from "node:fs/promises";
import path from "node:path";
import { files } from "./fs-tree.mjs";
import { gitIgnoredPaths } from "./proc.mjs";
import { relative } from "./registry.mjs";
import { parseSource } from "./source-primitives.mjs";

// Companion files are admitted by the same extension allowlist the external packs use and read as
// UTF-8 text: what ships is reviewable source, and binary assets are simply not carried rather than
// carried unverified. A bare NOTICE is admitted because Apache-2.0 requires a redistribution to carry
// the work's NOTICE file.
export const SKILL_RESOURCE_EXTENSIONS = [".md", ".mdx", ".json", ".yaml", ".yml", ".toml", ".txt", ".html", ".css", ".svg", ".sh", ".py", ".js", ".cjs", ".mjs", ".ts", ".ps1", "LICENSE", "NOTICE"];

// Private operator skills and commands are intentionally excluded from Git and npm, while a maintainer
// checkout may distribute its local copies under `--category private`. Each names every file it ships,
// so local notes, drafts, scripts and editor files beside them are never opened or copied.
export const localOverlays = new Map([
  ["commands/pentest-init", ["SKILL.md"]],
  ["commands/pentest-report", ["SKILL.md", "references/report-profiles.md"]],
  ["skills/ops-server", ["SKILL.md"]],
  ["skills/ops-swarm", [
    "SKILL.md",
    "references/report-template.md",
    "references/runtime-catalog.md",
    "references/runtime-launch.md",
  ]],
  ["skills/pentest-vuln-ctf", [
    "SKILL.md",
    "references/historical-experiences.md",
    "references/ttps-cloud.md",
    "references/ttps-linux.md",
    "references/ttps-macos-ics.md",
    "references/ttps-recon-ti.md",
    "references/ttps-windows.md",
  ]],
]);

export const readCommands = () => readProcedures("commands");
export const readSkills = () => readProcedures("skills");
export const readPackSkills = () => readProcedures("mcps/grimoire/skills");

// Of one level of a folder's paths, those that ship: what a local overlay names or, outside the overlays,
// what Git does not ignore.
function shippedPaths(paths) {
  const repoPath = (file) => relative(file).split(path.sep).join("/");
  const ignored = gitIgnoredPaths(paths.map(repoPath));
  return paths.filter((file) => overlayShips(repoPath(file)) ?? !ignored.has(repoPath(file)));
}

// Whether a local overlay ships this file, or a file below this folder; undefined outside the overlays.
function overlayShips(repoPath) {
  const [folder, entry, ...rest] = repoPath.split("/");
  const inside = rest.join("/");
  return localOverlays.get(`${folder}/${entry}`)?.some((name) => inside === "" || name === inside || name.startsWith(`${inside}/`));
}

async function readProcedures(folder) {
  const shipped = (await files(folder, SKILL_RESOURCE_EXTENSIONS, shippedPaths)).map((file) => {
    const [entry, ...rest] = relative(file).slice(folder.length + 1).split(path.sep);
    return { file, entry, resourcePath: rest.join("/") };
  });
  const isProcedure = ({ entry, resourcePath }) => resourcePath === "SKILL.md"
    || (folder === "commands" && resourcePath === "" && entry.endsWith(".md"));
  const procedures = await Promise.all(shipped.filter(isProcedure).map(async (main) => ({
    ...parseSource(main.file, await readFile(main.file, "utf8")),
    resources: await Promise.all(shipped.filter((item) => item.entry === main.entry && item !== main).map(readResource)),
  })));
  return procedures.sort((left, right) => left.name.localeCompare(right.name));
}

async function readResource({ file, resourcePath }) {
  return {
    relativePath: relative(file),
    resourcePath,
    text: await readFile(file, "utf8"),
    // Carried so a referenced script stays runnable where the filesystem expresses that bit.
    executable: ((await stat(file)).mode & 0o111) !== 0,
  };
}
