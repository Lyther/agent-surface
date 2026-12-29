#!/usr/bin/env node
// End-to-end wrapped launch: install a service whose launcher finds Node through PATH into a disposable
// HOME, then run the EXACT generated command from the config (only the server after `--` is swapped for
// a probe) under the minimal PATH a host launches with. A disposable HOME — not a bin-directory
// override — keeps the generated command and the materialized wrapper on the same path, so the test
// exercises entry.command itself. live-provision starts the real server with the unchanged command.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { demoServiceCheckout, root } from "../lib/helpers.mjs";
import { provisioningStatus } from "../../src/compiler/provision.mjs";
import { mcpLaunchScriptCopy } from "../../src/compiler/merge.mjs";
import { pinnedNodePath } from "../../src/compiler/mcp-shims.mjs";
import { selectedMcpServiceEntries } from "../../src/compiler/targets.mjs";

const fixture = demoServiceCheckout();
const dir = mkdtempSync(path.join(os.tmpdir(), "as-wrapper-launch-"));

// Install into a disposable HOME so the config's "~" and the wrapper both resolve to the same place.
function install(home, dest, extra, target = "droid") {
  mkdirSync(home, { recursive: true });
  mkdirSync(dest, { recursive: true });
  return fixture.status(["install", "--target", target, "--dest", dest, "--category", "mcps", ...extra], {
    encoding: "utf8",
    // os.homedir() reads USERPROFILE on Windows and HOME elsewhere; set both so the disposable
    // home applies on every platform.
    env: { ...process.env, HOME: home, USERPROFILE: home },
  });
}

// The direct-launch case only needs the presence of the two launchers.
function seedBin(home, name, body = "#!/bin/sh\nexit 0\n") {
  const bin = path.join(home, ".local", "bin");
  mkdirSync(bin, { recursive: true });
  writeFileSync(path.join(bin, name), body, { mode: 0o755 });
}

// The real detector checks Synapse's Node floor.
async function serviceIsProvisionable(id, homedir) {
  const entries = (await selectedMcpServiceEntries(true, { mode: "install", scope: "project", optionalServices: new Set([id]) })).filter(([entryId]) => entryId === id);
  const status = provisioningStatus(entries, { homedir });
  const unmet = status.flatMap((service) => service.prerequisites.filter((prereq) => !prereq.satisfied && !prereq.optional).map((prereq) => prereq.id));
  return { ok: unmet.length === 0, unmet };
}

try {
  // ---- wrapped server: wrapper materialized AT the generated command path ----
  // The POSIX assertions inspect the executable shell wrapper. Windows uses node.exe
  // with the launcher module, exercised by the native provisioning acceptance.
  if (process.platform !== "win32") {
    const home = path.join(dir, "home");
    const dest = path.join(dir, "proj");
    const res = install(home, dest, ["--service", "demo", "-y"]);
    assert.equal(res.status, 0, `install failed: ${res.stderr || res.stdout}`);

    const entry = JSON.parse(readFileSync(path.join(dest, ".factory", "mcp.json"), "utf8")).mcpServers.demo;

    // The generated command is the materialized wrapper — config points exactly where the
    // wrapper was written (both resolve against the same $HOME), and it exists.
    const wrapper = path.join(home, ".local", "bin", "agent-surface-mcp-env");
    assert.equal(entry.command, wrapper, "generated command is the wrapper at the resolved $HOME path");
    assert.ok(existsSync(entry.command), "the wrapper exists at exactly the path the config launches");

    // The wrapper pins the install Node by absolute path (survives a minimal PATH).
    const wrapperText = readFileSync(entry.command, "utf8");
    assert.match(wrapperText, /^#!\/bin\/sh/, "wrapper is a shell script");
    assert.ok(wrapperText.includes(`node_bin='${pinnedNodePath()}'`), "wrapper pins the install Node by absolute path");
    assert.ok(statSync(entry.command).mode & 0o100, "wrapper is executable");
    // The wrapper execs a per-user copy of the launcher, never the installing checkout's own, so
    // deleting or moving that checkout leaves the launcher in place.
    const launcherCopy = path.join(home, ".local", "share", "agent-surface", "mcp-env-launch.mjs");
    assert.ok(wrapperText.includes(`exec "$node_bin" '${launcherCopy}' "$@"`), "the wrapper execs the per-user launcher copy");
    assert.ok(!wrapperText.includes(root), "the wrapper names nothing inside the installing checkout");
    assert.equal(readFileSync(launcherCopy, "utf8"), readFileSync(path.join(root, "src", "compiler", "mcp-env-launch.mjs"), "utf8"), "the copy is the shipped launcher");
    // An uninstall or a version manager can still remove the pinned executable.
    // The wrapper then falls back to PATH's node, as the first-party shims do, instead of failing.
    const staleWrapper = path.join(dir, "stale-node-wrapper");
    writeFileSync(staleWrapper, wrapperText.replace(pinnedNodePath(), path.join(dir, "removed-node", "node")), { mode: 0o755 });
    const fallback = spawnSync(staleWrapper, ["--", "/bin/sh", "-c", "printf fallback-ok"], {
      encoding: "utf8",
      env: { PATH: `${path.dirname(process.execPath)}:/usr/bin:/bin`, HOME: home },
    });
    assert.equal(fallback.stdout, "fallback-ok", `a wrapper whose pinned Node is gone launches through PATH's node: ${fallback.stderr}`);
    assert.equal(fallback.status, 0, fallback.stderr);
    const rerun = /is gone; using node from PATH \(rerun agent-surface install\)/;
    assert.match(fallback.stderr, rerun, "the fallback names the missing Node and the way to pin a new one");
    // An empty PATH directory stands for an IDE's PATH without a node.
    const noNodeBin = path.join(dir, "no-node-bin");
    mkdirSync(noNodeBin);
    const unusable = spawnSync(staleWrapper, ["--", "/bin/sh", "-c", "printf unreachable"], {
      encoding: "utf8",
      env: { PATH: noNodeBin, HOME: home },
    });
    assert.notEqual(unusable.status, 0, "without any node the launch fails");
    assert.equal(unusable.stdout, "", "nothing launches without a usable node");
    assert.match(unusable.stderr, rerun, "and says what to do about it");

    // The real command after "--" is the provisioning-resolved absolute surface-demo path (not the
    // bare name), so the wrapper finds it even when its install dir is not on the launch PATH.
    const terminator = entry.args.indexOf("--");
    const innerCommand = entry.args[terminator + 1];
    assert.ok(path.isAbsolute(innerCommand) && path.basename(innerCommand) === "surface-demo", `real command after -- is the resolved absolute surface-demo path, got: ${innerCommand}`);

    // Run the ACTUAL generated command with the config's own args (only the server after `--` swapped
    // for a probe) from a DIFFERENT cwd under a restricted PATH. The probe, like npx and the server npx
    // spawns, only starts when `env node` finds the Node the wrapper put first on PATH.
    const probe = path.join(dir, "probe");
    writeFileSync(probe, "#!/usr/bin/env node\nprocess.stdout.write(process.execPath);\n", { mode: 0o755 });
    const launch = spawnSync(entry.command, [...entry.args.slice(0, terminator + 1), probe], {
      encoding: "utf8", cwd: dir, env: { PATH: "/usr/bin:/bin", HOME: home },
    });
    assert.equal(launch.status, 0, `launch failed: ${launch.stderr}`);
    assert.equal(launch.stdout, process.execPath, "the launched process runs on the install's Node under a minimal PATH");

    // Kilo builds its config through its own merge, which must wrap the same server.
    const kiloDest = path.join(dir, "kilo");
    const kilo = install(home, kiloDest, ["--service", "demo"], "kilo");
    assert.equal(kilo.status, 0, `kilo install failed: ${kilo.stderr || kilo.stdout}`);
    const kiloCommand = JSON.parse(readFileSync(path.join(kiloDest, "kilo.jsonc"), "utf8")).mcp.demo.command;
    assert.deepEqual(kiloCommand, [entry.command, ...entry.args], "kilo launches the same wrapped command");
  }

  // ---- first-party server: direct launch preserved, no wrapper materialized -------
  const directHome = path.join(dir, "direct-home");
  seedBin(directHome, "synapse-bridge");
  seedBin(directHome, "synapse-hook");
  const provisionable = await serviceIsProvisionable("synapse", directHome);
  if (!provisionable.ok) {
    console.log(`mcp-wrapper-launch: synapse prerequisite unavailable here (${provisionable.unmet.join(", ")}) — skipping the direct-launch install case`);
  } else {
    const directDest = path.join(dir, "direct");
    const direct = install(directHome, directDest, ["--service", "synapse"]);
    assert.equal(direct.status, 0, `direct install failed: ${direct.stderr || direct.stdout}`);
    const directConfig = JSON.parse(readFileSync(path.join(directDest, ".factory", "mcp.json"), "utf8"));
    assert.equal(
      directConfig.mcpServers.synapse.command,
      path.join(directHome, ".local", "bin", "synapse-bridge"),
      "synapse keeps its direct launch command",
    );
    assert.ok(!existsSync(path.join(directHome, ".local", "bin", "agent-surface-mcp-env")), "an install that wraps nothing never materializes the wrapper");
    // Windows wraps the first-party .cmd launchers as well, so only POSIX leaves the copy unwritten.
    if (process.platform !== "win32") assert.ok(!existsSync(mcpLaunchScriptCopy(directHome)), "nor its launcher copy");
  }
} finally {
  fixture.remove();
  rmSync(dir, { recursive: true, force: true });
}

console.log("mcp-wrapper-launch: ok");
