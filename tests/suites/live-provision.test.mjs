#!/usr/bin/env node
// Provision a credentialed local service in a disposable registry, then start the
// real built Grimoire server with exactly the command the host received. The
// separate probe verifies env forwarding without logging real credentials.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { credentialServiceCheckout } from "../lib/helpers.mjs";
import { mcpSession, minimalLaunchEnv } from "../lib/mcp-session.mjs";

// Opt-in guard. Not process.exit(): these suites are imported by the shared runner, so
// exiting here would silently end the whole run and report success for suites never run.
const enabled = process.env.AGENT_SURFACE_LIVE_PROVISION === "1";
if (!enabled) console.log("live-provision: skipped (set AGENT_SURFACE_LIVE_PROVISION=1 to run the local provisioning acceptance with a built Grimoire server)");

if (enabled) {
  const fixture = credentialServiceCheckout();
  const windows = process.platform === "win32";

  const dir = mkdtempSync(path.join(os.tmpdir(), "as-live-prov-"));
  try {
    const home = path.join(dir, "home");
    const dest = path.join(dir, "project");
    mkdirSync(home, { recursive: true });
    mkdirSync(dest, { recursive: true });
    const install = fixture.status([
      "install", "--target", "droid", "--dest", dest, "--category", "mcps", "--service", "demo", "-y",
    ], { env: { ...process.env, HOME: home, USERPROFILE: home } });
    assert.equal(install.status, 0, install.stderr || install.stdout);
    assert.match(install.stdout, /surface-demo MISSING/);
    assert.match(install.stdout, /provisioning: ok local demo launcher/);
    const entry = JSON.parse(readFileSync(path.join(dest, ".factory", "mcp.json"), "utf8")).mcpServers.demo;
    assert.ok(existsSync(entry.command), "the wrapper exists at the generated path");
    const inner = entry.args[entry.args.indexOf("--") + 1];
    assert.equal(inner, path.join(home, ".local", "bin", windows ? "surface-demo.cmd" : "surface-demo"));
    assert.ok(existsSync(inner));
    if (windows) assert.equal(entry.command, process.execPath);
    const envFlag = entry.args.indexOf("--as-env-file");
    assert.notEqual(envFlag, -1, "the resolved env-file path is baked into the launch args");
    const envFile = entry.args[envFlag + 1];
    assert.equal(envFile, path.join(dest, ".env"), "the baked path is the installer-resolved project .env");
    writeFileSync(envFile, "DEMO_LABEL=operator-authored\n", { mode: 0o600 });

    const session = await mcpSession(entry.command, entry.args, { cwd: os.tmpdir(), env: minimalLaunchEnv(home) }, async ({ call, serverInfo }) => {
      const { tools } = await call("tools/list", {});
      return { serverInfo, names: tools.map((tool) => tool.name) };
    });
    assert.equal(session.serverInfo.name, "grimoire");
    assert.deepEqual(session.names.sort(), ["grimoire_get", "grimoire_search"]);

    // Keep the generated wrapper and arguments up to the inner program.
    const probe = path.join(dir, windows ? "probe.cmd" : "probe.sh");
    writeFileSync(probe, windows
      ? "@echo off\r\necho DEMO_LABEL=%DEMO_LABEL%\r\n"
      : "#!/bin/sh\nprintf 'DEMO_LABEL=%s' \"$DEMO_LABEL\"\n", { mode: 0o755 });
    const launchArgs = entry.args.slice(0, entry.args.indexOf("--") + 1).concat([probe]);

    const launched = spawnSync(entry.command, launchArgs, {
      encoding: "utf8",
      cwd: dir, // a different working directory: the env-file must not be found by proximity
      env: minimalLaunchEnv(home),
    });
    assert.equal(launched.status, 0, `diagnostic launch failed: ${launched.stderr}`);
    assert.equal(launched.stdout.trim(), "DEMO_LABEL=operator-authored", "the env-file value reaches the launched process under a minimal PATH from another directory");
  } finally {
    fixture.remove();
    rmSync(dir, { recursive: true, force: true, maxRetries: 20, retryDelay: 250 });
  }

  console.log("live-provision: ok");
}
