#!/usr/bin/env node
// What counts as a usable executable on each platform, and what an install finds of a service's
// prerequisites.
import assert from "node:assert/strict";
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { binEntries } from "../../src/compiler/mcp-build.mjs";
import { writeShims } from "../../src/compiler/mcp-shims.mjs";
import { checkPrerequisites, isExecutableFile, launchNameOf, whichSync } from "../../src/compiler/prerequisites.mjs";
import { root, writeExecutable } from "../lib/helpers.mjs";

const dir = mkdtempSync(path.join(os.tmpdir(), "as-prerequisites-"));
try {
  const bin = path.join(dir, "toolx");
  writeFileSync(bin, "#!/bin/sh\n", { mode: 0o755 });
  const subdir = path.join(dir, "adir");
  mkdirSync(subdir);
  const nonexec = path.join(dir, "plain.txt");
  writeFileSync(nonexec, "not a program\n", { mode: 0o644 });

  // ---- Windows: the extension decides, not a permission bit ----
  // Only the executability rule is platform-driven, so these cases run against real files on any host.
  const winExe = path.join(dir, "tool.exe");
  writeFileSync(winExe, "MZ\n", { mode: 0o644 }); // no POSIX exec bit: irrelevant on Windows
  const winCmd = path.join(dir, "shim.cmd");
  writeFileSync(winCmd, "@echo off\n", { mode: 0o644 });
  const winBare = path.join(dir, "uv");
  writeFileSync(winBare, "not a windows program\n", { mode: 0o644 });
  assert.equal(isExecutableFile(winExe, "win32"), true, "a .exe is executable on Windows regardless of POSIX mode bits");
  assert.equal(isExecutableFile(winCmd, "win32"), true, "a .cmd shim is executable on Windows");
  assert.equal(isExecutableFile(winBare, "win32"), false, "an extensionless file is NOT executable on Windows");
  assert.equal(isExecutableFile(nonexec, "win32"), false, "a .txt file is NOT executable on Windows");
  assert.equal(isExecutableFile(subdir, "win32"), false, "a directory is NOT executable on Windows");
  assert.equal(isExecutableFile(winExe, "win32", { PATHEXT: ".COM;.BAT" }), false, "the host's PATHEXT decides: .EXE excluded → not executable");

  // PATH lookup applies PATHEXT: a bare name resolves to its .exe/.cmd; an extensionless file does not.
  const winEnv = { PATH: dir, PATHEXT: ".COM;.EXE;.BAT;.CMD" };
  assert.equal(whichSync("tool", { platform: "win32", env: winEnv }), path.resolve(winExe), "a bare Windows command resolves through PATHEXT");
  assert.equal(whichSync("shim", { platform: "win32", env: winEnv }), path.resolve(winCmd), "a .cmd shim resolves through PATHEXT");
  assert.equal(whichSync("tool.exe", { platform: "win32", env: winEnv }), path.resolve(winExe), "a command that already carries its extension is not double-suffixed");
  assert.equal(whichSync("uv", { platform: "win32", env: winEnv }), null, "an extensionless file on PATH does not resolve on Windows");
  assert.equal(whichSync("plain", { platform: "win32", env: winEnv }), null, "a non-PATHEXT extension on PATH does not resolve on Windows");

  // A resolved Windows binary must still match its bare registry command (npx → npx.cmd, uv → uv.exe).
  assert.equal(launchNameOf("C:\\Program Files\\nodejs\\npx.cmd", "win32"), "npx", "the Windows launch name drops the PATHEXT extension");
  assert.equal(launchNameOf("C:\\Users\\u\\.local\\bin\\uv.exe", "win32"), "uv", "…including .exe");
  assert.equal(launchNameOf("C:\\tools\\my.tool.exe", "win32"), "my.tool", "only the trailing extension is dropped");
  assert.equal(launchNameOf("C:\\data\\report.txt", "win32"), "report.txt", "a non-PATHEXT extension is kept (it is part of the name)");
  assert.equal(launchNameOf("/usr/local/bin/demo-mcp", "linux"), "demo-mcp", "POSIX keeps the plain basename");

  // ---- POSIX: the execute bit decides, which a Windows filesystem cannot express ----
  if (process.platform === "win32") {
    console.log("prerequisites: POSIX executability cases skipped on win32 (exec bits are not expressible)");
  } else {
    assert.equal(isExecutableFile(bin, "linux"), true, "an executable regular file is usable");
    assert.equal(isExecutableFile(subdir, "linux"), false, "a directory is NOT an executable file");
    assert.equal(isExecutableFile(nonexec, "linux"), false, "a non-executable regular file is NOT usable");
    assert.equal(isExecutableFile(path.join(dir, "missing"), "linux"), false, "a missing path is not executable");

    // A bit set for someone else is not "executable": an owned 0655 file has no owner execute bit, and
    // launching it fails with EACCES. root bypasses execute access, so the case cannot hold there.
    if (process.getuid?.() !== 0) {
      const ownerLocked = path.join(dir, "owner-locked");
      writeFileSync(ownerLocked, "#!/bin/sh\nexit 0\n", { mode: 0o655 });
      chmodSync(ownerLocked, 0o655);
      assert.equal(isExecutableFile(ownerLocked, "linux"), false, "a file the current user cannot execute is NOT usable");
      assert.equal(whichSync(ownerLocked, { platform: "linux" }), null, "and does not resolve as a launcher");
    }

    assert.equal(whichSync("toolx", { platform: "linux", env: { PATH: dir } }), path.resolve(bin), "resolves an executable PATH binary to an absolute path");
    assert.equal(whichSync("plain.txt", { platform: "linux", env: { PATH: dir } }), null, "a non-executable file on PATH does not resolve (POSIX)");
    assert.equal(whichSync("adir", { platform: "linux", env: { PATH: dir } }), null, "a directory on PATH does not resolve");
    assert.equal(whichSync("definitely-not-real-xyz", { platform: "linux", env: { PATH: dir } }), null, "missing command → null");
    assert.equal(whichSync(bin), path.resolve(bin), "an absolute-path input is returned when it is executable");
  }

  // ---- a service's prerequisites: declared paths first, then PATH ----
  {
    const home = path.join(dir, "home");
    const onPath = path.join(dir, "path-bin");
    const declaredServer = writeExecutable(path.join(home, "declared"), "server");
    const pathServer = writeExecutable(onPath, "server");
    const browser = writeExecutable(onPath, "browser");
    // An extensionless name is never executable on Windows, so the paths name this platform's file.
    const server = { id: "server", command: "server", paths: [`~/declared/${path.basename(declaredServer)}`] };
    const service = (...prerequisites) => ({ mcp: { server: { command: "server", args: [] } }, prerequisites });
    const check = (value, options) => checkPrerequisites(value, { homedir: home, env: { ...process.env, PATH: onPath }, ...options });

    const found = check(service(server, { id: "browser", command: "browser", launch_arg: "--executablePath" }));
    assert.deepEqual(found, { missing: [], command: declaredServer, args: ["--executablePath", browser] }, "a declared path beats PATH, ~/ is the home, and a launch_arg carries the path it found");
    assert.equal(check(service(server), { homedir: path.join(dir, "other-home") }).command, pathServer, "PATH is the fallback");

    // A missing one is listed by id; a directory in its place is not an executable.
    mkdirSync(path.join(home, "declared", "browser"));
    const partial = check(service(server, { id: "browser", paths: ["~/declared/browser"], launch_arg: "--executablePath" }));
    assert.deepEqual(partial.missing.map((item) => item.id), ["browser"]);
    assert.deepEqual([partial.command, partial.args], [declaredServer, []], "nothing points at what was not found");

    assert.deepEqual(check({}), { missing: [], command: undefined, args: [] }, "a pack without prerequisites misses nothing");
  }

  // ---- the first-party launchers are found where their installers write them, on both platforms ----
  // Otherwise an install builds the server and then reports its launcher missing.
  const { services } = JSON.parse(readFileSync(path.join(root, "src", "registry", "optional-services.json"), "utf8"));
  for (const platform of ["linux", "win32"]) {
    for (const id of ["synapse", "grimoire"]) {
      const home = path.join(dir, `${platform}-${id}`);
      const packageDir = path.join(root, "mcps", id);
      const manifest = JSON.parse(readFileSync(path.join(packageDir, "package.json"), "utf8"));
      const env = { PATH: "", PATHEXT: winEnv.PATHEXT };
      assert.notEqual(checkPrerequisites(services[id], { platform, homedir: home, env }).missing.length, 0, `${id} is missing on ${platform} before its installer ran`);
      const written = writeShims({ binDir: path.join(home, ".local", "bin"), nodeBin: process.execPath, entries: binEntries(packageDir, manifest), override: "UNUSED", platform });
      const { missing, command } = checkPrerequisites(services[id], { platform, homedir: home, env });
      assert.deepEqual(missing, [], `${id}'s launchers satisfy the registry on ${platform}`);
      assert.ok(written.includes(command), `${id} launches one of its own shims on ${platform}`);
    }
  }
} finally {
  rmSync(dir, { recursive: true, force: true });
}

console.log("prerequisites: ok");
