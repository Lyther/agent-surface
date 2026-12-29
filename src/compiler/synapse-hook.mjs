// The Synapse hook entries for the three hosts whose hooks can add context to the model: Claude Code,
// Codex and Droid (mcps/synapse/README.md). The install adds the entries wherever it wires the synapse
// MCP server for those targets and removes them wherever it prunes that server. One JSON merge keeps
// every other key and hook; this module handles no other kind of hook.
import * as TOML from "@decimalturn/toml-patch";
import { readFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { parseJsonc, removeJsoncValue, setJsoncPath } from "./jsonc.mjs";
import { shimFileName } from "./mcp-shims.mjs";

// After every tool call, and before the agent stops.
const SYNAPSE_HOOK_EVENTS = ["PostToolUse", "Stop"];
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
 * The command a host runs for each event: the launcher, after the routing variables the synapse MCP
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
 * The files a target reads hooks from: each one's path relative to the install root, the JSON path in it
 * of the object that maps an event to its hooks, and its text, null while it is absent. Droid reads two:
 * an event the first defines, even as an empty list, replaces the same event in the second. There
 * hooks/hooks.json stands in for a missing hooks.json, and creating that one would hide it.
 */
export async function synapseHookFiles(target, installRoot) {
  const file = async (relativeOutput, hooksPath) => ({ relativeOutput, hooksPath, text: await readText(path.join(installRoot, relativeOutput)) });
  if (target === "claude-code") return [await file(path.join(".claude", "settings.json"), ["hooks"])];
  if (target === "codex") return [await file(path.join(".codex", "hooks.json"), ["hooks"])];
  if (target !== "droid") return [];
  const hooks = await file(path.join(".factory", "hooks.json"), []);
  const olderHooks = await file(path.join(".factory", "hooks", "hooks.json"), []);
  return [
    hooks.text === null && olderHooks.text !== null ? olderHooks : hooks,
    await file(path.join(".factory", "settings.json"), ["hooks"]),
  ];
}

const isObject = (value) => value !== null && typeof value === "object" && !Array.isArray(value);
// Synapse's entry is one whose command synapseHookCommand could have written: the launcher, quoted or
// bare, after nothing but routing assignments. A rerun updates it and a prune finds it, while a user's
// own command around the launcher, such as `nice <launcher>`, stays the user's.
const ROUTING_PREFIX = new RegExp(`^(?:(?:${SYNAPSE_ROUTING_ENV.join("|")})=(?:'(?:[^']|'\\\\'')*'|[^\\s'"]*) )*`);
const runsLauncher = (hook, launcher) => isObject(hook) && typeof hook.command === "string"
  && [shellWord(launcher), launcher].includes(hook.command.replace(ROUTING_PREFIX, ""));

/**
 * Add (`enabled`) or remove, for each event, the entry that runs `hook.launcher`. Matching is by
 * launcher: a rerun changes nothing, an entry whose command differs only takes the new `hook.command`,
 * and a user's own matcher or timeout on that entry survives. Only that entry is inserted, updated or
 * deleted, so the user's entries keep their content and comments; removal keeps their bytes, while
 * an insertion re-indents an entry that shares its line. Returns the new text; a file whose hook keys
 * hold the wrong types is refused, never rewritten.
 */
export function mergeSynapseHook(text, hooksPath, hook, enabled, label, previousLaunchers = []) {
  return SYNAPSE_HOOK_EVENTS.reduce(
    (source, event) => mergeEvent(source, [...hooksPath, event], hook, enabled, label, previousLaunchers),
    text ?? "{}",
  );
}

function mergeEvent(source, eventPath, { launcher, command }, enabled, label, previousLaunchers) {
  const root = parseJsonc(source, label);
  if (!isObject(root)) throw new Error(`${label}: the root must be an object`);
  let parent = root;
  for (const key of eventPath.slice(0, -1)) {
    parent = parent[key];
    if (parent === undefined) break;
    if (!isObject(parent)) throw new Error(`${label}: ${key} must be an object`);
  }
  const groups = parent?.[eventPath.at(-1)];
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
 * The hook edits one target's install plan makes, one for each file that gains, keeps or loses an entry,
 * or null when the plan leaves Synapse alone: the entries follow the synapse MCP server, added where a
 * config merge wires it and removed where one prunes it.
 */
export async function planSynapseHook({ target, installRoot, configMerges, home = os.homedir(), previousLaunchers = [], previousConfigEntries = [] }) {
  const wiring = configMerges.find((merge) => (merge.entries ?? merge.mcpEntries ?? []).some(([id]) => id === "synapse"));
  const prunes = configMerges.some((merge) => (merge.removeMcpServers ?? []).includes("synapse"));
  if (!wiring && !prunes) return null;
  const hookFiles = await synapseHookFiles(target, installRoot);
  if (hookFiles.length === 0) return null;
  const hook = { launcher: synapseHookLauncher(home), command: synapseHookCommand(home, wiring ? mergedSynapseEnv(wiring) : {}) };
  const priorLaunchers = [...previousLaunchers, ...legacySynapseHookLaunchers(configMerges, previousConfigEntries)];
  const files = [];
  for (const { relativeOutput, hooksPath, text } of hookFiles) {
    const output = path.join(installRoot, relativeOutput);
    // Where a config merge changes the same file, the hook builds on its content.
    const prior = configMerges.find((merge) => merge.output === output);
    if (prior?.action === "blocked") return null;
    const current = typeof prior?.content === "string" ? prior.content : text;
    const hooksIn = (source) => hooksPath.reduce((value, key) => value?.[key], parseJsonc(source, relativeOutput));
    files.push({
      output,
      relativeOutput,
      hooksPath,
      current: current ?? "{}",
      content: current ?? "{}",
      hooks: current === null ? undefined : hooksIn(current),
      usersHooks: current === null ? undefined : hooksIn(mergeSynapseHook(current, hooksPath, hook, false, relativeOutput, priorLaunchers)),
      added: [],
      removed: [],
    });
  }
  for (const event of SYNAPSE_HOOK_EVENTS) {
    const chosen = wiring ? fileForEntry(files, event) : undefined;
    for (const file of files) {
      const content = mergeEvent(file.content, [...file.hooksPath, event], hook, file === chosen, file.relativeOutput, priorLaunchers);
      if (file === chosen) file.added.push(event);
      else if (content !== file.content) file.removed.push(event);
      file.content = content;
    }
  }
  return files
    .filter(({ added, removed }) => added.length + removed.length > 0)
    .map(({ output, relativeOutput, current, content, added, removed }) => ({
      output,
      relativeOutput,
      launcher: hook.launcher,
      added,
      removed,
      action: content === current ? "skip" : "write",
      content: content.endsWith("\n") ? content : `${content}\n`,
    }));
}

// The entry joins the user's hooks for the event in the file they take effect from, and so replaces none;
// an event they have no hook for goes to the first file in use.
function fileForEntry(files, event) {
  const [first, ...replaced] = files.filter(({ usersHooks }) => usersHooks?.[event] !== undefined);
  // An empty list in hooks.json clears the event's hooks in settings.json, and stays empty: an entry alone in
  // it would look like one that hides them, and the next install would bring them back.
  if (first?.usersHooks[event].length === 0 && replaced.some(({ usersHooks }) => usersHooks[event].length > 0)) return undefined;
  return first ?? files.find(({ hooks }) => hooks !== undefined) ?? files[0];
}
