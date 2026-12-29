#!/usr/bin/env node
// MCP launch wrapper: start the real MCP server command with the Node the installer validated first on
// its PATH, keeping the stdio protocol and the working directory. Self-contained (node builtins only):
// an install copies it to a per-user path and launches that copy, so it must run with no checkout
// beside it.
//
// Invocation: agent-surface-mcp-env -- <command> [args...]
import { spawn } from "node:child_process";
import { existsSync, realpathSync } from "node:fs";
import path from "node:path";
import process from "node:process";
import { fileURLToPath } from "node:url";

// This wrapper always runs under the Node the installer validated (the ~/.local/bin stub execs it by
// absolute path), so put that Node's directory at the front of the child's PATH. A host launches MCP
// servers with a minimal PATH; an npx-based server dies at `#!/usr/bin/env node`, and so does every
// process it spawns, because the whole chain resolves `node` through PATH — an absolute npx is not
// enough. Scoped to this child's environment only: no shell profile, login environment, or other
// server is modified. PATH is left alone when this Node already wins the lookup, so it never grows on
// repeat launches; a directory listed behind another Node (macOS login shells re-sort PATH) moves up.
export function withRuntimePath(env, execPath = process.execPath, platform = process.platform) {
  const windows = platform === "win32";
  const api = windows ? path.win32 : path;
  const dir = api.dirname(execPath);
  if (!dir) return env;
  // Windows spells the variable `Path`. Find the existing key case-insensitively so the runtime
  // directory is prepended to the real search path instead of creating a second, ambiguous variable
  // that the child would resolve unpredictably. Entry comparison is case-insensitive there too.
  const key = windows ? (Object.keys(env).find((name) => name.toLowerCase() === "path") ?? "PATH") : "PATH";
  const current = env[key] ?? "";
  const same = (entry) => (windows ? entry.toLowerCase() === dir.toLowerCase() : entry === dir);
  const entries = current ? current.split(api.delimiter) : [];
  const listed = entries.findIndex(same);
  const hasNode = (entry) => existsSync(api.join(entry, windows ? "node.exe" : "node"));
  if (listed !== -1 && !entries.slice(0, listed).some(hasNode)) return env;
  return { ...env, [key]: [dir, ...entries.filter((entry) => !same(entry))].join(api.delimiter) };
}

// npm installs console entry points on Windows as BATCH shims (`npx.cmd`, `<package>.cmd`). Node
// refuses to spawn a .cmd/.bat without a shell — cmd.exe re-parses the command line, so passing
// arguments through unquoted is a command-injection hazard — and a bare `shell: true` would join the
// arguments with spaces and no quoting, breaking every `C:\Program Files\…` path. So build the
// cmd.exe command line here, quoting each token, and pass it verbatim. A real .exe (and everything
// on POSIX) is still spawned directly.
const WINDOWS_BATCH = /\.(cmd|bat)$/i;

// Quote one token for cmd.exe. Inside double quotes cmd treats spaces, `&`, `|`, `<`, `>` and
// parentheses (`Program Files (x86)`) as literal; an embedded quote is escaped the way the callee's
// own argument parser expects.
function cmdQuote(token) {
  return `"${String(token).replaceAll('"', '\\"')}"`;
}

// What to actually hand to spawn(): the file, its arguments, and any extra spawn options.
export function launchSpec(command, args, platform = process.platform, comSpec = process.env.ComSpec) {
  if (platform !== "win32" || !WINDOWS_BATCH.test(command)) return { file: command, args, options: {} };
  // `/d` skips AutoRun commands (a user's registry AutoRun must not run inside an MCP launch); `/s`
  // makes cmd strip exactly the outer quote pair and use the rest verbatim, which is what keeps the
  // per-token quoting intact.
  const line = [command, ...args].map(cmdQuote).join(" ");
  return {
    file: comSpec || "cmd.exe",
    args: ["/d", "/s", "/c", `"${line}"`],
    options: { windowsVerbatimArguments: true },
  };
}

// `stdio: "inherit"` hands the host's stdio pipes straight to the server (the MCP transport is
// untouched); no `cwd` is set, so the server keeps the launcher's working directory (synapse derives
// project isolation from it). Signals are forwarded and the child's exit status is propagated so the
// process tree settles cleanly.
export function runLaunch(argv, { env = process.env, spawnFn = spawn, onExit = (code) => process.exit(code) } = {}) {
  const [command, ...args] = argv[0] === "--" ? argv.slice(1) : argv;
  if (!command) {
    process.stderr.write("mcp-env-launch: no command given (expected: -- <command> [args...])\n");
    onExit(2);
    return null;
  }
  const spec = launchSpec(command, args);
  const child = spawnFn(spec.file, spec.args, { stdio: "inherit", env: withRuntimePath(env), ...spec.options });
  const forwarded = ["SIGINT", "SIGTERM", "SIGHUP"];
  const listeners = forwarded.map((signal) => {
    const handler = () => { if (child.killed === false) child.kill(signal); };
    process.on(signal, handler);
    return [signal, handler];
  });
  const cleanup = () => { for (const [signal, handler] of listeners) process.removeListener(signal, handler); };
  child.on("error", (err) => {
    cleanup();
    process.stderr.write(`mcp-env-launch: cannot launch ${command}: ${err.message}\n`);
    onExit(127);
  });
  child.on("exit", (code, signal) => {
    cleanup();
    if (signal) { process.kill(process.pid, signal); return; }
    onExit(code ?? 0);
  });
  return child;
}

// Node runs a main module from its real path, so comparing the path it was started by would make a
// launcher reached through a symlinked directory (macOS /tmp, for one) take itself for an import and
// exit without starting anything.
function startedAsMain() {
  const started = process.argv[1];
  if (!started) return false;
  const self = fileURLToPath(import.meta.url);
  if (started === self) return true;
  try {
    return realpathSync(started) === self;
  } catch {
    return false;
  }
}

if (startedAsMain()) {
  runLaunch(process.argv.slice(2));
}
