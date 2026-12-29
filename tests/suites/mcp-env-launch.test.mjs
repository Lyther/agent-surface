#!/usr/bin/env node
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { launchSpec, withRuntimePath } from "../../src/compiler/mcp-env-launch.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const launcher = path.join(root, "src", "compiler", "mcp-env-launch.mjs");
const dir = mkdtempSync(path.join(tmpdir(), "as-mcp-launch-"));
try {
  // ---- end-to-end: the command line and working directory arrive unchanged ----
  const probe = "process.stdout.write(JSON.stringify({ args: process.argv.slice(1), cwd: process.cwd() }))";
  const launch = (...argv) => spawnSync(process.execPath, [launcher, ...argv], { encoding: "utf8", cwd: dir });
  const run = launch("--", process.execPath, "-e", probe, "--", "a b", "--flag");
  assert.equal(run.status, 0, `launcher exits 0 when the child succeeds: ${run.stderr}`);
  assert.deepEqual(JSON.parse(run.stdout), { args: ["a b", "--flag"], cwd: realpathSync(dir) }, "only the first -- is the launcher's own, and there is no cd");
  assert.equal(launch(process.execPath, "-e", "process.stdout.write('bare')").stdout, "bare", "a bare command (no --) is tolerated");

  // ---- the validated Node reaches the CHILD's PATH (whole-chain launch fix) ----
  assert.deepEqual(withRuntimePath({ PATH: "/usr/bin:/bin" }, "/opt/n/bin/node"), { PATH: `/opt/n/bin${path.delimiter}/usr/bin:/bin` }, "the running Node's directory is prepended to the child PATH");
  assert.deepEqual(withRuntimePath({}, "/opt/n/bin/node"), { PATH: "/opt/n/bin" }, "an absent PATH becomes just the Node directory");
  assert.deepEqual(withRuntimePath({ PATH: `/opt/n/bin${path.delimiter}/usr/bin` }, "/opt/n/bin/node"), { PATH: `/opt/n/bin${path.delimiter}/usr/bin` }, "an already-present directory is not duplicated");
  assert.equal(withRuntimePath({ PATH: "/usr/bin", KEEP: "yes" }, "/opt/n/bin/node").KEEP, "yes", "other variables are untouched");

  // A macOS login shell re-sorts PATH, which can leave the pinned directory behind another Node.
  const nodeFile = process.platform === "win32" ? "node.exe" : "node";
  const [otherNode, userBin, pinned] = ["other-node", "user-bin", "pinned"].map((name) => path.join(dir, name));
  const pinnedNode = path.join(pinned, nodeFile);
  const searchPath = (...entries) => entries.join(path.delimiter);
  mkdirSync(otherNode);
  mkdirSync(userBin);
  writeFileSync(path.join(otherNode, nodeFile), "#!/bin/sh\nexit 42\n", { mode: 0o755 });
  const promoted = withRuntimePath({ PATH: searchPath(userBin, otherNode, pinned) }, pinnedNode);
  assert.deepEqual(promoted, { PATH: searchPath(pinned, userBin, otherNode) }, "a directory listed behind another Node moves to the front and appears once");
  assert.deepEqual(withRuntimePath(promoted, pinnedNode), promoted, "a repeat launch changes nothing");
  const unshadowed = { PATH: searchPath(userBin, pinned, otherNode) };
  assert.deepEqual(withRuntimePath(unshadowed, pinnedNode), unshadowed, "a directory that already wins keeps its place, so the user's tools ahead of it still resolve first");

  // The child's PATH must actually start with the Node the wrapper runs under.
  const pathProbe = spawnSync(process.execPath, [launcher, "--", process.execPath, "-e", "process.stdout.write(process.env.PATH)"], {
    encoding: "utf8",
    env: { PATH: "/usr/bin:/bin" },
  });
  assert.equal(pathProbe.status, 0);
  assert.equal(pathProbe.stdout.split(path.delimiter)[0], path.dirname(process.execPath), "the child's PATH starts with the validated Node's directory");

  // The real defect: a `#!/usr/bin/env node` child (npx, and everything npx spawns) cannot start when
  // the host launches with a minimal PATH. Through the wrapper it must start. Shebangs are a POSIX
  // mechanism — Windows has none, and its equivalent (npm's .cmd shims) is covered by launchSpec
  // above and by the native launch acceptance in the live-launch suite.
  if (process.platform !== "win32") {
    const envShebang = path.join(dir, "env-shebang-child");
    writeFileSync(envShebang, "#!/usr/bin/env node\nprocess.stdout.write('started');\n", { mode: 0o755 });
    const wrappedRun = spawnSync(process.execPath, [launcher, "--", envShebang], {
      encoding: "utf8",
      env: { PATH: "/usr/bin:/bin", HOME: process.env.HOME },
    });
    assert.equal(wrappedRun.status, 0, `a #!/usr/bin/env node child starts under a minimal PATH via the wrapper: ${wrappedRun.stderr}`);
    assert.equal(wrappedRun.stdout, "started", "the env-shebang child actually ran");
    const shadowedRun = spawnSync(process.execPath, [launcher, "--", envShebang], {
      encoding: "utf8",
      env: { PATH: searchPath(otherNode, path.dirname(process.execPath), "/usr/bin", "/bin"), HOME: process.env.HOME },
    });
    assert.equal(shadowedRun.status, 0, `the child runs on the validated Node when PATH lists another one first: ${shadowedRun.stderr}`);
    assert.equal(shadowedRun.stdout, "started", "the child ran on the validated Node, not the shadowing one");
    if (!existsSync("/usr/bin/node")) {
      // Control (only where /usr/bin/node does not mask the dependency): the same child fails directly.
      const direct = spawnSync(envShebang, [], { encoding: "utf8", env: { PATH: "/usr/bin:/bin" } });
      assert.notEqual(direct.status, 0, "control: the same child fails under a minimal PATH without the wrapper");
    }
  }

  // ---- Windows: PATH is spelled `Path`, and must be EXTENDED, not shadowed ----
  // Creating a second `PATH` variable next to Windows' own `Path` leaves the child resolving an
  // ambiguous search path; the runtime directory has to be prepended to the existing one.
  const winPath = withRuntimePath({ Path: "C:\\Windows\\system32", SystemRoot: "C:\\Windows" }, "C:\\Program Files\\nodejs\\node.exe", "win32");
  assert.deepEqual(Object.keys(winPath).sort(), ["Path", "SystemRoot"], "no second PATH variable is introduced on Windows");
  assert.equal(winPath.Path.split(path.win32.delimiter)[0], "C:\\Program Files\\nodejs", "the pinned Node directory is prepended to the existing Path");
  assert.equal(winPath.Path, `C:\\Program Files\\nodejs;C:\\Windows\\system32`, "Windows entries are joined with ';' regardless of the host running the install");
  assert.equal(
    withRuntimePath({ Path: "C:\\PROGRAM FILES\\NODEJS" }, "C:\\Program Files\\nodejs\\node.exe", "win32").Path,
    "C:\\PROGRAM FILES\\NODEJS", "an already-present directory is not duplicated (Windows paths are case-insensitive)",
  );

  // ---- Windows: npm's .cmd shims must go through cmd.exe, correctly quoted ----
  // Node refuses to spawn a .cmd/.bat without a shell, and `shell: true` would join the arguments
  // unquoted — which breaks every `C:\Program Files\…` path. A real .exe is still spawned directly.
  const direct = launchSpec("C:\\Program Files\\nodejs\\node.exe", ["a b"], "win32", "C:\\Windows\\system32\\cmd.exe");
  assert.deepEqual(direct, { file: "C:\\Program Files\\nodejs\\node.exe", args: ["a b"], options: {} }, "a Windows .exe is spawned directly, arguments untouched");
  assert.deepEqual(
    launchSpec("/opt/homebrew/bin/npx", ["-y", "pkg"], "darwin"),
    { file: "/opt/homebrew/bin/npx", args: ["-y", "pkg"], options: {} }, "POSIX is unchanged: no shell, no rewriting",
  );
  const batch = launchSpec("C:\\Program Files\\nodejs\\npx.cmd", ["-y", "chrome-devtools-mcp@1.8.0", "--executablePath", "C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe"], "win32", "C:\\Windows\\system32\\cmd.exe");
  assert.equal(batch.file, "C:\\Windows\\system32\\cmd.exe", "a .cmd shim is run by the interpreter named in ComSpec");
  assert.deepEqual(batch.args.slice(0, 3), ["/d", "/s", "/c"], "AutoRun is disabled (/d) and the outer quotes are stripped verbatim (/s)");
  assert.equal(batch.options.windowsVerbatimArguments, true, "the command line is passed verbatim so our own quoting survives");
  assert.equal(
    batch.args[3],
    '""C:\\Program Files\\nodejs\\npx.cmd" "-y" "chrome-devtools-mcp@1.8.0" "--executablePath" "C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe""',
    "every token is quoted, so spaces and (x86) parentheses survive intact",
  );
  assert.match(launchSpec("x.bat", ['say "hi"'], "win32", "cmd.exe").args[3], /\\"hi\\"/, "an embedded quote is escaped rather than terminating the token");
  assert.equal(launchSpec("C:\\t\\shim.CMD", [], "win32", "cmd.exe").file, "cmd.exe", "the batch extension test is case-insensitive");

  // ---- exit status + no-command guard -----------------------------------
  const exit7 = spawnSync(process.execPath, [launcher, "--", process.execPath, "-e", "process.exit(7)"], { encoding: "utf8" });
  assert.equal(exit7.status, 7, "the child's exit code propagates");
  for (const argv of [[], ["--"]]) {
    const noCommand = spawnSync(process.execPath, [launcher, ...argv], { encoding: "utf8" });
    assert.equal(noCommand.status, 2, "a launch with no command fails");
    assert.match(noCommand.stderr, /^mcp-env-launch: no command given \(expected: -- <command> \[args\.\.\.\]\)$/m);
  }

  // ---- started through a symlinked directory ----------------------------
  // Node runs a main module from its real path, so a launcher reached through a link (macOS /tmp, a
  // home behind one) must still launch rather than exit as though it had been imported.
  if (process.platform !== "win32") {
    const linked = path.join(dir, "linked");
    symlinkSync(path.dirname(launcher), linked, "dir");
    const viaLink = spawnSync(process.execPath, [path.join(linked, path.basename(launcher)), "--", process.execPath, "-e", "process.stdout.write('linked-ok')"], { encoding: "utf8" });
    assert.equal(viaLink.stdout, "linked-ok", `a launcher started through a symlinked directory still launches: ${viaLink.stderr}`);
  }
} finally {
  rmSync(dir, { recursive: true, force: true });
}

console.log("mcp-env-launch: ok");
