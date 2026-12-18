#!/usr/bin/env node
// Install-level provisioning gating, exercised through the real CLI against the real registry — but
// NEVER running a real package manager: no install here passes -y, and without it a headless install
// runs no recipe, so a prerequisite missing from the disposable HOME is reported, never installed on
// the developer's machine.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { MCP_ENV_LAUNCHER, mcpLaunchScriptCopy } from "../../src/compiler/merge.mjs";
import { optionalPackWarningLines } from "../../src/compiler/install.mjs";
import { dedupeActions } from "../../src/compiler/provision-exec.mjs";
import { provisioningStatus, selectRecipe } from "../../src/compiler/provision.mjs";
import { selectedMcpServiceEntries } from "../../src/compiler/targets.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const cli = path.join(root, "src", "cli.mjs");
const dir = mkdtempSync(path.join(os.tmpdir(), "as-prov-install-"));

// REA is selected by name, never by a general or asset-category install.
for (const categories of [undefined, ["mcps"], ["development"], ["cybersecurity"]]) {
  const entries = await selectedMcpServiceEntries(true, {
    mode: "build", scope: "user", categoryFilter: categories && new Set(categories),
  });
  assert.ok(!entries.some(([id]) => id === "rea"), "REA stays opt-in");
}
// The full profile wires the first-party baseline and every categorized service, and still not REA.
const fullProfileIds = (await selectedMcpServiceEntries(true, {
  mode: "install", scope: "user", categoryFilter: null, fullProfile: true,
})).map(([id]) => id);
assert.deepEqual(fullProfileIds, ["chrome-devtools", "fenjing", "grimoire", "openosint", "synapse"]);
assert.ok(!fullProfileIds.includes("rea"), "REA stays opt-in under the full profile");
const reaEntries = await selectedMcpServiceEntries(true, {
  mode: "build", scope: "user", categoryFilter: new Set(["mcps"]), optionalServices: new Set(["rea"]),
});
assert.deepEqual(reaEntries.map(([id]) => id), ["rea"]);
assert.deepEqual(reaEntries[0][1].mcp.server, { type: "stdio", command: "rea", args: ["mcp"] });

// ---- excludeServices is the single wiring-exclusion chokepoint --------------------
// A service dropped for failed provisioning must vanish from the entry list WITHOUT being reported as
// a "missing" explicitly-requested service (exclusion happens after the request is validated).
{
  const ctx = (extra) => ({ mode: "install", scope: "project", optionalServices: new Set(["openosint"]), ...extra });
  const included = await selectedMcpServiceEntries(true, ctx());
  assert.deepEqual(included.map(([id]) => id), ["openosint"], "the requested service is selected");
  const excluded = await selectedMcpServiceEntries(true, ctx({ excludeServices: new Set(["openosint"]) }));
  assert.deepEqual(excluded.map(([id]) => id), [], "excludeServices drops the service and does not raise a missing-service error");
}

function install(home, dest, env) {
  mkdirSync(home, { recursive: true });
  mkdirSync(dest, { recursive: true });
  return spawnSync(process.execPath, [cli, "install", "--target", "droid", "--dest", dest, "--category", "mcps", "--service", "openosint"], {
    encoding: "utf8",
    // os.homedir() reads USERPROFILE on Windows and HOME elsewhere; set both so the disposable
    // home applies on every platform.
    env: { ...env, HOME: home, USERPROFILE: home },
  });
}

// Same disposable-home install, for an arbitrary service selection.
function installServices(home, dest, services) {
  mkdirSync(home, { recursive: true });
  mkdirSync(dest, { recursive: true });
  return spawnSync(process.execPath, [cli, "install", "--target", "droid", "--dest", dest, "--category", "mcps", ...services.flatMap((id) => ["--service", id])], {
    encoding: "utf8",
    env: { ...process.env, HOME: home, USERPROFILE: home },
  });
}

try {
  // ---- a partial install must not rewrite a WORKING sibling's configuration -----------
  // Requesting a service whose prerequisite cannot be established drops that service — but every
  // surviving service must stay on the normal resolution path. Rebuilding them without launch
  // wiring would silently downgrade an already-working server to a bare command with no wrapper and
  // no browser path, which then fails to launch under a host's minimal PATH.
  {
    const home = path.join(dir, "partial-home");
    const dest = path.join(dir, "partial-proj");
    const first = installServices(home, dest, ["chrome-devtools"]);
    const configPath = path.join(dest, ".factory", "mcp.json");
    if (first.status !== 0 || !existsSync(configPath)) {
      console.log("provision-install: chrome-devtools prerequisites absent here — skipping the partial-install regression case");
    } else {
      const before = readFileSync(configPath, "utf8");
      assert.match(before, /--executablePath/, "the baseline install wired the resolved browser");
      // synapse-bridge is absent from this disposable HOME, and nothing authorizes installing it.
      const mixed = installServices(home, dest, ["chrome-devtools", "synapse"]);
      assert.notEqual(mixed.status, 0, "an incomplete request reports non-zero");
      assert.match(mixed.stdout, /skipping config for .*synapse/, "the service that could not be established is dropped");
      assert.equal(readFileSync(configPath, "utf8"), before, "the working sibling's configuration is byte-identical — not rewritten with an unresolved command");
      const still = JSON.parse(before).mcpServers["chrome-devtools"];
      assert.ok(existsSync(still.command), "its launch command still exists on disk");
      assert.ok(!Object.hasOwn(JSON.parse(before).mcpServers, "synapse"), "the dropped service was never wired");
    }
  }

  // ---- Arch/openSUSE browser provisioning: Chromium from the official repo ----------
  // Chrome has no official Arch/openSUSE package, so the browser prerequisite must select that
  // distro's chromium recipe instead of having none (which previously made it a hard blocker).
  // Asserted against the REAL registry by exposing only one package manager on PATH. (Full detection
  // is not used here: this host's own /Applications Chrome would satisfy the absolute detect paths.)
  const registry = JSON.parse(readFileSync(path.join(root, "src", "registry", "optional-services.json"), "utf8")).services;
  const browserPrereq = registry["chrome-devtools"].provisioning.prerequisites.find((p) => p.id === "google-chrome");
  assert.equal(browserPrereq.launch_arg, "--executablePath", "the browser prerequisite wires its resolved path into the launch command");
  assert.ok(browserPrereq.detect.paths.includes("/usr/bin/chromium"), "chromium is a detected browser location, so an Arch/openSUSE install resolves after provisioning");
  // Selecting a Linux recipe means resolving its package manager under the POSIX executable-bit
  // rule, and a Windows filesystem cannot express that bit — so this block runs where the rule it
  // depends on exists. The registry contracts below are pure data and are checked everywhere.
  if (process.platform !== "win32") {
    const pickLinuxRecipe = (manager) => {
      const bin = path.join(dir, `${manager}-bin`);
      mkdirSync(bin, { recursive: true });
      writeFileSync(path.join(bin, manager), "#!/bin/sh\n", { mode: 0o755 });
      return selectRecipe(browserPrereq.recipes.linux, { platform: "linux", env: { PATH: bin } });
    };
    assert.deepEqual(pickLinuxRecipe("pacman").run, ["sudo", "pacman", "-S", "--noconfirm", "chromium"], "Arch installs chromium via pacman");
    assert.deepEqual(pickLinuxRecipe("zypper").run, ["sudo", "zypper", "--non-interactive", "install", "chromium"], "openSUSE installs chromium via zypper");
    assert.deepEqual(pickLinuxRecipe("apt-get").run, ["sudo", "apt-get", "install", "-y", "google-chrome-stable"], "Debian/Ubuntu still installs Google Chrome from the Google apt repo");
    assert.equal(selectRecipe(browserPrereq.recipes.linux, { platform: "linux", env: { PATH: path.join(dir, "empty-bin") } }), null, "a Linux host with no supported package manager reports no runnable browser recipe");
  }

  // ---- Windows setup contracts, asserted against the REAL registry --------------------
  const openosintPrereqs = registry.openosint.provisioning.prerequisites;
  const uvPrereq = openosintPrereqs.find((p) => p.id === "uv");

  // The same-run bootstrap must close on Windows too: whatever installs uv has to leave it somewhere
  // re-detection already looks. WinGet packages install into WinGet's own portable locations, which
  // are not on the running process's PATH and are not a declared detect path — so the next
  // `uv tool install` would still fail. The standalone installer targets ~/.local/bin, which IS one.
  const uvWin = selectRecipe(uvPrereq.recipes.win32, { platform: "win32", env: { PATH: "" } });
  assert.ok(uvWin, "a Windows host with no package manager can still bootstrap uv (no `requires` gate)");
  assert.ok(uvWin.run.join(" ").includes("astral.sh/uv/install.ps1"), "Windows uses the standalone installer, whose install directory is predictable");
  // PowerShell 7 first: an install started from a pwsh terminal exports a PSModulePath that Windows
  // PowerShell 5.1 cannot load its own modules from, which breaks the installer outright.
  assert.equal(uvPrereq.recipes.win32[0].requires, "pwsh", "PowerShell 7 is preferred when available");
  assert.equal(selectRecipe(uvPrereq.recipes.win32, { platform: "win32", env: { PATH: "" } }).run[0], "powershell", "Windows PowerShell remains the fallback where pwsh is absent");
  assert.ok(!JSON.stringify(uvPrereq.recipes.win32).includes("ExecutionPolicy"), "-ExecutionPolicy is not requested: it pulls in the very module that fails to load, and `iex` of a string is not governed by it");
  assert.ok(!JSON.stringify(uvPrereq.recipes.win32).includes("winget"), "no WinGet uv recipe: its portable install location is not a declared detect path, so the same-run bootstrap would break");
  assert.ok(uvPrereq.detect.paths.includes("~/.local/bin/uv.exe"), "the standalone installer's Windows target IS a declared detect path, closing the bootstrap");

  // Once the operator has authorized installation, WinGet must not stop for agreements or prompts.
  for (const [service, id] of [["synapse", "node-runtime"], ["grimoire", "node-runtime"], ["chrome-devtools", "node-runtime"], ["chrome-devtools", "google-chrome"]]) {
    const recipe = registry[service].provisioning.prerequisites.find((p) => p.id === id).recipes.win32[0];
    assert.equal(recipe.requires, "winget", `${service}/${id} uses winget on Windows`);
    for (const flag of ["--silent", "--disable-interactivity", "--accept-package-agreements", "--accept-source-agreements"]) {
      assert.ok(recipe.run.includes(flag), `${service}/${id} carries the granted authorization into WinGet as ${flag}`);
    }
    assert.equal(recipe.elevation, true, `${service}/${id} declares that its machine-wide install still needs OS elevation`);
  }

  // The extras probe must ask uv where its tool environments live rather than assume a layout:
  // Windows uv defaults to %APPDATA%\uv\data\tools, so a hard-coded POSIX path drops a good install.
  const extras = openosintPrereqs.find((p) => p.id === "openosint-extras").detect.python;
  assert.deepEqual(extras.interpreter_root, { prerequisite: "uv", run: ["tool", "dir"] }, "the extras interpreter root is resolved from the detected uv");
  assert.ok(extras.interpreter_subpaths.includes("openosint/Scripts/python.exe"), "the Windows venv layout is covered under that root");
  assert.ok(!JSON.stringify(extras.interpreter).includes("Scripts"), "no hard-coded Windows tool directory remains in the fallback list");
  assert.ok(openosintPrereqs.indexOf(uvPrereq) < openosintPrereqs.findIndex((p) => p.id === "openosint-extras"), "uv is detected before the extras that query it (registry order is dependency order)");

  // ---- an optional prerequisite must not be able to fail a required one -------------------
  // `optional` is a promise that a failure here cannot drop the service. Sharing one command between
  // a required and an optional prerequisite silently breaks that promise: dedupeActions collapses
  // identical run lists into a SINGLE action, so the two stop being independently installable and
  // one unresolvable optional package fails the install the service needs. Asserted registry-wide —
  // this is a shape no service may adopt, not an openosint detail. (A command may still be shared
  // between two REQUIRED prerequisites; that is what dedupe is for, and openosint-mcp and
  // openosint-extras do exactly that.)
  // Checked on the DECLARED recipes, before deduplication. Which of the two survives the collapse
  // depends on registry order; the hazard does not, since either way the prerequisites stop being
  // independently installable. Comparing after the collapse would accept the same defect written in
  // the other order.
  const recipeKey = (recipe) => JSON.stringify([recipe.run, recipe.cwd ?? null]);
  // That key has to stay the one the executor actually collapses on, or this check quietly drifts
  // away from the behavior it exists to constrain.
  assert.equal(dedupeActions([{ run: ["a"], cwd: null }, { run: ["a"] }]).length, 1, "dedupeActions collapses on run + cwd, an absent cwd being null — the key used here");
  assert.equal(dedupeActions([{ run: ["a"], cwd: null }, { run: ["a"], cwd: "repo" }]).length, 2, "and keeps recipes differing in either part");
  for (const [serviceId, service] of Object.entries(registry)) {
    for (const platform of ["darwin", "linux", "win32"]) {
      const declared = new Map();
      for (const prereq of service.provisioning?.prerequisites ?? []) {
        for (const recipe of prereq.recipes?.[platform] ?? []) {
          const optional = prereq.optional === true;
          const seen = declared.get(recipeKey(recipe));
          if (seen) assert.equal(seen.optional, optional, `${serviceId}/${platform}: ${seen.id} and ${prereq.id} share one recipe across the optional boundary, so the optional one's failure would drop the service`);
          else declared.set(recipeKey(recipe), { id: prereq.id, optional });
        }
      }
    }
  }

  // openosint's optional lookup tools are the required install PLUS three packages. Being a strict
  // superset is what makes the second install safe to run after the first: it can only add, and a
  // requirement set uv cannot RESOLVE is rejected before it replaces anything, so the environment
  // the first step built survives. That is a claim about resolution failure specifically — not about
  // an install interrupted midway.
  for (const platform of ["darwin", "linux", "win32"]) {
    const required = openosintPrereqs.find((p) => p.id === "openosint-mcp").recipes[platform][0].run;
    const withTools = openosintPrereqs.find((p) => p.id === "openosint-tools").recipes[platform][0].run;
    assert.deepEqual(withTools.slice(0, required.length), required, `${platform}: the optional tools install extends the required one rather than diverging from it`);
    assert.deepEqual(withTools.slice(required.length), ["--with", "holehe", "--with", "sublist3r", "--with", "sherlock-project"], `${platform}: and adds exactly the lookup packages`);
  }

  // ---- launch_arg wiring: the resolved browser path reaches the generated launch command ----
  const wired = await selectedMcpServiceEntries(true, {
    mode: "install", scope: "project", optionalServices: new Set(["chrome-devtools"]),
    launchWiring: { "chrome-devtools": { command: "/abs/bin/npx", args: ["--executablePath", "/usr/bin/chromium"] } },
  });
  const [, chromeSvc] = wired.find(([id]) => id === "chrome-devtools");
  assert.equal(chromeSvc.mcp.server.command, "/abs/bin/npx", "the bare launch command is replaced by the resolved absolute path");
  assert.deepEqual(chromeSvc.mcp.server.args.slice(-2), ["--executablePath", "/usr/bin/chromium"], "the provisioned browser path is appended as --executablePath");

  // ---- an env-shebang launch binary is wrapped so the validated Node reaches the WHOLE chain ----
  // npx is `#!/usr/bin/env node`, and so is the MCP bin npx spawns: under a host's minimal PATH the
  // chain dies at `env: node`. Such a server launches through the wrapper (which puts the validated
  // Node on the child's PATH) — but must NOT receive the credential env-file, since it declares none.
  // Shebangs are a POSIX mechanism; the Windows equivalent (a .cmd shim) is asserted below.
  if (process.platform !== "win32") {
    const envShebangCmd = path.join(dir, "npx-like");
    writeFileSync(envShebangCmd, "#!/usr/bin/env node\n", { mode: 0o755 });
    const shebangWired = await selectedMcpServiceEntries(true, {
      mode: "install", scope: "project", optionalServices: new Set(["chrome-devtools"]), envFilePath: path.join(dir, "proj.env"),
      launchWiring: { "chrome-devtools": { command: envShebangCmd, args: ["--executablePath", "/usr/bin/chromium"] } },
    });
    const [, shebangSvc] = shebangWired.find(([id]) => id === "chrome-devtools");
    assert.equal(path.basename(shebangSvc.mcp.server.command), "agent-surface-mcp-env", "an env-shebang launch binary is routed through the runtime wrapper");
    assert.ok(!shebangSvc.mcp.server.args.includes("--as-env-file"), "a keyless server wrapped only for the runtime PATH is NOT handed the credential env-file");
    assert.equal(shebangSvc.mcp.server.args.filter((a) => a === "--executablePath").length, 1, "the browser path is appended exactly once");
    assert.equal(shebangSvc.mcp.server.args[shebangSvc.mcp.server.args.indexOf("--") + 1], envShebangCmd, "the real command follows the -- terminator");
  }

  // ---- native Windows: the wrapper is the pinned node.exe, and .cmd shims route through it ----
  // npm installs console entry points as .cmd shims that fall back to a bare `node` (no node.exe is
  // adjacent to an npx cache dir), and a Node-based host cannot spawn a batch file directly at all.
  // So a Windows install wraps them — but the wrapper must NOT itself be a .cmd/extensionless stub
  // for the same reason: it is the install-pinned node.exe plus the launcher module.
  const winCmd = "C:\\Program Files\\nodejs\\npx.cmd";
  const winChrome = "C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe";
  const winWired = await selectedMcpServiceEntries(true, {
    mode: "install", scope: "project", platform: "win32", optionalServices: new Set(["chrome-devtools"]),
    envFilePath: path.join(dir, "proj.env"),
    launchWiring: { "chrome-devtools": { command: winCmd, args: ["--executablePath", winChrome] } },
  });
  const [, winSvc] = winWired.find(([id]) => id === "chrome-devtools");
  assert.equal(winSvc.mcp.server.command, process.execPath, "on Windows the wrapper is the install-pinned node.exe — a real executable every host can spawn");
  assert.equal(winSvc.mcp.server.args[0], mcpLaunchScriptCopy(), "the per-user launcher copy, not the checkout's module, is node's first argument");
  assert.ok(!winSvc.mcp.server.args.includes("--as-env-file"), "a keyless server still receives no credential env-file on Windows");
  assert.equal(winSvc.mcp.server.args[winSvc.mcp.server.args.indexOf("--") + 1], winCmd, "the real .cmd shim follows the -- terminator (the launcher runs it through cmd.exe)");
  assert.deepEqual(winSvc.mcp.server.args.slice(-2), ["--executablePath", winChrome], "the provisioned Windows browser path is wired exactly once");
  assert.equal(winSvc.mcp.server.args.filter((a) => a === "--executablePath").length, 1);

  // A Windows .exe launch binary is self-sufficient: no shim, no PATH lookup → direct launch.
  const winExeWired = await selectedMcpServiceEntries(true, {
    mode: "install", scope: "project", platform: "win32", optionalServices: new Set(["chrome-devtools"]),
    launchWiring: { "chrome-devtools": { command: "C:\\tools\\thing.exe" } },
  });
  assert.equal(winExeWired.find(([id]) => id === "chrome-devtools")[1].mcp.server.command, "C:\\tools\\thing.exe", "a Windows .exe keeps its direct launch path");

  // ---- a HOME-relative registry command still takes the resolved path ----------------------
  // The first-party servers name their launcher as `~/.local/bin/<name>`, but the installed FILE is
  // not spelled that way on every platform: Windows has no shebang, so the launcher is `<name>.cmd`.
  // Expanding the registry text would point at a file that does not exist there, so the path
  // provisioning actually detected must win over the registry spelling.
  const winShim = "C:\\Users\\dev\\.local\\bin\\synapse-bridge.cmd";
  const fpWin = await selectedMcpServiceEntries(true, {
    mode: "install", scope: "project", platform: "win32", // no optionalServices: the default first-party selection
    launchWiring: { synapse: { command: winShim } },
  });
  const [, synapseWin] = fpWin.find(([id]) => id === "synapse");
  assert.equal(synapseWin.mcp.server.command, process.execPath, "a .cmd launcher is routed through the pinned node.exe wrapper, which no host can spawn a batch file without");
  assert.equal(synapseWin.mcp.server.args[synapseWin.mcp.server.args.indexOf("--") + 1], winShim, "the resolved .cmd shim follows the -- terminator, not the registry's extensionless spelling");
  assert.ok(!synapseWin.mcp.server.args.includes("--as-env-file"), "a keyless first-party server receives no credential env-file");

  if (process.platform !== "win32") {
    const posixShim = path.join(dir, "synapse-bridge");
    writeFileSync(posixShim, "#!/bin/sh\n", { mode: 0o755 });
    const fpPosix = await selectedMcpServiceEntries(true, {
      mode: "install", scope: "project",
      launchWiring: { synapse: { command: posixShim } },
    });
    const [, synapsePosix] = fpPosix.find(([id]) => id === "synapse");
    assert.equal(synapsePosix.mcp.server.command, posixShim, "on POSIX the same rule yields the resolved path on a direct launch (no wrapper)");
  }

  // dist/build must stay machine-agnostic: no host Node path and no platform baked in.
  const built = await selectedMcpServiceEntries(true, { mode: "build", scope: "project", platform: "win32", optionalServices: new Set(["openosint"]) });
  assert.equal(built.find(([id]) => id === "openosint")[1].mcp.server.command, MCP_ENV_LAUNCHER, "build output keeps the portable launcher path (never a host's node.exe)");

  // A launch binary that is NOT an env-shebang script keeps its direct launch path (no wrapper) —
  // this is why synapse/grimoire (`#!/bin/sh`, absolute interpreter) are untouched.
  const plainCmd = path.join(dir, "plain-bin");
  writeFileSync(plainCmd, "#!/bin/sh\n", { mode: 0o755 });
  const plainWired = await selectedMcpServiceEntries(true, {
    mode: "install", scope: "project", optionalServices: new Set(["chrome-devtools"]),
    launchWiring: { "chrome-devtools": { command: plainCmd } },
  });
  const [, plainSvc] = plainWired.find(([id]) => id === "chrome-devtools");
  assert.equal(plainSvc.mcp.server.command, plainCmd, "an absolute-interpreter binary stays on its direct launch path");

  // ---- headless + missing REQUIRED prerequisite + no -y → block, wire nothing ----
  // A restricted PATH hides uv/openosint-mcp, and the disposable HOME has no ~/.local/bin binary, so
  // both required prerequisites read missing. Headless without -y must refuse to run the recipes.
  const blockHome = path.join(dir, "block-home");
  const blockDest = path.join(dir, "block-proj");
  const blocked = install(blockHome, blockDest, { PATH: "/usr/bin:/bin" });
  assert.equal(blocked.status, 1, "a missing required prerequisite blocks a headless install");
  assert.match(blocked.stdout, /re-run with -y/, "the block explains how to authorize the install");
  // The executor logs "provisioning: ok"/"provisioning: FAILED" only AFTER a real spawn; their
  // absence proves no recipe ran (the remediation text may echo the recipe command — that is fine).
  assert.doesNotMatch(blocked.stdout, /provisioning: (ok|FAILED)/, "no recipe is executed when authorization is denied");
  assert.ok(!existsSync(path.join(blockDest, ".factory", "mcp.json")), "no host config is written when prerequisites are unmet (existing config preserved)");
  assert.ok(!existsSync(path.join(blockHome, ".local", "bin", "openosint-mcp")), "the installer did not install the missing binary");
  assert.ok(!existsSync(path.join(blockHome, ".local", "bin", "agent-surface-mcp-env")), "no launcher is materialized for a blocked install");
  assert.ok(!existsSync(mcpLaunchScriptCopy(blockHome)), "no launcher copy is written for a blocked install");

  // ---- a launch binary agent-surface cannot install: report it, wire nothing ----
  // These services use an existing installation. An absent executable must not produce a broken
  // host entry or trigger a package-manager install.
  for (const [service, binary] of [["ida-pro-mcp", "idalib-mcp"], ["rea", "rea"]]) {
    const home = path.join(dir, `${service}-home`);
    const dest = path.join(dir, `${service}-proj`);
    mkdirSync(home, { recursive: true });
    mkdirSync(dest, { recursive: true });
    const result = spawnSync(process.execPath, [cli, "install", "--target", "droid", "--dest", dest, "--category", "mcps", "--service", service], {
      encoding: "utf8",
      env: { PATH: "/usr/bin:/bin", HOME: home, USERPROFILE: home },
    });
    assert.equal(result.status, 1, `an absent launch binary with no recipe reports non-zero: ${result.stderr || result.stdout}`);
    assert.match(result.stdout, new RegExp(`mcp prerequisites unmet: missing required prerequisites with no \\S+ recipe: ${service}/${binary}$`, "m"));
    assert.doesNotMatch(result.stdout, /provisioning: (ok|FAILED)/, "no package manager is run");
    assert.ok(!existsSync(path.join(dest, ".factory", "mcp.json")), "nothing is wired for the dropped service");
  }

  // ---- satisfied prerequisites → wire openosint with the resolved absolute launch path ------
  // Real-environment integration evidence: symlink the developer's actual openosint uv-tool
  // env into the disposable HOME so the extras are probed in the real interpreter against the real
  // libraries — no `exit 0` stub stands in as proof. openosint-mcp/uv resolve via the real PATH. If
  // that real env is absent (e.g. CI without openosint), the integration prerequisite is reported
  // unavailable and this case is skipped rather than faked. Readiness is judged in the install's own
  // HOME and environment, because a binary the developer's HOME provides can be missing from the
  // disposable one.
  const realVenv = path.join(os.homedir(), ".local", "share", "uv", "tools", "openosint");
  const okHome = path.join(dir, "ok-home");
  const okDest = path.join(dir, "ok-proj");
  const okEnv = { ...process.env, HOME: okHome, USERPROFILE: okHome };
  if (existsSync(realVenv)) {
    mkdirSync(path.join(okHome, ".local", "share", "uv", "tools"), { recursive: true });
    symlinkSync(realVenv, path.join(okHome, ".local", "share", "uv", "tools", "openosint"));
  }
  const realEntries = await selectedMcpServiceEntries(true, { mode: "install", scope: "project", optionalServices: new Set(["openosint"]) });
  const realSatisfied = existsSync(realVenv)
    && provisioningStatus(realEntries, { homedir: okHome, env: okEnv }).every((s) => s.prerequisites.every((p) => p.optional || p.satisfied));
  if (!realSatisfied) {
    console.log("provision-install: openosint integration prerequisite unavailable — skipping the real-env wire assertion");
  } else {
    const ok = install(okHome, okDest, okEnv);
    assert.equal(ok.status, 0, `a satisfied install proceeds: ${ok.stderr || ok.stdout}`);
    assert.match(ok.stdout, /openosint-mcp ok/, "the already-present binary is reported satisfied");
    assert.match(ok.stdout, /openosint-extras ok/, "the provider extras are satisfied (probed in the REAL openosint interpreter)");
    assert.doesNotMatch(ok.stdout, /uv tool install|brew install/, "no recipe runs when prerequisites are already satisfied");
    const entry = JSON.parse(readFileSync(path.join(okDest, ".factory", "mcp.json"), "utf8")).mcpServers.openosint;
    assert.ok(entry, "openosint is wired once its prerequisites are satisfied");
    // The wrapped launch command is the resolved absolute path, not the bare registry name, so a
    // tool installed outside the launch PATH is still found.
    const launched = entry.args[entry.args.indexOf("--") + 1];
    assert.ok(path.isAbsolute(launched), `wrapped launch command must be absolute, got: ${launched}`);
    assert.equal(path.basename(launched), "openosint-mcp", "the resolved launch binary is openosint-mcp");
    assert.ok(existsSync(launched), "the resolved launch path exists on disk");
  }

  // ---- open-code-review `ocr`, playwright-cli, and archify optional prerequisites: warn without blocking ----
  {
    const ocrHome = path.join(dir, "ocr-home");
    const ocrDest = path.join(dir, "ocr-proj");
    mkdirSync(ocrHome, { recursive: true });
    mkdirSync(ocrDest, { recursive: true });
    const runDsh = (extraArgs, extraEnv = {}) => spawnSync(
      process.execPath,
      [cli, "install", "--target", "dsh", "--dest", ocrDest, ...extraArgs],
      { encoding: "utf8", env: { PATH: "/usr/bin:/bin", HOME: ocrHome, USERPROFILE: ocrHome, ...extraEnv } },
    );

    const externalOnly = runDsh(["--category", "external", "--dry-run"]);
    assert.equal(externalOnly.status, 0, externalOnly.stderr);
    assert.doesNotMatch(externalOnly.stdout, /open-code-review.*ocr/, "non-development external install does not select open-code-review");
    assert.doesNotMatch(externalOnly.stdout, /playwright-cli.*playwright-cli/, "non-development external install does not select playwright-cli");

    const noMcpsDev = runDsh(["--category", "development", "--no-mcps", "--dry-run"]);
    assert.equal(noMcpsDev.status, 0, noMcpsDev.stderr);
    assert.doesNotMatch(noMcpsDev.stdout, /open-code-review.*ocr/, "--no-mcps skips source-pack PATH detection for ocr");
    assert.doesNotMatch(noMcpsDev.stdout, /playwright-cli.*playwright-cli/, "--no-mcps skips source-pack PATH detection for playwright-cli");

    const missingDevCli = runDsh(["--category", "development", "--dry-run"]);
    assert.equal(missingDevCli.status, 0, `missing optional dev CLIs stay non-blocking: ${missingDevCli.stderr}`);
    assert.match(missingDevCli.stdout, /^warning: open-code-review: optional CLI `ocr` not found on PATH \(build from external\/open-code-review\)$/m);
    assert.match(missingDevCli.stdout, /^warning: playwright-cli: optional CLI `playwright-cli` not found on PATH \(build from external\/playwright-cli\)$/m);
    assert.doesNotMatch(missingDevCli.stdout, /provisioning: (ok|FAILED)/, "missing optional CLIs never trigger provisioning execution");

    const everythingMissingCli = runDsh(["--category", "everything", "--dry-run"]);
    assert.equal(everythingMissingCli.status, 0, `everything profile missing optional CLIs stays non-blocking: ${everythingMissingCli.stderr}`);
    assert.match(everythingMissingCli.stdout, /^warning: open-code-review: optional CLI `ocr` not found on PATH \(build from external\/open-code-review\)$/m);
    assert.match(everythingMissingCli.stdout, /^warning: playwright-cli: optional CLI `playwright-cli` not found on PATH \(build from external\/playwright-cli\)$/m);

    const stubBin = path.join(dir, "ocr-bin");
    mkdirSync(stubBin, { recursive: true });
    for (const toolName of ["ocr", "playwright-cli"]) {
      const stubName = process.platform === "win32" ? `${toolName}.cmd` : toolName;
      writeFileSync(path.join(stubBin, stubName), process.platform === "win32" ? "@echo off\r\n" : "#!/bin/sh\n", { mode: 0o755 });
    }
    const withDevClis = runDsh(["--category", "development", "--dry-run"], { PATH: `${stubBin}${path.delimiter}/usr/bin:/bin` });
    assert.equal(withDevClis.status, 0, withDevClis.stderr);
    assert.doesNotMatch(withDevClis.stdout, /open-code-review.*ocr/, "present ocr suppresses the missing-CLI warning");
    assert.doesNotMatch(withDevClis.stdout, /playwright-cli.*playwright-cli/, "present playwright-cli suppresses the missing-CLI warning");

    const archifyEntry = registry.archify;
    const archifyBrowserPrereq = archifyEntry.provisioning.prerequisites.find((p) => p.id === "google-chrome");
    assert.equal(archifyBrowserPrereq.kind, "browser");
    assert.equal(archifyBrowserPrereq.optional, true);
    const hasHostBrowser = provisioningStatus([["archify", archifyEntry]], { homedir: ocrHome, env: { PATH: "/usr/bin:/bin" } })[0]
      .prerequisites.every((p) => p.satisfied);

    for (const args of [
      ["--category", "external", "--dry-run"],
      ["--category", "external", "--no-mcps", "--dry-run"],
      ["--category", "everything", "--no-mcps", "--dry-run"],
    ]) {
      const res = runDsh(args);
      assert.equal(res.status, 0, `${args.join(" ")} exits 0: ${res.stderr}`);
      if (hasHostBrowser) {
        assert.doesNotMatch(res.stdout, /warning: archify: optional browser/, `${args.join(" ")} stays quiet when host browser exists`);
      } else {
        assert.match(res.stdout, /^warning: archify: optional browser `google-chrome` not found \(install Chrome or Chromium for browser\/visual checks\)$/m);
        const resWithStub = runDsh(args, { PATH: `${stubBin}${path.delimiter}/usr/bin:/bin` });
        // Only check stub suppression if we add a google-chrome stub below when no host browser exists
        assert.equal(resWithStub.status, 0, resWithStub.stderr);
      }
    }

    if (!hasHostBrowser) {
      const browserStubName = process.platform === "win32" ? "google-chrome.cmd" : "google-chrome";
      writeFileSync(path.join(stubBin, browserStubName), process.platform === "win32" ? "@echo off\r\n" : "#!/bin/sh\n", { mode: 0o755 });
      const resWithBrowser = runDsh(["--category", "everything", "--no-mcps", "--dry-run"], { PATH: `${stubBin}${path.delimiter}/usr/bin:/bin` });
      assert.equal(resWithBrowser.status, 0, resWithBrowser.stderr);
      assert.doesNotMatch(resWithBrowser.stdout, /warning: archify: optional browser/, "present google-chrome suppresses the missing-browser warning");
    }

    // Also verify missing-browser & runtime warning formatting directly even on desktops with system Chrome installed.
    const emptyBin = path.join(dir, "empty-pack-bin");
    mkdirSync(emptyBin, { recursive: true });
    const simulatedMissing = {
      ...archifyEntry,
      provisioning: {
        prerequisites: [
          { ...archifyEntry.provisioning.prerequisites[0], detect: { command: "node-missing", node: ">=20.12.0" } },
          { ...archifyBrowserPrereq, detect: { command: "google-chrome", paths: [path.join(dir, "no-such-chrome")] } },
        ],
      },
    };
    const formattedWarnings = optionalPackWarningLines([["archify", simulatedMissing]], { env: { PATH: emptyBin } });
    assert.deepEqual(formattedWarnings, [
      "warning: archify: optional runtime `node-missing` (>=20.12.0) not found or below version floor",
      "warning: archify: optional browser `google-chrome` not found (install Chrome or Chromium for browser/visual checks)",
    ]);
  }

  // ---- F030: failed required Grimoire recipe must exit 1, skip wiring, and recover on retry ----
  // SUBSTITUTE_JUSTIFICATION
  // - substitute: a temporary `npm` wrapper on PATH that emulates `install:synapse` succeeding and
  //   `install:grimoire` writing its launcher shim before exiting 1 without writing index.sqlite
  // - replaces: running `npm ci` inside mcps/grimoire during the offline test suite
  // - necessity: the offline suite must stay hermetic without network/npm registry fetches
  // - real-option: the real root CLI, real registry prerequisites, real planner/executor, and real
  //   filesystem detection run unchanged
  // - proof-limit: proves root installer gating, sibling preservation, and retry recovery on a
  //   partial Grimoire install failure; does not build mcps/grimoire from source
  // - real-proof: AGENT_SURFACE_LIVE_FIRST_PARTY=1 node tests/suites/live-first-party.test.mjs runs
  //   the real unwritable-~/.grimoire failure and recovery with real npm ci + grimoire_search
  if (process.platform !== "win32") {
    const f030Home = path.join(dir, "f030-home");
    const f030Dest = path.join(dir, "f030-dest");
    const fakeNpmDir = path.join(dir, "f030-npm");
    mkdirSync(f030Home, { recursive: true });
    mkdirSync(f030Dest, { recursive: true });
    mkdirSync(fakeNpmDir, { recursive: true });
    writeFileSync(
      path.join(fakeNpmDir, "npm"),
      [
        "#!/bin/sh",
        'if [ "$1" = "run" ] && [ "$2" = "install:synapse" ]; then',
        '  mkdir -p "$HOME/.local/bin"',
        '  printf "#!/bin/sh\\n" > "$HOME/.local/bin/synapse-bridge"',
        '  printf "#!/bin/sh\\n" > "$HOME/.local/bin/synapse-hook"',
        '  chmod 755 "$HOME/.local/bin/synapse-bridge" "$HOME/.local/bin/synapse-hook"',
        "  exit 0",
        "fi",
        'if [ "$1" = "run" ] && [ "$2" = "install:grimoire" ]; then',
        '  mkdir -p "$HOME/.local/bin"',
        '  printf "#!/bin/sh\\n" > "$HOME/.local/bin/grimoire-server"',
        '  chmod 755 "$HOME/.local/bin/grimoire-server"',
        '  if [ "${FAKE_GRIMOIRE_INDEX_FAIL:-0}" = "1" ]; then',
        "    exit 1",
        "  fi",
        '  target_dir="${GRIMOIRE_DIR:-$HOME/.grimoire}"',
        '  case "$target_dir" in',
        '    /*) ;;',
        '    *) echo "unnormalized relative GRIMOIRE_DIR=$target_dir" >&2; exit 2 ;;',
        '  esac',
        '  mkdir -p "$target_dir"',
        '  : > "$target_dir/index.sqlite"',
        "  exit 0",
        "fi",
        "exit 1",
        "",
      ].join("\n"),
      { mode: 0o755 },
    );
    const f030Path = [fakeNpmDir, path.dirname(process.execPath), "/usr/bin", "/bin"].join(path.delimiter);
    const runF030 = (failIndex) => {
      const f030Env = { ...process.env, PATH: f030Path, HOME: f030Home, USERPROFILE: f030Home, FAKE_GRIMOIRE_INDEX_FAIL: failIndex ? "1" : "0" };
      delete f030Env.GRIMOIRE_DIR;
      return spawnSync(
        process.execPath,
        [cli, "install", "--target", "droid", "--dest", f030Dest, "--category", "mcps", "--service", "synapse", "--service", "grimoire", "-y"],
        { encoding: "utf8", env: f030Env },
      );
    };
    const cfgPath = path.join(f030Dest, ".factory", "mcp.json");

    const failedRun = runF030(true);
    assert.equal(failedRun.status, 1, `F030: partial Grimoire failure must exit 1:\n${failedRun.stdout}\n${failedRun.stderr}`);
    assert.match(failedRun.stdout, /provisioning: FAILED agent-surface repo build \(mcps\/grimoire\/install\.mjs\)/);
    assert.match(failedRun.stdout, /provisioning: skipping config for grimoire/);
    assert.ok(existsSync(path.join(f030Home, ".local", "bin", "grimoire-server")), "launcher exists after partial failure");
    assert.ok(!existsSync(path.join(f030Home, ".grimoire", "index.sqlite")), "index is absent after partial failure");
    const afterFailServers = JSON.parse(readFileSync(cfgPath, "utf8")).mcpServers;
    assert.ok(Object.hasOwn(afterFailServers, "synapse"), "working sibling synapse is still wired");
    assert.ok(!Object.hasOwn(afterFailServers, "grimoire"), "failed grimoire is not wired");

    const retryRun = runF030(false);
    assert.equal(retryRun.status, 0, `F030: retry after fixing index failure must succeed:\n${retryRun.stdout}\n${retryRun.stderr}`);
    assert.match(retryRun.stdout, /grimoire: grimoire-server ok/);
    assert.match(retryRun.stdout, /grimoire: grimoire-index MISSING/);
    assert.match(retryRun.stdout, /provisioning: ok agent-surface repo build \(mcps\/grimoire\/install\.mjs\)/);
    assert.doesNotMatch(retryRun.stdout, /provisioning: ok agent-surface repo build \(mcps\/synapse\/install\.mjs\)/, "already-provisioned synapse is not rebuilt on retry");
    assert.ok(existsSync(path.join(f030Home, ".grimoire", "index.sqlite")), "retry built index.sqlite");
    const afterRetryServers = JSON.parse(readFileSync(cfgPath, "utf8")).mcpServers;
    assert.ok(Object.hasOwn(afterRetryServers, "synapse"));
    assert.ok(Object.hasOwn(afterRetryServers, "grimoire"), "recovered grimoire is wired on retry");

    // ---- F034: GRIMOIRE_DIR override is respected exclusively by grimoire-index detection ----
    const f034Home = path.join(dir, "f034-home");
    const f034Dest = path.join(dir, "f034-dest");
    const customDir = path.join(dir, "f034 custom index");
    const nextCustomDir = path.join(dir, "f034 next index");
    mkdirSync(f034Home, { recursive: true });
    mkdirSync(f034Dest, { recursive: true });
    const runF034 = (grimoireDir) => {
      const f034Env = { ...process.env, PATH: f030Path, HOME: f034Home, USERPROFILE: f034Home, GRIMOIRE_DIR: grimoireDir, FAKE_GRIMOIRE_INDEX_FAIL: "0" };
      return spawnSync(
        process.execPath,
        [cli, "install", "--target", "droid", "--dest", f034Dest, "--category", "mcps", "--service", "grimoire", "-y"],
        { encoding: "utf8", env: f034Env },
      );
    };
    const f034CfgPath = path.join(f034Dest, ".factory", "mcp.json");

    const customFirst = runF034(customDir);
    assert.equal(customFirst.status, 0, `F034: fresh custom GRIMOIRE_DIR install must exit 0:\n${customFirst.stdout}\n${customFirst.stderr}`);
    assert.match(customFirst.stdout, /provisioning: ok agent-surface repo build \(mcps\/grimoire\/install\.mjs\)/);
    assert.ok(existsSync(path.join(customDir, "index.sqlite")), "fresh install writes <GRIMOIRE_DIR>/index.sqlite");
    assert.ok(!existsSync(path.join(f034Home, ".grimoire", "index.sqlite")), "fresh custom install does not create default ~/.grimoire/index.sqlite");
    assert.ok(Object.hasOwn(JSON.parse(readFileSync(f034CfgPath, "utf8")).mcpServers, "grimoire"), "custom GRIMOIRE_DIR install wires grimoire");

    const customRepeat = runF034(customDir);
    assert.equal(customRepeat.status, 0, `F034: repeat custom GRIMOIRE_DIR install must exit 0:\n${customRepeat.stdout}\n${customRepeat.stderr}`);
    assert.ok(customRepeat.stdout.includes(`grimoire: grimoire-index ok (${path.join(customDir, "index.sqlite")})`), `repeat install reports custom index path:\n${customRepeat.stdout}`);
    assert.doesNotMatch(customRepeat.stdout, /provisioning: ok agent-surface repo build \(mcps\/grimoire\/install\.mjs\)/, "repeat install reuses existing custom index without rebuilding");
    assert.ok(Object.hasOwn(JSON.parse(readFileSync(f034CfgPath, "utf8")).mcpServers, "grimoire"), "repeat install keeps grimoire wired");

    mkdirSync(path.join(f034Home, ".grimoire"), { recursive: true });
    writeFileSync(path.join(f034Home, ".grimoire", "index.sqlite"), "unrelated-default");
    const customSwitched = runF034(nextCustomDir);
    assert.equal(customSwitched.status, 0, `F034: switched missing GRIMOIRE_DIR must rebuild and exit 0:\n${customSwitched.stdout}\n${customSwitched.stderr}`);
    assert.match(customSwitched.stdout, /grimoire: grimoire-index MISSING/, "existing default index must not mask missing switched GRIMOIRE_DIR");
    assert.match(customSwitched.stdout, /provisioning: ok agent-surface repo build \(mcps\/grimoire\/install\.mjs\)/, "switched missing GRIMOIRE_DIR triggers rebuild");
    assert.ok(existsSync(path.join(nextCustomDir, "index.sqlite")), "switched GRIMOIRE_DIR index was built");

    // Relative GRIMOIRE_DIR invoked from a caller cwd outside the repo root.
    const f034RelHome = path.join(dir, "f034-rel-home");
    const f034CallerDir = path.join(dir, "f034-rel-caller");
    mkdirSync(f034RelHome, { recursive: true });
    mkdirSync(f034CallerDir, { recursive: true });
    const runF034Relative = () => {
      const relEnv = { ...process.env, PATH: f030Path, HOME: f034RelHome, USERPROFILE: f034RelHome, GRIMOIRE_DIR: "./.cache/skills", FAKE_GRIMOIRE_INDEX_FAIL: "0" };
      return spawnSync(
        process.execPath,
        [cli, "install", "--target", "droid", "--dest", f034CallerDir, "--category", "mcps", "--service", "grimoire", "-y"],
        { encoding: "utf8", cwd: f034CallerDir, env: relEnv },
      );
    };
    const relExpectedIndex = path.join(realpathSync(f034CallerDir), ".cache", "skills", "index.sqlite");
    const relCfgPath = path.join(f034CallerDir, ".factory", "mcp.json");

    const relFirst = runF034Relative();
    assert.equal(relFirst.status, 0, `F034: relative GRIMOIRE_DIR fresh install must exit 0:\n${relFirst.stdout}\n${relFirst.stderr}`);
    assert.match(relFirst.stdout, /provisioning: ok agent-surface repo build \(mcps\/grimoire\/install\.mjs\)/);
    assert.ok(existsSync(relExpectedIndex), "relative GRIMOIRE_DIR writes index under caller cwd");
    assert.ok(!existsSync(path.join(f034RelHome, ".grimoire", "index.sqlite")), "relative GRIMOIRE_DIR does not create default index");
    assert.ok(Object.hasOwn(JSON.parse(readFileSync(relCfgPath, "utf8")).mcpServers, "grimoire"), "relative GRIMOIRE_DIR wires grimoire");

    const relRepeat = runF034Relative();
    assert.equal(relRepeat.status, 0, `F034: relative GRIMOIRE_DIR repeat install must exit 0:\n${relRepeat.stdout}\n${relRepeat.stderr}`);
    assert.ok(relRepeat.stdout.includes(`grimoire: grimoire-index ok (${relExpectedIndex})`), `repeat install prints absolute caller index:\n${relRepeat.stdout}`);
    assert.doesNotMatch(relRepeat.stdout, /provisioning: ok agent-surface repo build \(mcps\/grimoire\/install\.mjs\)/, "repeat relative install reuses caller index without rebuilding");
  }
} finally {
  rmSync(dir, { recursive: true, force: true });
}

console.log("provision-install: ok");
