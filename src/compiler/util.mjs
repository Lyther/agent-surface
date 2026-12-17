// Foundational path, hash, CLI argument, and JSON helpers with no module-global state.
import { createHash } from "node:crypto";
import { stat } from "node:fs/promises";
import path from "node:path";
import process from "node:process";

// True if `file` is a safe repo-relative path (no absolute, no `..` traversal).
export function isSafeRelativePath(file) {
  return file !== "" && !path.isAbsolute(file) && !file.split(/[\\/]+/).includes("..");
}

export function fail(message) {
  console.error(`ERROR: ${message}`);
  process.exit(1);
}

export function sha256(value) {
  return createHash("sha256").update(value).digest("hex");
}

export async function exists(file) {
  try {
    await stat(file);
    return true;
  } catch (error) {
    if (error.code === "ENOENT") return false;
    throw error;
  }
}

// Tokenize raw argv into ordered flag/value and positional tokens.
function givenArgs(args, { values = [] }) {
  const given = [];
  for (let index = 0; index < args.length; index += 1) {
    const arg = args[index];
    if (values.includes(arg)) {
      given.push({ kind: "option", arg }, { kind: "value", arg: args[index + 1], of: arg });
      index += 1;
    } else {
      given.push({ kind: arg.startsWith("-") ? "option" : "word", arg });
    }
  }
  return given;
}

export function helpRequested(args, spec = {}) {
  return givenArgs(args, spec).some(({ kind, arg }) => kind === "option" && (arg === "--help" || arg === "-h"));
}

// Validate parsed tokens against a command's allowed options and arity.
export function rejectUnknownArgs(command, args, spec = {}) {
  const { values = [], switches = [], lists = [] } = spec;
  const given = givenArgs(args, spec);
  const seen = new Set();
  for (const [index, { kind, arg }] of given.entries()) {
    if (kind === "word") {
      const flag = given[index - 1]?.kind === "value" ? given[index - 1].of : null;
      const hint = lists.includes(flag) ? `; ${flag} takes a comma-separated list` : "";
      fail(`unexpected argument for ${command}: ${arg}${hint}`);
    }
    if (kind !== "option" || switches.includes(arg)) continue;
    if (!values.includes(arg)) {
      const known = [...values, ...switches];
      fail(`unknown option for ${command}: ${arg}; ${known.length > 0 ? `it accepts ${known.join(", ")}` : "it takes no options"}`);
    }
    if (seen.has(arg) && !lists.includes(arg)) fail(`${arg} is given twice; ${command} reads one value`);
    seen.add(arg);
  }
}

export function argValue(args, name) {
  const index = args.indexOf(name);
  if (index === -1) return null;
  return args[index + 1] ?? fail(`missing value for ${name}`);
}

export function argValues(args, name) {
  const values = [];
  for (let index = 0; index < args.length; index += 1) {
    if (args[index] !== name) continue;
    const value = args[index + 1] ?? fail(`missing value for ${name}`);
    values.push(value);
    index += 1;
  }
  return values;
}

// Parse repeatable or comma-separated flag values, failing on empty values.
export function splitArgValues(args, ...names) {
  return names.flatMap((name) => argValues(args, name).flatMap((value) => {
    const tokens = value.split(",").map((token) => token.trim()).filter(Boolean);
    return tokens.length > 0 ? tokens : fail(`${name} ${JSON.stringify(value)} names no value; pass one or more comma-separated values`);
  }));
}

export function requiredArgValue(args, name) {
  return argValue(args, name) ?? fail(`missing required ${name}`);
}

export function uniqueStrings(values) {
  return [...new Set(values)].sort();
}

export function isSafeTargetName(target) {
  return typeof target === "string" && /^[A-Za-z0-9][A-Za-z0-9_-]*$/.test(target);
}

export function isPathInside(parent, candidate) {
  const relativePath = path.relative(parent, candidate);
  return relativePath === "" || isSafeRelativePath(relativePath);
}

export function canonicalJson(value) {
  if (Array.isArray(value)) return `[${value.map((item) => canonicalJson(item)).join(",")}]`;
  if (value && typeof value === "object") {
    return `{${Object.keys(value).sort().map((key) => `${JSON.stringify(key)}:${canonicalJson(value[key])}`).join(",")}}`;
  }
  return JSON.stringify(value);
}

export function safeFilename(value) {
  return value.replace(/[^A-Za-z0-9_.-]/g, "_");
}
