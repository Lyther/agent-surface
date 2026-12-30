// MCP config render + non-destructive merge, per host config format. Format
// libraries own parsing and syntax; agent-surface owns only declared keys and IDs.
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import * as TOML from "@decimalturn/toml-patch";
import { isMap, isScalar, parseDocument, stringify as stringifyYaml } from "yaml";
import { parseJsoncResult, removeJsoncValue, setJsoncPath, setJsoncRootProperty } from "./jsonc.mjs";
import { canonicalJson, fail } from "./util.mjs";

export const YAML_MCP_FORMATS = new Set(["goose-extensions", "poolside-mcp"]);

// The shipped launcher module. An install copies it to a per-user path and every wrapped server runs
// that copy, so deleting or moving the checkout that ran the install leaves the launcher in place: on
// POSIX the ~/.local/bin stub execs the copy; on Windows the generated config invokes it directly.
export const MCP_ENV_LAUNCH_SCRIPT = fileURLToPath(new URL("./mcp-env-launch.mjs", import.meta.url));

export function mcpLaunchScriptCopy(home = os.homedir()) {
  return path.join(home, ".local", "share", "agent-surface", "mcp-env-launch.mjs");
}

export function mcpLauncherStub(home = os.homedir()) {
  return path.join(home, ".local", "bin", "agent-surface-mcp-env");
}

// How a wrapped server is actually invoked on a given platform.
//   POSIX  — the materialized ~/.local/bin stub (a `#!/bin/sh` script that execs the pinned Node).
//   win32  — there is no shebang, and Node-based hosts cannot spawn a `.cmd`/`.bat` stub without a
//            shell (EINVAL), so the config invokes the install-pinned `node.exe` — a real
//            executable every host can spawn — with the launcher copy as its first argument. No
//            stub file, no PATHEXT question, no PATH dependency.
// Only used at INSTALL time; build/dist wraps nothing, so generated output never embeds a host's paths.
export function mcpLauncherInvocation({ platform = process.platform } = {}) {
  if (platform !== "win32") return { command: mcpLauncherStub(), argsPrefix: [] };
  return { command: process.execPath, argsPrefix: [mcpLaunchScriptCopy()] };
}

export function renderMcpConfig(format, entries, rootProperties = {}) {
  if (format === "vibe-toml") return mergeVibeMcpToml("", entries);
  if (YAML_MCP_FORMATS.has(format)) return renderYamlMcpConfig(format, entries);
  if (format === "json-settings") return `${JSON.stringify(rootProperties, null, 2)}\n`;
  if (format === "codex-toml") {
    const config = { ...rootProperties };
    if (entries.length > 0) config.mcp_servers = tomlMcpServers(entries);
    return withTrailingNewline(TOML.stringify(config, tomlFormat()));
  }

  // No server to write leaves the key out, as the Codex render does, instead of a hollow container.
  if (entries.length === 0) return `${JSON.stringify(rootProperties, null, 2)}\n`;
  const servers = optionalServiceMcpServers(entries, format);
  if (format === "openclaw") return `${JSON.stringify({ ...rootProperties, mcp: { servers } }, null, 2)}\n`;
  if (format === "vscode-servers") return `${JSON.stringify({ ...rootProperties, servers }, null, 2)}\n`;
  if (format === "zed-context-servers") return `${JSON.stringify({ ...rootProperties, context_servers: servers }, null, 2)}\n`;
  if (format === "local-command-map") return `${JSON.stringify({ ...rootProperties, mcp: servers }, null, 2)}\n`;
  return `${JSON.stringify({ ...rootProperties, mcpServers: servers }, null, 2)}\n`;
}

export function optionalServiceMcpServers(entries, format) {
  const servers = {};
  for (const [id, service] of entries) servers[id] = optionalServiceMcpServer(service, format);
  return servers;
}

function optionalServiceMcpServer(service, format = "mcpServers") {
  const server = service.mcp?.server;
  if (!server || typeof server !== "object" || Array.isArray(server)) {
    fail(`optional service ${service.path} is missing an MCP server contract`);
  }
  if (format === "local-command-map" || format === "kimi-mcp") refuseServerEnv(service, format);
  if (format === "local-command-map") {
    return {
      type: "local",
      command: [server.command, ...(server.args ?? [])],
      enabled: true,
    };
  }
  if (format === "kimi-mcp") {
    return {
      command: server.command,
      args: server.args ?? [],
    };
  }
  return {
    type: server.type,
    command: server.command,
    args: server.args ?? [],
    ...(isPlainObject(server.env) && Object.keys(server.env).length > 0 ? { env: server.env } : {}),
  };
}

export function mergeJsonMcpConfig(
  text,
  format,
  entries,
  removeIds = [],
  rootProperties = {},
  options = {},
) {
  const parsed = parseJsoncResult(text);
  if (!parsed.ok) throw new Error(`invalid JSON/JSONC: ${parsed.error.message}`);
  if (!isPlainObject(parsed.value)) throw new Error("config must be an object");

  const keys = mcpConfigRootPath(format);
  let content = text;
  const includeServices = options.includeServices !== false;
  if (keys && includeServices) {
    let current = parsed.value;
    for (const key of keys) {
      current = Object.hasOwn(current, key) ? current[key] : {};
      if (!isPlainObject(current)) throw new Error(`${key} must be an object`);
    }
    // Each owned entry is edited at its own path, so the servers and comments beside it keep their bytes.
    for (const id of removeIds) {
      if (Object.hasOwn(current, id)) content = removeJsoncValue(content, [...keys, id]);
    }
    for (const [id, server] of Object.entries(optionalServiceMcpServers(entries, format))) {
      // An id removed above is rewritten whole, as the TOML and YAML merges do.
      const existing = Object.hasOwn(current, id) && !removeIds.includes(id) ? current[id] : undefined;
      for (const [subpath, value] of ownedEntryEdits(existing, JSON.parse(JSON.stringify(server)))) {
        content = value === undefined
          ? removeJsoncValue(content, [...keys, id, ...subpath])
          : setJsoncPath(content, [...keys, id, ...subpath], value);
      }
    }
  }

  for (const [property, value] of Object.entries(rootProperties)) {
    const exists = Object.hasOwn(parsed.value, property);
    const current = parsed.value[property];
    if (exists) assertJsonPropertyType(property, current, value);
    const merged = isPlainObject(current) && isPlainObject(value)
      ? mergePlainObjects(current, value, property)
      : value;
    if (!exists || !sameJson(current, merged)) content = setJsoncRootProperty(content, property, merged);
  }
  return content;
}

export function assertJsonPropertyType(property, current, owned) {
  if (isPlainObject(owned)) {
    if (!isPlainObject(current)) throw new Error(`${property} must be an object`);
    return;
  }
  if (Array.isArray(owned)) {
    if (!Array.isArray(current)) throw new Error(`${property} must be an array`);
    return;
  }
  if (isPlainObject(current)) throw new Error(`${property} must not be an object`);
  if (Array.isArray(current)) throw new Error(`${property} must be a scalar value`);
}

function mergePlainObjects(current, owned, prefix = "") {
  const merged = { ...current };
  for (const [key, value] of Object.entries(owned)) {
    const property = prefix ? `${prefix}.${key}` : key;
    if (Object.hasOwn(merged, key)) assertJsonPropertyType(property, merged[key], value);
    merged[key] = isPlainObject(merged[key]) && isPlainObject(value)
      ? mergePlainObjects(merged[key], value, property)
      : value;
  }
  return merged;
}

// Every renderer writes a stdio entry. A kept key that points the entry at a remote endpoint, or a
// `type` the renderer does not set, contradicts the rendered command: Codex 0.166 refuses the whole
// config ("url is not supported for stdio"). Those keys go; the entry's other settings stay.
const TRANSPORT_KEYS = ["type", "url", "httpUrl", "serverUrl", "uri", "headers", "http_headers", "env_http_headers", "bearer_token_env_var"];
const staleTransportKeys = (current, rendered) => TRANSPORT_KEYS.filter((key) => Object.hasOwn(current, key) && !Object.hasOwn(rendered, key));

// An owned server entry carries the keys agent-surface renders, and every other key it holds stays
// (CONTRIBUTING: the compiler owns only the keys it writes) except a stale transport key; env merges
// by variable the same way, and env_vars keeps the user's names beside the rendered ones. A malformed
// entry is replaced whole.
function ownedServerEntry(current, rendered) {
  if (!isPlainObject(current)) return rendered;
  const kept = { ...current };
  for (const key of staleTransportKeys(current, rendered)) delete kept[key];
  const env = isPlainObject(current.env) && isPlainObject(rendered.env) ? { env: { ...current.env, ...rendered.env } } : {};
  const envVars = Array.isArray(current.env_vars) && Array.isArray(rendered.env_vars)
    ? { env_vars: [...new Set([...current.env_vars, ...rendered.env_vars])] }
    : {};
  return { ...kept, ...rendered, ...env, ...envVars };
}

// The same rule as [subpath, value] edits; an equal value is no edit, so an unchanged entry keeps its
// bytes, and an undefined value removes the key.
function ownedEntryEdits(current, rendered) {
  if (!isPlainObject(current)) return [[[], rendered]];
  const edits = staleTransportKeys(current, rendered).map((key) => [[key], undefined]);
  for (const [name, value] of Object.entries(rendered)) {
    if (name === "env" && isPlainObject(value) && isPlainObject(current.env)) {
      for (const [variable, setting] of Object.entries(value)) {
        if (!sameJson(current.env[variable], setting)) edits.push([["env", variable], setting]);
      }
    } else if (!sameJson(current[name], value)) {
      edits.push([[name], value]);
    }
  }
  return edits;
}

function sameJson(left, right) {
  return canonicalJson(left) === canonicalJson(right);
}

// These shapes have no env slot in the renderer, so env a service or host declares would be dropped.
function refuseServerEnv(service, format) {
  const env = service.mcp?.server?.env;
  if (isPlainObject(env) && Object.keys(env).length > 0) fail(`optional service ${service.path}: the ${format} MCP format does not carry server env`);
}

function isPlainObject(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function mcpConfigRootPath(format) {
  if (format === "json-settings") return null;
  if (format === "openclaw") return ["mcp", "servers"];
  if (format === "vscode-servers") return ["servers"];
  if (format === "zed-context-servers") return ["context_servers"];
  if (format === "local-command-map") return ["mcp"];
  return ["mcpServers"];
}

function yamlMcpRootKey(format) {
  return format === "goose-extensions" ? "extensions" : "mcp_servers";
}

function yamlMcpServer(format, id, service) {
  const server = service.mcp?.server;
  if (!server || typeof server !== "object" || Array.isArray(server)) {
    fail(`optional service ${service.path} is missing an MCP server contract`);
  }
  refuseServerEnv(service, format);
  if (format === "goose-extensions") {
    return {
      name: id,
      type: "stdio",
      cmd: server.command,
      args: server.args ?? [],
      enabled: true,
      timeout: 300,
    };
  }
  return { command: server.command, args: server.args ?? [] };
}

function renderYamlMcpConfig(format, entries) {
  const servers = {};
  for (const [id, service] of entries) servers[id] = yamlMcpServer(format, id, service);
  return stringifyYaml({ [yamlMcpRootKey(format)]: servers });
}

export function mergeYamlMcpConfig(text, format, entries, removeIds = []) {
  const document = yamlMappingDocument(text);
  const root = document.contents;
  const rootKey = yamlMcpRootKey(format);
  let servers = root.get(rootKey, true);
  const emptyServers = servers === undefined || servers === null || (isScalar(servers) && servers.value === null);
  if (emptyServers) {
    if (entries.length === 0 && removeIds.length === 0) return document.toString();
    const nextMap = document.createNode({});
    if (isScalar(servers)) {
      const pair = root.items.find((item) => isScalar(item?.key) && item.key.value === rootKey);
      if (pair?.key) {
        if (servers.comment) {
          pair.key.comment = pair.key.comment ? `${pair.key.comment} ${servers.comment}` : servers.comment;
        }
        if (servers.commentBefore) {
          pair.key.commentBefore = pair.key.commentBefore
            ? `${pair.key.commentBefore}\n${servers.commentBefore}`
            : servers.commentBefore;
        }
      }
    }
    servers = nextMap;
    root.set(rootKey, servers);
  }
  if (!isMap(servers)) throw new Error(`${rootKey} must be a mapping`);

  for (const id of removeIds) servers.delete(id);
  for (const [id, service] of entries) {
    const rendered = yamlMcpServer(format, id, service);
    const entry = servers.get(id, true);
    if (!isMap(entry)) {
      servers.set(id, document.createNode(rendered));
      continue;
    }
    // Only a changed rendered key is set, so the entry's other keys and comments stay as they are.
    const current = entry.toJSON();
    for (const key of staleTransportKeys(current, rendered)) entry.delete(key);
    for (const [name, value] of Object.entries(rendered)) {
      if (!sameJson(current[name], value)) entry.set(name, document.createNode(value));
    }
  }
  return document.toString();
}

function yamlMappingDocument(text) {
  const document = parseDocument(text, { logLevel: "error", strict: true, uniqueKeys: true });
  if (document.errors.length > 0) {
    const error = document.errors[0];
    throw new Error(`invalid YAML: ${error.code ?? "PARSE_ERROR"}: ${error.message.split("\n")[0]}`);
  }
  if (document.contents === null) document.contents = document.createNode({});
  if (!isMap(document.contents)) throw new Error("YAML root must be a mapping");
  return document;
}

function parseMcpToml(text) {
  let config;
  try {
    config = TOML.parse(text);
  } catch (error) {
    // Only the position: the rest of the parser's message quotes the failing line, which can hold a credential.
    throw new Error(`invalid TOML: ${String(error.message).split("\n")[0].replace(/:$/, "")}`);
  }
  if (!isPlainObject(config)) throw new Error("TOML root must be a table");
  return config;
}

// Vibe combines config.d fragments by server name. Keep the main config.toml untouched.
export function mergeVibeMcpToml(text, entries, removeIds = []) {
  const config = parseMcpToml(text);
  const current = config.mcp_servers ?? [];
  if (!Array.isArray(current) || current.some((server) => typeof server?.name !== "string")) {
    throw new Error("mcp_servers must be an array of named tables");
  }
  const servers = current.filter((server) => !removeIds.includes(server.name));
  for (const [name, server] of Object.entries(tomlMcpServers(entries))) {
    const index = servers.findIndex((entry) => entry.name === name);
    const entry = { name, transport: "stdio", ...server, command: [server.command] };
    if (index < 0) servers.push(entry);
    else servers[index] = ownedServerEntry(servers[index], entry);
  }
  config.mcp_servers = servers;
  if (!text.trim()) return withTrailingNewline(TOML.stringify(config, tomlFormat()));
  return withTrailingNewline(TOML.patch(text, config, tomlFormat(text)));
}

export function mergeCodexMcpToml(text, entries, removeIds = [], rootProperties = {}, options = {}) {
  const config = parseMcpToml(text);

  for (const [property, value] of Object.entries(rootProperties)) {
    const current = config[property];
    if (Object.hasOwn(config, property)) assertJsonPropertyType(property, current, value);
    config[property] = isPlainObject(current) && isPlainObject(value)
      ? mergePlainObjects(current, value, property)
      : value;
  }

  const includeServices = options.includeServices !== false;
  if (includeServices && (entries.length > 0 || removeIds.length > 0 || Object.hasOwn(config, "mcp_servers"))) {
    const servers = config.mcp_servers ?? {};
    if (!isPlainObject(servers)) throw new Error("mcp_servers must be a table");
    for (const id of removeIds) delete servers[id];
    for (const [id, server] of Object.entries(tomlMcpServers(entries))) servers[id] = ownedServerEntry(servers[id], server);
    if (Object.keys(servers).length === 0) delete config.mcp_servers;
    else config.mcp_servers = servers;
  }

  return withTrailingNewline(TOML.patch(text, config, tomlFormat(text)));
}

function tomlMcpServers(entries) {
  const servers = {};
  for (const [id, service] of entries) {
    const server = service.mcp?.server;
    if (!server || typeof server !== "object" || Array.isArray(server)) {
      fail(`optional service ${service.path} is missing an MCP server contract`);
    }
    servers[id] = { command: server.command, args: server.args ?? [] };
    if (isPlainObject(server.env) && Object.keys(server.env).length > 0) servers[id].env = server.env;
    if (isPlainObject(server.properties)) Object.assign(servers[id], server.properties);
  }
  return servers;
}

function tomlFormat(source = "") {
  const format = source.length > 0 ? TOML.TomlFormat.autoDetectFormat(source) : TOML.TomlFormat.default();
  format.inlineTableStart = 3;
  format.trailingNewline = 1;
  return format;
}

function withTrailingNewline(text) {
  return text.endsWith("\n") ? text : `${text}\n`;
}
