// The Synapse PostToolUse hook entry for the three hosts whose hooks can add context to the model:
// Claude Code, Codex and Droid (mcps/synapse/architecture.md, Registration). The install adds the entry
// wherever it wires the synapse MCP server for those targets and removes it wherever it prunes that
// server. One JSON merge keeps every other key and hook; this module handles no other kind of hook.
import * as TOML from "@decimalturn/toml-patch";
import { readFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { parseJsonc, removeJsoncValue, setJsoncPath } from "./jsonc.mjs";
import { shimFileName } from "./mcp-shims.mjs";

const SYNAPSE_HOOK_TARGETS =new Set(["claude-code", "codex", "droid"]);
const EVENT = "PostToolUse";
// The variables that choose the store and project; the hook must see the values the server sees.
export const SYNAPSE_ROUTING_ENV = ["SYNAPSE_DB_DIR", "SYNAPSE_PROJECT", "SYNAPSE_NAMESPACE"];

/** The launcher mcps/synapse/install.mjs writes; an entry is Synapse's when its command runs it. */
export function synapseHookLauncher(home = os.homedir()) {
  return path.join(home, ".local", "bin", shimFileName("synapse-hook"));
}

// One shell word for `value`: bare when no character needs quoting, else single-quoted for POSIX
// shells, or double-quoted on Windows, whose paths keep their backslashes bare.
function shellWord(value) {
  const windows = process.platform === "win32";
  if ((windows ? /^[\w@%+=:,./\\-]+$/ : /^[\w@%+=:,./-]+$/).test(value)) return value;
  return windows ? `"${value}"` : `'${value.replaceAll("'", "'\\''")}'`;
}

/**
 * The command a host runs after each tool: the launcher, after the routing variables the synapse MCP
 * entry sets, so hook and server open the same store. An empty value stays: it overrides the host's own
 * value for the server, so it must for the hook. Hosts start hooks through their shell, and a Windows
 * command cannot prefix variables portably, so there the hook reads the host's environment.
 */
export function synapseHookCommand(home = os.homedir(), entryEnv = {}) {
  const launcher = shellWord(synapseHookLauncher(home));
  if (process.platform === "win32") return launcher;
  const routing = SYNAPSE_ROUTING_ENV.filter((key) => typeof entryEnv[key] === "string");
  return [...routing.map((key) => `${key}=${shellWord(entryEnv[key])}`), launcher].join(" ");
}

async function readText(file) {
  try {
    return await readFile(file, "utf8");
  } catch (error) {
    if (error.code === "ENOENT") return null;
    throw error;
  }
}

/**
 * The file a target reads PostToolUse hooks from, relative to the install root, and the JSON path of
 * the event's list in it. Droid reads `.factory/hooks.json` when that file exists and the `hooks` key
 * of `.factory/settings.json` otherwise, so creating hooks.json would hide hooks a user keeps in
 * settings.json.
 */
export async function synapseHookRoute(target, installRoot) {
  if (target === "claude-code") return { relativeOutput: path.join(".claude", "settings.json"), eventPath: ["hooks", EVENT] };
  if (target === "codex") return { relativeOutput: path.join(".codex", "hooks.json"), eventPath: ["hooks", EVENT] };
  if (target !== "droid") return null;
  const hooksFile = path.join(".factory", "hooks.json");
  const settingsFile = path.join(".factory", "settings.json");
  if ((await readText(path.join(installRoot, hooksFile))) !== null) return { relativeOutput: hooksFile, eventPath: [EVENT] };
  const settings = await readText(path.join(installRoot, settingsFile));
  const settingsHooks = settings === null ? undefined : parseJsonc(settings, settingsFile)?.hooks;
  return settingsHooks === undefined
    ? { relativeOutput: hooksFile, eventPath: [EVENT] }
    : { relativeOutput: settingsFile, eventPath: ["hooks", EVENT] };
}

const isObject = (value) => value !== null && typeof value === "object" && !Array.isArray(value);
// Synapse's entry is one whose command synapseHookCommand could have written: the launcher, quoted or
// bare, after nothing but routing assignments. A rerun updates it and a prune finds it, while a user's
// own command around the launcher, such as `nice <launcher>`, stays the user's.
const ROUTING_PREFIX = new RegExp(`^(?:(?:${SYNAPSE_ROUTING_ENV.join("|")})=(?:'(?:[^']|'\\\\'')*'|[^\\s'"]*) )*`);
const runsLauncher = (hook, launcher) => isObject(hook) && typeof hook.command === "string"
  && [shellWord(launcher), launcher].includes(hook.command.replace(ROUTING_PREFIX, ""));
const holdsLauncher = (groups, launcher) =>
  Array.isArray(groups) && groups.some((group) => Array.isArray(group?.hooks) && group.hooks.some((hook) => runsLauncher(hook, launcher)));

/**
 * Add (`enabled`) or remove the entry that runs `hook.launcher` after every tool. Matching is by
 * launcher: a rerun changes nothing, an entry whose command differs only takes the new `hook.command`,
 * and a user's own matcher or timeout on that entry survives. Only that entry is inserted, updated or
 * deleted, so the user's entries keep their content and comments; removal keeps their bytes, while
 * an insertion re-indents an entry that shares its line. Returns the new text; a file whose hook keys
 * hold the wrong types is refused, never rewritten.
 */
export function mergeSynapseHook(text, eventPath, { launcher, command }, enabled, label, previousLaunchers = []) {
  const source = text ?? "{}";
  const root = parseJsonc(source, label);
  if (!isObject(root)) throw new Error(`${label}: the root must be an object`);
  let parent = root;
  for (const key of eventPath.slice(0, -1)) {
    parent = parent[key];
    if (parent === undefined) break;
    if (!isObject(parent)) throw new Error(`${label}: ${key} must be an object`);
  }
  const groups = parent?.[EVENT];
  if (groups !== undefined && !Array.isArray(groups)) throw new Error(`${label}: ${eventPath.join(".")} must be an array`);
  const launchers = [...new Set([launcher, ...previousLaunchers].filter((value) => typeof value === "string" && value.length > 0))];
  const isManaged = (hook) => launchers.some((item) => runsLauncher(hook, item));
  const present = Array.isArray(groups) && groups.some((group) => Array.isArray(group?.hooks) && group.hooks.some(isManaged));
  if (enabled && present) {
    let firstG = -1;
    let firstH = -1;
    for (let g = 0; g < groups.length && firstG === -1; g += 1) {
      const hooks = groups[g]?.hooks;
      if (!Array.isArray(hooks)) continue;
      const h = hooks.findIndex(isManaged);
      if (h !== -1) {
        firstG = g;
        firstH = h;
      }
    }
    let next = source;
    // Remove any duplicate/stale managed entries from the end back so (firstG, firstH) stays valid.
    for (let g = groups.length - 1; g >= firstG; g -= 1) {
      const hooks = groups[g]?.hooks;
      if (!Array.isArray(hooks) || !hooks.some(isManaged)) continue;
      if (g > firstG && hooks.every(isManaged)) {
        next = removeJsoncValue(next, [...eventPath, g]);
        continue;
      }
      const stopH = g === firstG ? firstH + 1 : 0;
      for (let h = hooks.length - 1; h >= stopH; h -= 1) {
        if (isManaged(hooks[h])) next = removeJsoncValue(next, [...eventPath, g, "hooks", h]);
      }
    }
    if (groups[firstG].hooks[firstH].command !== command) {
      next = setJsoncPath(next, [...eventPath, firstG, "hooks", firstH, "command"], command);
    }
    return next;
  }
  if (enabled) {
    const entry = { matcher: "*", hooks: [{ type: "command", command }] };
    return groups === undefined
      ? setJsoncPath(source, eventPath, [entry])
      : setJsoncPath(source, [...eventPath, groups.length], entry, { insert: true });
  }
  if (!present) return source;
  // From the last entry back, so the indexes still to visit stay valid.
  let next = source;
  let kept = groups.length;
  for (let g = groups.length - 1; g >= 0; g -= 1) {
    const hooks = groups[g]?.hooks;
    if (!Array.isArray(hooks) || !hooks.some(isManaged)) continue;
    if (hooks.every(isManaged)) {
      next = removeJsoncValue(next, [...eventPath, g]);
      kept -= 1;
      continue;
    }
    for (let h = hooks.length - 1; h >= 0; h -= 1) {
      if (isManaged(hooks[h])) next = removeJsoncValue(next, [...eventPath, g, "hooks", h]);
    }
  }
  if (kept > 0) return next;
  const without = removeJsoncValue(next, eventPath);
  // An event key this entry alone held leaves no empty `hooks` object behind.
  if (eventPath.length > 1 && Object.keys(parseJsonc(without, label)[eventPath[0]] ?? {}).length === 0) {
    return removeJsoncValue(without, [eventPath[0]]);
  }
  return without;
}

// The env of the synapse entry a config merge leaves in place: the user's own keys survive a merge, so
// this is what the server will run with. The three hook targets keep MCP servers in JSON or TOML.
function mergedSynapseEnv(merge) {
  if (!merge.content) return {};
  const config = merge.format === "codex-toml" ? TOML.parse(merge.content) : parseJsonc(merge.content, merge.relativeOutput);
  const env = config?.[merge.format === "codex-toml" ? "mcp_servers" : "mcpServers"]?.synapse?.env;
  return isObject(env) ? env : {};
}

function legacySynapseBridgePath(entry) {
  if (!isObject(entry)) return null;
  const pathApi = process.platform === "win32" ? path.win32 : path;
  const isBridge = (value) => {
    if (typeof value !== "string" || value.length === 0) return false;
    const base = pathApi.basename(value).toLowerCase();
    return base === "synapse-bridge" || base === "synapse-bridge.cmd";
  };
  if (isBridge(entry.command)) return entry.command;
  if (Array.isArray(entry.args)) {
    const sep = entry.args.indexOf("--");
    if (sep !== -1 && isBridge(entry.args[sep + 1])) return entry.args[sep + 1];
  }
  return null;
}

// Pre-`hook_entries` manifests recorded Synapse MCP ownership in `config_entries` without saving the
// hook launcher path. Recover that retired launcher from the matching pre-merge config's `synapse`
// server command (direct or wrapped after `--`) so migrating a project between HOME directories
// still replaces the previous Synapse hook in place while leaving user hooks untouched.
function legacySynapseHookLaunchers(configMerges, previousConfigEntries) {
  if (!Array.isArray(previousConfigEntries) || previousConfigEntries.length === 0) return [];
  const pathApi = process.platform === "win32" ? path.win32 : path;
  const ownedRoutes = new Set(
    previousConfigEntries
      .filter((entry) => Array.isArray(entry?.ids) && entry.ids.includes("synapse") && typeof entry?.path === "string" && typeof entry?.format === "string")
      .map((entry) => `${entry.path}\0${entry.format}`),
  );
  if (ownedRoutes.size === 0) return [];
  const launchers = [];
  for (const merge of configMerges) {
    if (typeof merge?.previousContent !== "string") continue;
    if (!ownedRoutes.has(`${merge.relativeOutput}\0${merge.format}`)) continue;
    let parsed;
    try {
      parsed = merge.format === "codex-toml" ? TOML.parse(merge.previousContent) : parseJsonc(merge.previousContent, merge.relativeOutput);
    } catch {
      continue;
    }
    const serverEntry = parsed?.[merge.format === "codex-toml" ? "mcp_servers" : "mcpServers"]?.synapse;
    const bridgePath = legacySynapseBridgePath(serverEntry);
    if (bridgePath && pathApi.isAbsolute(bridgePath)) {
      launchers.push(pathApi.join(pathApi.dirname(bridgePath), shimFileName("synapse-hook")));
    }
  }
  return launchers;
}

/**
 * The hook change one target's install plan makes, or null when the plan leaves Synapse alone: the
 * entry follows the synapse MCP server, added where a config merge wires it and removed where one
 * prunes it.
 */
export async function planSynapseHook({ target, installRoot, configMerges, home = os.homedir(), previousLaunchers = [], previousConfigEntries = [] }) {
  if (!SYNAPSE_HOOK_TARGETS.has(target)) return null;
  const wiring = configMerges.find((merge) => (merge.entries ?? merge.mcpEntries ?? []).some(([id]) => id === "synapse"));
  const prunes = configMerges.some((merge) => (merge.removeMcpServers ?? []).includes("synapse"));
  if (!wiring && !prunes) return null;
  const route = await synapseHookRoute(target, installRoot);
  const output = path.join(installRoot, route.relativeOutput);
  const prior = configMerges.find((merge) => merge.output === output);
  if (prior?.action === "blocked") return null;
  const hook = { launcher: synapseHookLauncher(home), command: synapseHookCommand(home, wiring ? mergedSynapseEnv(wiring) : {}) };
  const current = typeof prior?.content === "string" ? prior.content : await readText(output);
  const wires = wiring !== undefined;
  const legacyLaunchers = legacySynapseHookLaunchers(configMerges, previousConfigEntries);
  const priorLaunchers = [...previousLaunchers, ...legacyLaunchers];
  const content = mergeSynapseHook(current, route.eventPath, hook, wires, route.relativeOutput, priorLaunchers);
  return {
    output,
    relativeOutput: route.relativeOutput,
    launcher: hook.launcher,
    retiredLaunchers: wires ? legacyLaunchers.filter((candidate) => candidate !== hook.launcher) : legacyLaunchers,
    change: wires ? "add" : "remove",
    action: content === (current ?? "{}") ? "skip" : "write",
    content: content.endsWith("\n") ? content : `${content}\n`,
  };
}
