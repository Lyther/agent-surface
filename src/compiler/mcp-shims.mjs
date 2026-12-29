// Launcher shims for the first-party MCPs, in each platform's own idiom.
//
// Both MCPs need Node >=22.17 (node:sqlite). The shim bakes the absolute path of the Node the
// installer version-gated, so a launch never depends on the host's PATH — a host with an older Node
// first on PATH would otherwise crash deep inside node:sqlite. That Node starts once, with no second
// check: Synapse's hook runs after every tool call, and the check costs another Node start. Only a
// Node the installer never saw is checked at launch: the per-MCP override, or the one on PATH once the
// pinned Node is gone.
//
// POSIX gets a `#!/bin/sh` script. Windows has no shebang, so it gets the native equivalent: a
// `.cmd` shim, the same shape npm installs for its own console entry points. That extension makes it
// executable under PATHEXT, and `launchNameOf` strips it, so `~/.local/bin/<name>` in the registry
// still matches the resolved `<name>.cmd` and the launcher routes it through cmd.exe with per-token
// quoting.
import { randomUUID } from "node:crypto";
import { chmodSync, mkdirSync, realpathSync, renameSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";

// The Node path an installer bakes in. Homebrew runs Node from a versioned Cellar directory that
// `brew cleanup` deletes once an upgrade replaces it, and the PATH fallback that follows can find an
// older Node (under launchd it found one below the floor). When the formula's opt link resolves to the
// binary this installer validated, the launcher names that link instead: each upgrade moves it to a newer
// Node.
export function pinnedNodePath(execPath = process.execPath) {
  const keg = /^(.+)\/Cellar\/([^/]+)\/[^/]+\/bin\/node$/.exec(execPath);
  if (!keg) return execPath;
  const optLink = `${keg[1]}/opt/${keg[2]}/bin/node`;
  try {
    return realpathSync(optLink) === realpathSync(execPath) ? optLink : execPath;
  } catch {
    return execPath;
  }
}

// The runtime floor check, written WITHOUT quote characters of either kind: the same source string
// is embedded in a single-quoted `sh` argument and a double-quoted cmd.exe argument. The regex
// literal stands in for a string separator, and the comparison operators are inert inside cmd's
// quotes. Keep it that way — adding a quote breaks one of the two shims silently.
const FLOOR_CHECK = "const v=process.versions.node.split(/\\./).map(Number);process.exit(v[0]>22||(v[0]===22&&v[1]>=17)?0:1)";
// No parentheses: cmd.exe treats them as block delimiters, and an unescaped one inside a batch
// message ends the enclosing block while the file is PARSED — long before the branch is taken.
const FLOOR_TEXT = "Node 22.17 or newer for node:sqlite";

function posixShim({ name, nodeBin, entry, override }) {
  return `#!/bin/sh
# ${name} launcher — runs the Node validated at install; any other Node must pass the floor check first.
NODE="\${${override}:-${nodeBin}}"
if [ "$NODE" != "${nodeBin}" ] || [ ! -x "$NODE" ]; then
  command -v "$NODE" >/dev/null 2>&1 || NODE=node
  "$NODE" -e '${FLOOR_CHECK}' || {
    echo "${name}: needs ${FLOOR_TEXT}; $NODE is $("$NODE" -v 2>/dev/null || echo missing)" >&2
    exit 1
  }
fi
exec "$NODE" "${entry}" "$@"
`;
}

// CRLF throughout: cmd.exe misparses a batch file with bare LF line endings on some Windows builds.
//
// Branching is done with a label rather than a parenthesised `if (…)` block. cmd parses a block in
// full when it reaches the `if`, so a single unescaped parenthesis anywhere inside it — in a
// message, in a path — breaks the file even on the branch that is never taken. A label has no such
// trap. `if defined` guards the override expansion: an undefined %VAR% stays literal inside a batch
// file, so assigning it unconditionally would set NODE to the text "%VAR%". The override is expected
// to name a real executable; a batch file there would transfer control instead of returning.
function windowsShim({ name, nodeBin, entry, override }) {
  return [
    "@echo off",
    `rem ${name} launcher — runs the Node validated at install; any other Node must pass the floor check first.`,
    "setlocal",
    `set "NODE=${nodeBin}"`,
    `if not defined ${override} if exist "%NODE%" goto run`,
    `if defined ${override} set "NODE=%${override}%"`,
    `"%NODE%" -e "${FLOOR_CHECK}" 2>nul`,
    "if errorlevel 1 goto floor",
    ":run",
    `"%NODE%" "${entry}" %*`,
    "exit /b %ERRORLEVEL%",
    ":floor",
    `echo ${name}: needs ${FLOOR_TEXT}; %NODE% is unusable 1>&2`,
    "exit /b 1",
    "",
  ].join("\r\n");
}

export function shimFileName(name, platform = process.platform) {
  return platform === "win32" ? `${name}.cmd` : name;
}

export function shimContent(spec, platform = process.platform) {
  return platform === "win32" ? windowsShim(spec) : posixShim(spec);
}

/**
 * Write one launcher per entry into binDir. `entries` maps a shim name to the absolute JS entry it
 * runs; `override` names the environment variable that repoints the Node (SYNAPSE_NODE /
 * GRIMOIRE_NODE). Returns the absolute paths written.
 */
export function writeShims({ binDir, nodeBin, entries, override, platform = process.platform }) {
  mkdirSync(binDir, { recursive: true });
  const written = [];
  for (const [name, entry] of Object.entries(entries)) {
    const target = path.join(binDir, shimFileName(name, platform));
    const tmp = path.join(binDir, `.${path.basename(target)}.${process.pid}.${randomUUID()}.tmp`);
    try {
      writeFileSync(tmp, shimContent({ name, nodeBin, entry, override }, platform));
      // Windows decides executability by extension, so there is no bit to set there.
      if (platform !== "win32") chmodSync(tmp, 0o755);
      renameSync(tmp, target);
    } catch (error) {
      rmSync(tmp, { force: true });
      throw error;
    }
    written.push(target);
  }
  return written;
}
