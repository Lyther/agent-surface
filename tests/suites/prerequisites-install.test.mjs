#!/usr/bin/env node
// Prerequisites through the installer: which servers an install looks for, the launch command a host
// config gets, and what a missing prerequisite does to the rest of the run.
import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { mcpLaunchScriptCopy } from "../../src/compiler/merge.mjs";
import { selectedMcpServiceEntries } from "../../src/compiler/targets.mjs";
import { disposableCheckout, status, writeExecutable } from "../lib/helpers.mjs";

const dir = mkdtempSync(path.join(os.tmpdir(), "as-prereq-install-"));
const configPath = (dest) => path.join(dest, ".factory", "mcp.json");
const wiredServers = (dest) => JSON.parse(readFileSync(configPath(dest), "utf8")).mcpServers;

// One home, install root and PATH per case. PATH holds only the case's own stubs, and os.homedir()
// reads USERPROFILE on Windows and HOME elsewhere.
function machine(name, runCli = status) {
  const home = path.join(dir, name, "home");
  const dest = path.join(dir, name, "project");
  const bin = path.join(dir, name, "bin");
  for (const folder of [home, dest, bin]) mkdirSync(folder, { recursive: true });
  const env = { ...process.env, PATH: bin, HOME: home, USERPROFILE: home };
  return { home, dest, bin, install: (...args) => runCli(["install", "--dest", dest, ...args], { env }) };
}

try {
  // ---- which servers a selection holds ----
  // REA is selected by name, never by a general or asset-category install.
  for (const categories of [undefined, ["mcps"], ["development"], ["cybersecurity"]]) {
    const entries = await selectedMcpServiceEntries({
      mode: "build", scope: "user", categoryFilter: categories && new Set(categories),
    });
    assert.ok(!entries.some(([id]) => id === "rea"), "REA stays opt-in");
  }
  const fullProfile = await selectedMcpServiceEntries({ mode: "install", scope: "user", categoryFilter: null, fullProfile: true });
  assert.deepEqual(fullProfile.map(([id]) => id), ["chrome-devtools", "grimoire", "synapse"], "the full profile adds every categorized service, and still not REA");
  // Build output names the registry's command: it must hold nothing about the machine that built it.
  const built = await selectedMcpServiceEntries({
    mode: "build", scope: "user", platform: "win32", categoryFilter: new Set(["mcps"]), optionalServices: new Set(["rea"]),
  });
  assert.deepEqual(built.map(([id]) => id), ["rea"]);
  assert.deepEqual(built[0][1].mcp.server, { type: "stdio", command: "rea", args: ["mcp"] });
  // A server left out for a missing prerequisite was still validly requested.
  const excluded = await selectedMcpServiceEntries({
    mode: "install", scope: "project", optionalServices: new Set(["playwright"]), excludeServices: new Set(["playwright"]),
  });
  assert.deepEqual(excluded, []);

  // ---- the launch command a host config gets ----
  const wiredWith = async (id, wiring, platform) => {
    const entries = await selectedMcpServiceEntries({
      mode: "install", scope: "project", platform, launchWiring: { [id]: wiring }, optionalServices: new Set([id]),
    });
    return entries.find(([entryId]) => entryId === id)[1].mcp.server;
  };
  const afterTerminator = (args) => args.slice(args.indexOf("--") + 1);
  const browserArgs = ["--executablePath", "/usr/bin/chromium"];
  if (process.platform !== "win32") {
    const plain = writeExecutable(dir, "plain-launcher");
    const direct = await wiredWith("chrome-devtools", { command: plain, args: browserArgs });
    assert.equal(direct.command, plain, "a launcher with an absolute interpreter starts directly");
    assert.deepEqual(direct.args.slice(-2), browserArgs, "the browser that was found is passed on");
    // npx is `#!/usr/bin/env node`, and so is the server it spawns: under a host's minimal PATH the
    // chain dies at `env: node`, so it starts through the wrapper that puts Node on PATH.
    const envShebang = path.join(dir, "npx-like");
    writeFileSync(envShebang, "#!/usr/bin/env node\n", { mode: 0o755 });
    const wrapped = await wiredWith("chrome-devtools", { command: envShebang, args: browserArgs });
    assert.equal(path.basename(wrapped.command), "agent-surface-mcp-env");
    assert.deepEqual(afterTerminator(wrapped.args), [envShebang, ...direct.args], "the wrapper gets the same command and arguments");
  }
  // On Windows a Node-based host cannot spawn a .cmd at all, and npm's shims fall back to a bare
  // `node`: they start through the pinned node.exe and the per-user launcher copy, which runs them
  // through cmd.exe. A first-party launcher is a .cmd there although the registry spells it without.
  for (const [id, shim] of [
    ["chrome-devtools", "C:\\Program Files\\nodejs\\npx.cmd"],
    ["synapse", "C:\\Users\\dev\\.local\\bin\\synapse-bridge.cmd"],
  ]) {
    const server = await wiredWith(id, { command: shim, args: [] }, "win32");
    assert.equal(server.command, process.execPath, `${id}: every host can spawn node.exe`);
    assert.equal(server.args[0], mcpLaunchScriptCopy());
    assert.equal(afterTerminator(server.args)[0], shim);
  }
  assert.equal((await wiredWith("rea", { command: "C:\\tools\\rea.exe", args: [] }, "win32")).command, "C:\\tools\\rea.exe", "an .exe needs no wrapper");

  // ---- a missing prerequisite leaves out that server alone ----
  {
    const { dest, bin, install } = machine("partial");
    const args = ["--target", "droid", "--category", "development"];
    const npx = writeExecutable(bin, "npx");
    writeExecutable(bin, "google-chrome"); // unless this machine has a browser at a declared path
    const first = install(...args);
    assert.equal(first.status, 0, first.stdout + first.stderr);
    const config = readFileSync(configPath(dest), "utf8");
    assert.match(config, /"--executablePath"/);

    rmSync(npx);
    const skill = path.join(dest, ".agents", "skills", "dev-feature", "SKILL.md");
    rmSync(skill);
    const unmet = /^mcp prerequisites unmet: chrome-devtools is not wired \(an entry it already has stays\): npx not found\. \S/m;
    const preview = install(...args, "--dry-run");
    assert.equal(preview.status, 1, "a dry run reports the outcome of the install it previews");
    assert.match(preview.stdout, unmet);
    const apply = install(...args);
    assert.equal(apply.status, 1, apply.stdout + apply.stderr);
    assert.match(apply.stdout, unmet);
    assert.ok(existsSync(skill), "the rest of the selection is installed");
    assert.equal(readFileSync(configPath(dest), "utf8"), config, "the entry it already had is untouched");
  }
  {
    const { home, dest, install } = machine("absent");
    const absent = install("--target", "droid", "--category", "mcps", "--service", "rea");
    assert.equal(absent.status, 1, absent.stdout + absent.stderr);
    assert.match(absent.stdout, /^mcp prerequisites unmet: rea is not wired .*: rea not found\. \S/m);
    assert.ok(!existsSync(configPath(dest)), "a name that may not resolve is never written");
    assert.deepEqual(readdirSync(home), [], "and no launch wrapper is left behind");
  }

  // ---- a missing first-party server is built, and only then ----
  // SUBSTITUTE_JUSTIFICATION
  // - substitute: in a disposable checkout, mcps/{synapse,grimoire}/install.mjs write empty launchers;
  //   Grimoire's exits 3 while HOME holds a file named fail
  // - replaces: npm ci and tsc in both packages, and Grimoire's index build
  // - necessity: npm test runs offline
  // - real-option: the real CLI, registry, lookups and config merges run around them
  // - proof-limit: proves when a build runs and what its failure does, not that the servers build
  // - real-proof: AGENT_SURFACE_LIVE_FIRST_PARTY=1 node tests/suites/live-first-party.test.mjs builds,
  //   fails and recovers with the real scripts
  const checkout = disposableCheckout();
  try {
    for (const [id, launchers] of [["synapse", ["synapse-bridge", "synapse-hook"]], ["grimoire", ["grimoire-server"]]]) {
      writeFileSync(path.join(checkout.root, "mcps", id, "install.mjs"), `
import { existsSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { writeExecutable } from "../../tests/lib/helpers.mjs";
if (${id === "grimoire"} && existsSync(path.join(os.homedir(), "fail"))) process.exit(3);
for (const name of ${JSON.stringify(launchers)}) writeExecutable(path.join(os.homedir(), ".local", "bin"), name);
`);
    }
    const { home, dest, install } = machine("first-party", checkout.status);
    const args = ["--target", "droid", "--category", "mcps"];
    const builds = (result) => [...result.stdout.matchAll(/^mcp server (\S+): building it with mcps\/\1\/install\.mjs$/gm)].map((match) => match[1]);

    const preview = install(...args, "--dry-run");
    assert.equal(preview.status, 0, preview.stdout + preview.stderr);
    for (const id of ["grimoire", "synapse"]) assert.match(preview.stdout, new RegExp(`^mcp server ${id}: not built yet; the install runs mcps/${id}/install\\.mjs first$`, "m"));
    assert.match(preview.stdout, /MCP \+= grimoire, synapse/);
    assert.deepEqual(readdirSync(home), [], "a dry run builds nothing");

    writeFileSync(path.join(home, "fail"), "");
    const failed = install(...args);
    assert.equal(failed.status, 1, failed.stdout + failed.stderr);
    assert.deepEqual(builds(failed), ["grimoire", "synapse"]);
    assert.match(failed.stdout, /^mcp prerequisites unmet: grimoire is not wired .*: mcps\/grimoire\/install\.mjs failed \(exit 3\)$/m);
    assert.deepEqual(Object.keys(wiredServers(dest)), ["synapse"], "the other server is wired");

    rmSync(path.join(home, "fail"));
    const retry = install(...args);
    assert.equal(retry.status, 0, retry.stdout + retry.stderr);
    assert.deepEqual(builds(retry), ["grimoire"], "what is already built is not built again");
    assert.deepEqual(Object.keys(wiredServers(dest)).sort(), ["grimoire", "synapse"]);

    // Nothing is looked up or built for a host without MCP servers, or a selection without them.
    const none = machine("no-servers", checkout.status);
    for (const selection of [["--target", "dsh"], ["--target", "droid", "--category", "skills"], ["--target", "droid", "--no-mcps"]]) {
      const result = none.install(...selection);
      assert.equal(result.status, 0, `${selection.join(" ")}: ${result.stdout}${result.stderr}`);
      assert.doesNotMatch(result.stdout, /^mcp /m, selection.join(" "));
    }
    assert.deepEqual(readdirSync(none.home), []);
  } finally {
    checkout.remove();
  }

  // ---- a pack whose companion CLI is missing still installs, with a warning ----
  {
    const { bin, install } = machine("packs");
    const warnings = (...selection) => {
      const result = install("--target", "dsh", "--dry-run", ...selection);
      assert.equal(result.status, 0, result.stdout + result.stderr);
      return result.stdout.split("\n").filter((line) => /^warning: (?:open-code-review|playwright-cli):/.test(line));
    };
    const missing = [
      "warning: open-code-review: ocr not found (see external/open-code-review)",
      "warning: playwright-cli: playwright-cli not found (see external/playwright-cli)",
    ];
    assert.deepEqual(warnings("--category", "development").sort(), missing);
    assert.deepEqual(warnings("--category", "everything").sort(), missing);
    assert.deepEqual(warnings("--category", "external"), [], "neither pack belongs to this selection");
    assert.deepEqual(warnings("--category", "development", "--no-mcps"), [], "Grimoire serves both, and --no-mcps leaves it out");
    writeExecutable(bin, "ocr");
    writeExecutable(bin, "playwright-cli");
    assert.deepEqual(warnings("--category", "development"), []);
  }
} finally {
  rmSync(dir, { recursive: true, force: true });
}

console.log("prerequisites-install: ok");
