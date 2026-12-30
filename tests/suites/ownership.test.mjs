#!/usr/bin/env node
// Installer-wide destination ownership (see docs/architecture.md), exercised through the
// real CLI against disposable install roots. POSIX only, like the rest of `npm test`: the Windows CI
// job runs the platform suites instead.
//
// SUBSTITUTE_JUSTIFICATION
// - substitute: a scratch HOME and XDG_CONFIG_HOME for every install, holding first-party MCP launchers
//   that an install finds and wires but never runs
// - replaces: the operator's real home directory
// - necessity: installs materialize launchers and read config under HOME; the operator's home must
//   stay untouched and the result must not depend on its contents
// - real-option: the real CLI, planner and filesystem run unchanged; only the home differs
// - proof-limit: proves ownership inside install roots, not anything about the operator's own profile
// - real-proof: a read-only `install --target all --scope user --dry-run` against the real HOME
//   plans no unowned destination and no unreadable manifest
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { chmodSync, existsSync, lstatSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, symlinkSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";

import { vsCodeUserRoot } from "../../src/compiler/roots.mjs";
import { root, status, writeFirstPartyLaunchers } from "../lib/helpers.mjs";

if (process.platform === "win32") {
  console.log("ownership: skipped on Windows (POSIX suite)");
  process.exit(0);
}

const scratch = mkdtempSync(path.join(os.tmpdir(), "agent-surface-ownership-"));
const home = path.join(scratch, "home");
mkdirSync(home);
writeFirstPartyLaunchers(home);
const env = { ...process.env, HOME: home, XDG_CONFIG_HOME: path.join(home, ".config") };
delete env.GRIMOIRE_DIR;
delete env.SYNAPSE_DB_DIR;

const devFeature = path.join(".agents", "skills", "dev-feature", "SKILL.md");

function install(args, extraEnv = {}) {
  const result = status(["install", ...args], { env: { ...env, ...extraEnv } });
  return { code: result.status, out: `${result.stdout}${result.stderr}` };
}

function project(dest, target, extra = []) {
  return install(["--target", target, "--scope", "project", "--dest", dest, ...extra]);
}

function manifest(dest, target) {
  const file = path.join(dest, ".agent-surface", `${target}-manifest.json`);
  return existsSync(file) ? JSON.parse(readFileSync(file, "utf8")) : null;
}

function claims(dest, target, output) {
  return manifest(dest, target)?.managed.some((entry) => entry.output === output) ?? false;
}

function read(dest, relative) {
  return readFileSync(path.join(dest, relative), "utf8");
}

// Whether this user can read a file or list a directory despite its mode: root can, and so can a
// mount that ignores modes, where an unreadable case cannot arise.
function canOpen(target) {
  try {
    if (statSync(target).isDirectory()) readdirSync(target);
    else readFileSync(target);
    return true;
  } catch {
    return false;
  }
}

// Whether this user can resolve a path inside a directory despite its mode, as root can.
function canSearch(directory) {
  try {
    statSync(`${directory}${path.sep}.`);
    return true;
  } catch {
    return false;
  }
}

// Every directory and file under a root, with file contents, to prove a refused plan changed nothing.
function snapshot(dir, entries = {}, base = dir) {
  if (!existsSync(dir)) return entries;
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    const relative = path.relative(base, full);
    if (entry.isDirectory()) {
      entries[`${relative}${path.sep}`] = "directory";
      snapshot(full, entries, base);
    } else {
      entries[relative] = readFileSync(full, "utf8");
    }
  }
  return entries;
}

function count(text, pattern) {
  return text.match(pattern)?.length ?? 0;
}

function escapeRegExp(text) {
  return text.replaceAll(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

try {
  // Unowned destination: an existing file nobody claims blocks the whole plan with nothing written,
  // unless it already holds the planned bytes; then it is taken over.
  {
    const dest = path.join(scratch, "unowned-differing");
    mkdirSync(dest, { recursive: true });
    writeFileSync(path.join(dest, "AGENTS.md"), "# Operator rules\n");
    const before = snapshot(dest);
    const live = project(dest, "zed", ["--category", "rules"]);
    assert.equal(live.code, 1, live.out);
    assert.match(live.out, /^ {2}UNOWNED_DESTINATION: AGENTS\.md exists and no agent-surface manifest in this install root claims it; move or remove it, then rerun$/m);
    assert.deepEqual(snapshot(dest), before, "a refused plan writes nothing, manifest included");
  }
  const rulesReference = path.join(scratch, "reference");
  assert.equal(project(rulesReference, "zed", ["--category", "rules"]).code, 0);
  {
    const dest = path.join(scratch, "unowned-identical");
    mkdirSync(dest, { recursive: true });
    writeFileSync(path.join(dest, "AGENTS.md"), read(rulesReference, "AGENTS.md"));
    const live = project(dest, "zed", ["--category", "rules"]);
    assert.equal(live.code, 0, live.out);
    assert.ok(claims(dest, "zed", "AGENTS.md"));
  }

  // Differing bytes with another owner's claim: regenerated, because another target's
  // manifest is not a veto, and both owners keep their claim.
  {
    const dest = path.join(scratch, "droid-then-zed");
    const droid = project(dest, "droid", ["--category", "rules"]);
    assert.equal(droid.code, 0, droid.out);
    writeFileSync(path.join(dest, "AGENTS.md"), "rules edited after the droid install\n");
    const live = project(dest, "zed", ["--category", "rules"]);
    assert.equal(live.code, 0, live.out);
    assert.match(live.out, /^  SHARED_OUTPUT_UPDATE: .*\bdroid\b/m);
    assert.equal(read(dest, "AGENTS.md"), read(rulesReference, "AGENTS.md"), "the shared file now holds the rules render");
    assert.ok(claims(dest, "droid", "AGENTS.md") && claims(dest, "zed", "AGENTS.md"), "both owners keep their claim");
  }

  // A single-target upgrade can change skills used by a host omitted from the command.
  {
    const dest = path.join(scratch, "shared-upgrade");
    const user = (target, ...args) => install(["--target", target, "--scope", "user", "--dest", dest, "--no-mcps", ...args]);
    assert.equal(user("codex").code, 0);
    const skill = path.join(".agents", "skills", "ops-docs", "SKILL.md");
    const original = read(dest, skill);
    const old = `${original}\nEarlier version of this workflow.\n`;
    writeFileSync(path.join(dest, skill), old);
    const preview = user("auggie", "--dry-run");
    assert.equal(preview.code, 0, preview.out);
    assert.match(preview.out, /^  SHARED_OUTPUT_UPDATE: .*\bcodex\b/m);
    assert.equal(read(dest, skill), old);
    const joint = user("auggie,codex");
    assert.equal(joint.code, 0, joint.out);
    assert.doesNotMatch(joint.out, /SHARED_OUTPUT_UPDATE/);
    assert.equal(read(dest, skill), original);
  }

  // Crush's command palette needs an extra flag. Keep it out of the shared skill root.
  for (const [scope, crushRoot] of [["user", ".config/crush"], ["project", ".crush"]]) {
    const dest = path.join(scratch, `crush-${scope}`);
    const render = (target) => install(["--target", target, "--scope", scope, "--dest", dest, "--category", "development", "--no-mcps"]);
    assert.equal(render("codex").code, 0);
    const shared = path.join(dest, ".agents", "skills");
    const before = snapshot(shared);
    const crush = render("crush");
    assert.equal(crush.code, 0, crush.out);
    assert.deepEqual(snapshot(shared), before);
    for (const name of ["ship-commit", "no-ai-slop"]) {
      const file = path.join("skills", name, "SKILL.md");
      assert.match(read(dest, path.join(crushRoot, file)), /^user-invocable: true$/m);
      assert.doesNotMatch(read(dest, path.join(".agents", file)), /^user-invocable:/m);
    }
  }

  // Shared file ownership: one owner's reset keeps what the other still claims, the last
  // owner's release deletes it, and a joint reset and its repeat run without conflict or change.
  {
    const dest = path.join(scratch, "co-owners");
    assert.equal(project(dest, "droid", ["--category", "development", "--no-mcps"]).code, 0);
    const second = project(dest, "zed", ["--category", "development", "--no-mcps"]);
    assert.equal(second.code, 0, second.out);
    assert.doesNotMatch(second.out, /SHARED_OUTPUT_UPDATE/, "identical files are left alone");
    assert.ok(claims(dest, "zed", "AGENTS.md") && claims(dest, "zed", devFeature), "identical shared bytes become co-owned");

    const zedReset = project(dest, "zed");
    assert.equal(zedReset.code, 0, zedReset.out);
    assert.match(zedReset.out, new RegExp(`^ {2}${escapeRegExp(devFeature)} \\(claimed by droid\\)$`, "m"));
    assert.ok(existsSync(path.join(dest, devFeature)), "cleanup retains a file another owner still claims");
    assert.ok(!claims(dest, "zed", devFeature) && claims(dest, "droid", devFeature), "the withdrawing target drops only its own claim");

    assert.equal(project(dest, "droid").code, 0);
    assert.ok(!existsSync(path.join(dest, devFeature)), "the last owner's release deletes the file");

    assert.equal(project(dest, "droid", ["--category", "development", "--no-mcps"]).code, 0);
    assert.equal(project(dest, "zed", ["--category", "development", "--no-mcps"]).code, 0);
    const joint = install(["--target", "droid,zed", "--scope", "project", "--dest", dest]);
    assert.equal(joint.code, 0, joint.out);
    assert.ok(!existsSync(path.join(dest, devFeature)), "two participants that both stop claiming a path both remove it");
    const repeat = install(["--target", "droid,zed", "--scope", "project", "--dest", dest]);
    assert.equal(repeat.code, 0, repeat.out);
    assert.equal(count(repeat.out, /^ {2}wrote: 0$/gm), 2, "a repeat install writes nothing");
  }

  // Shared config routes: Claude Code and Copilot share a project's .mcp.json. One owner's reset
  // keeps a server the other still records there, in either order, the last owner's reset deletes it,
  // and a joint reset by both deletes it in that run. Playwright uses the Node and npx already present for this suite.
  {
    const dest = path.join(scratch, "shared-config-ids");
    const servers = () => Object.keys(JSON.parse(read(dest, ".mcp.json")).mcpServers);
    const records = (target) => manifest(dest, target)?.config_entries.find((entry) => entry.path === ".mcp.json")?.ids ?? [];
    const optIn = (target) => {
      const result = project(dest, target, ["--category", "mcps", "--service", "playwright"]);
      assert.equal(result.code, 0, result.out);
    };
    for (const [first, last] of [["claude-code", "copilot"], ["copilot", "claude-code"]]) {
      rmSync(dest, { recursive: true, force: true });
      optIn(first);
      optIn(last);
      const reset = project(dest, first);
      assert.equal(reset.code, 0, reset.out);
      assert.match(reset.out, new RegExp(`^ {2}\\.mcp\\.json MCP kept for other owners: playwright \\(claimed by ${last}\\)$`, "m"));
      assert.ok(servers().includes("playwright"), `${first}'s reset keeps the server ${last} still records`);
      assert.ok(!records(first).includes("playwright") && records(last).includes("playwright"), `${first} drops only its own record`);
      const release = project(dest, last);
      assert.equal(release.code, 0, release.out);
      assert.match(release.out, /^ {2}\.mcp\.json MCP -= playwright$/m);
      assert.ok(!servers().includes("playwright"), `${last}'s reset, the last owner's, deletes the server`);
      assert.deepEqual(servers().sort(), ["grimoire", "synapse"]);
    }
    rmSync(dest, { recursive: true, force: true });
    optIn("claude-code");
    optIn("copilot");
    const joint = install(["--target", "claude-code,copilot", "--scope", "project", "--dest", dest]);
    assert.equal(joint.code, 0, joint.out);
    assert.ok(!servers().includes("playwright"), "two participants that both stop recording a server both delete it");
  }

  // Every path several targets share renders identical bytes for one selection, so a joint plan
  // over all targets has no same-run conflict. The plan also fits the 2 GB heap Node gives itself
  // on a host with less than 16 GB of memory (2038 MB measured in a 4 GB container, 2096 MB in an
  // 8 GB one), where the development plan once aborted out of memory.
  const planBin = path.join(scratch, "plan-bin");
  mkdirSync(planBin, { recursive: true });
  writeFileSync(path.join(planBin, "google-chrome"), "#!/bin/sh\nexit 0\n", { mode: 0o755 });
  const smallHostHeap = {
    PATH: [env.PATH, planBin].filter(Boolean).join(path.delimiter),
    NODE_OPTIONS: [process.env.NODE_OPTIONS, "--max-old-space-size=2048"].filter(Boolean).join(" "),
  };
  for (const selection of [[], ["--category", "development"], ["--category", "rules"], ["--category", "everything"]]) {
    const label = `project all ${selection.join(" ") || "general"}`;
    const plan = install(["--target", "all", "--scope", "project", "--dest", path.join(scratch, "all-project"), ...selection, "--dry-run"], smallHostHeap);
    assert.equal(plan.code, 0, `${label}: ${plan.out}`);
    assert.doesNotMatch(plan.out, /also planned by/, label);
  }

  // An explicit --dest gives the home-only hosts a root, so `all` keeps them and excludes nothing.
  const destAll = install(["--target", "all", "--scope", "project", "--dest", path.join(scratch, "all-project"), "--dry-run"]);
  assert.match(destAll.out, /^target: codex$/m);
  assert.doesNotMatch(destAll.out, /excluded from --target all at project scope/);

  // Claim sources: any <id>-manifest.json in .agent-surface/ counts, unknown targets included, and
  // an unparsable one blocks the root once instead of turning claimed files into unowned ones.
  // SUBSTITUTE_JUSTIFICATION
  // - substitute: hand-written manifests for an unknown owner and an unparsable one
  // - replaces: manifests left by a retired target, another tool or a damaged disk
  // - necessity: no shipped target produces these states
  // - real-option: the real planner reads them from a real install root through the real CLI
  // - proof-limit: proves how the planner treats these files, not how they arose
  // - real-proof: none for foreign or damaged manifests
  {
    const dest = path.join(scratch, "discovery");
    const agentSurface = path.join(dest, ".agent-surface");
    mkdirSync(agentSurface, { recursive: true });
    writeFileSync(path.join(dest, "AGENTS.md"), "written by a target this checkout no longer knows\n");
    writeFileSync(path.join(agentSurface, "former-host-manifest.json"), `${JSON.stringify({
      target: "former-host",
      managed: [{ target: "former-host", source: "rules/*.mdc", output: "AGENTS.md" }],
    })}\n`);
    const claimed = project(dest, "zed", ["--category", "rules", "--dry-run"]);
    assert.equal(claimed.code, 0, claimed.out);

    writeFileSync(path.join(agentSurface, "former-host-manifest.json"), "{");
    const broken = project(dest, "zed", ["--category", "rules", "--dry-run"]);
    assert.equal(broken.code, 1, broken.out);
    assert.match(broken.out, /^install blocked: .*: MANIFEST_UNREADABLE: \.agent-surface[\\/]former-host-manifest\.json is not valid JSON; /m);
    assert.doesNotMatch(broken.out, /UNOWNED_DESTINATION/, "an incomplete claim set reports no unowned files");
  }

  // Target key split: the pre-split trae target also wrote the CN IDE's ~/.trae-cn/user_rules and the
  // CLI's ~/.trae/traecli.toml. trae keeps each path and server claimed and untouched until trae-cn's
  // or trae-cli's own manifest claims it, then lets go of it without removing or pruning it.
  // SUBSTITUTE_JUSTIFICATION
  // - substitute: a hand-written pre-split trae manifest with the files and config entries it recorded
  // - replaces: a profile installed by a release before the Trae split
  // - necessity: this checkout no longer renders the combined layout
  // - real-option: the real CLI, planner and apply run against a real root
  // - proof-limit: proves the handover rule, not what either Trae edition loads
  // - real-proof: a read-only dry-run of the new keys against the operator's pre-split profile
  {
    const cnRule = path.join(".trae-cn", "user_rules", "agent-surface-core.md");
    const cli1Skill = path.join(".traecli", "skills", "ops-flow", "SKILL.md");
    const cliConfig = path.join(".trae", "traecli.toml");
    const unreadMcp = path.join(".trae", "mcp.json");
    const preSplit = (dest) => {
      for (const file of [cnRule, cli1Skill]) {
        mkdirSync(path.dirname(path.join(dest, file)), { recursive: true });
        writeFileSync(path.join(dest, file), "written before the split\n");
      }
      mkdirSync(path.join(dest, ".trae"), { recursive: true });
      writeFileSync(path.join(dest, cliConfig), 'model = "keep-me"\n\n[mcp_servers.grimoire]\ncommand = "old"\n\n[mcp_servers.synapse]\ncommand = "old"\n');
      writeFileSync(path.join(dest, unreadMcp), `${JSON.stringify({ mcpServers: { existing: { command: "keep" }, grimoire: { command: "old" }, synapse: { command: "old" } } }, null, 2)}\n`);
      mkdirSync(path.join(dest, ".agent-surface"), { recursive: true });
      writeFileSync(path.join(dest, ".agent-surface", "trae-manifest.json"), `${JSON.stringify({
        target: "trae",
        scope: "user",
        managed: [cnRule, cli1Skill].map((output) => ({ target: "trae", source: "rules/*.mdc", output })),
        config_entries: [
          { path: cliConfig, format: "codex-toml", ids: ["grimoire", "synapse"] },
          { path: unreadMcp, format: "mcpServers", ids: ["grimoire", "synapse"] },
        ],
      }, null, 2)}\n`);
    };
    const user = (dest, selection) => install(["--target", selection, "--scope", "user", "--dest", dest]);
    const cliIds = (dest, target) => manifest(dest, target)?.config_entries.find((entry) => entry.path === cliConfig)?.ids ?? null;

    const dest = path.join(scratch, "trae-split");
    preSplit(dest);
    // A successor installed for something else takes over nothing.
    for (const successor of ["trae-cn", "trae-cli"]) {
      assert.equal(install(["--target", successor, "--scope", "user", "--dest", dest, "--category", "skills"]).code, 0);
    }
    const alone = user(dest, "trae");
    assert.equal(alone.code, 0, alone.out);
    assert.equal(read(dest, cnRule), "written before the split\n", "a path handed to trae-cn stays untouched");
    assert.ok(claims(dest, "trae", cnRule), "and claimed");
    assert.match(read(dest, cliConfig), /^\[mcp_servers\.grimoire\]$/m, "nothing is pruned from a route handed to trae-cli");
    assert.deepEqual(cliIds(dest, "trae"), ["grimoire", "synapse"]);
    assert.ok(!existsSync(path.join(dest, cli1Skill)), "a former path without a successor is ordinary stale output");
    assert.deepEqual(JSON.parse(read(dest, unreadMcp)).mcpServers, { existing: { command: "keep" } });

    assert.equal(user(dest, "trae-cn").code, 0);
    assert.equal(user(dest, "trae-cli").code, 0);
    const released = user(dest, "trae");
    assert.equal(released.code, 0, released.out);
    assert.ok(!claims(dest, "trae", cnRule) && claims(dest, "trae-cn", cnRule) && existsSync(path.join(dest, cnRule)), "trae lets go of a path trae-cn claims");
    assert.equal(cliIds(dest, "trae"), null, "and of the servers trae-cli records");
    assert.match(read(dest, cliConfig), /^\[mcp_servers\.grimoire\]$/m, "without pruning them");
    assert.match(read(dest, cliConfig), /^model = "keep-me"$/m);

    const joint = path.join(scratch, "trae-split-joint");
    preSplit(joint);
    const all = user(joint, "trae,trae-cn,trae-cli");
    assert.equal(all.code, 0, all.out);
    assert.doesNotMatch(all.out, /also planned by/);
    assert.ok(claims(joint, "trae-cn", cnRule) && read(joint, cnRule) !== "written before the split\n", "trae-cn takes over the CN rules");
    assert.deepEqual(cliIds(joint, "trae-cli"), ["grimoire", "synapse"]);
    // Successors in the same run are judged by their next manifests, so trae lets go in this run.
    assert.ok(!claims(joint, "trae", cnRule), "trae releases the path trae-cn claims in the same run");
    assert.equal(cliIds(joint, "trae"), null, "and the servers trae-cli records in the same run");
    assert.match(all.out, new RegExp(`^  ${cnRule.replaceAll("/", "\\/").replaceAll(".", "\\.")} \\(claimed by trae-cn\\)$`, "m"), "the plan reports the path as kept for trae-cn");
  }

  // Moved route: Poolside's personal instructions moved from .poolside to AGENTS.md, and a
  // selection that plans the new route retires the owned old one, so a client that reads both never
  // gets two copies.
  // SUBSTITUTE_JUSTIFICATION
  // - substitute: a hand-written pool manifest and .poolside in the shape earlier releases wrote
  // - replaces: a user profile installed before the move
  // - necessity: this checkout no longer renders the old route
  // - real-option: the real CLI, planner and apply run against a real root
  // - proof-limit: proves the transition, not what Poolside loads
  // - real-proof: a peer review reproduced the retirement with the earlier and current installers
  {
    const legacy = path.join(".config", "poolside", ".poolside");
    const dest = path.join(scratch, "pool-moved");
    mkdirSync(path.join(dest, ".config", "poolside"), { recursive: true });
    mkdirSync(path.join(dest, ".agent-surface"), { recursive: true });
    writeFileSync(path.join(dest, legacy), "rules from an earlier install\n");
    writeFileSync(path.join(dest, ".agent-surface", "pool-manifest.json"), `${JSON.stringify({
      target: "pool",
      scope: "user",
      managed: [{ target: "pool", source: "rules/*.mdc", output: legacy }],
    })}\n`);
    const replaced = install(["--target", "pool", "--scope", "user", "--dest", dest, "--category", "rules"]);
    assert.equal(replaced.code, 0, replaced.out);
    assert.ok(existsSync(path.join(dest, ".config", "poolside", "AGENTS.md")), replaced.out);
    assert.ok(!existsSync(path.join(dest, legacy)), "the old route is retired with its replacement");
  }

  // The same move for a Codex project: earlier installs wrote .codex/AGENTS.md, which Codex never
  // reads, and the project's root AGENTS.md now replaces it.
  // SUBSTITUTE_JUSTIFICATION
  // - substitute: a hand-written codex manifest and .codex/AGENTS.md in the shape earlier releases wrote
  // - replaces: a project installed before the move
  // - necessity: this checkout no longer renders the old route
  // - real-option: the real CLI, planner and apply run against a real root
  // - proof-limit: proves the transition, not what Codex loads
  // - real-proof: Codex 0.163.0's debug prompt-input loads the new root AGENTS.md and no .codex/AGENTS.md
  {
    const legacy = path.join(".codex", "AGENTS.md");
    const dest = path.join(scratch, "codex-moved");
    mkdirSync(path.join(dest, ".codex"), { recursive: true });
    mkdirSync(path.join(dest, ".agent-surface"), { recursive: true });
    writeFileSync(path.join(dest, legacy), "rules from an earlier install\n");
    writeFileSync(path.join(dest, ".agent-surface", "codex-manifest.json"), `${JSON.stringify({
      target: "codex",
      scope: "project",
      managed: [{ target: "codex", source: "rules/*.mdc", output: legacy }],
    })}\n`);
    const replaced = project(dest, "codex", ["--category", "rules"]);
    assert.equal(replaced.code, 0, replaced.out);
    assert.match(read(dest, "AGENTS.md"), /^# AGENTS\.md - agent-surface rules$/m);
    assert.ok(!existsSync(path.join(dest, legacy)) && !claims(dest, "codex", legacy), "the old route is retired with its replacement");
  }

  // The same move for the VS Code profile: earlier installs wrote Code/User/instructions, which VS
  // Code does not scan, and the prompts folder it discovers now carries that document.
  // SUBSTITUTE_JUSTIFICATION
  // - substitute: a hand-written vscode manifest and instructions/agent-surface.instructions.md in the shape earlier releases wrote
  // - replaces: a profile installed before the move
  // - necessity: this checkout no longer renders the old route
  // - real-option: the real CLI, planner and apply run against a real root
  // - proof-limit: proves the transition, not what a VS Code session loads
  // - real-proof: installing a scratch root from main and then from this checkout retires the six old files
  {
    const userRoot = vsCodeUserRoot("Code", { scope: "user" });
    const legacy = path.join(userRoot, "instructions", "agent-surface.instructions.md");
    const dest = path.join(scratch, "vscode-moved");
    mkdirSync(path.join(dest, userRoot, "instructions"), { recursive: true });
    mkdirSync(path.join(dest, ".agent-surface"), { recursive: true });
    writeFileSync(path.join(dest, legacy), "instructions from an earlier install\n");
    writeFileSync(path.join(dest, ".agent-surface", "vscode-manifest.json"), `${JSON.stringify({
      target: "vscode",
      scope: "user",
      managed: [{ target: "vscode", source: "rules/*.mdc", output: legacy }],
    })}\n`);
    const replaced = install(["--target", "vscode", "--scope", "user", "--dest", dest, "--category", "rules"]);
    assert.equal(replaced.code, 0, replaced.out);
    assert.ok(existsSync(path.join(dest, userRoot, "prompts", "agent-surface.instructions.md")), replaced.out);
    assert.ok(!existsSync(path.join(dest, legacy)), "the old route is retired with its replacement");
  }

  // Qwen Code and Kimi Code read a project's root AGENTS.md beside their own QWEN.md or
  // .kimi-code/AGENTS.md, so earlier project installs loaded the rules twice; the shared root file now
  // replaces their copy. The co-installed case is the one that doubled the rules: another host
  // already owns the root AGENTS.md, and retiring the old copy leaves both owners claiming it.
  // SUBSTITUTE_JUSTIFICATION
  // - substitute: a hand-written manifest and old instruction file in the shape earlier releases wrote
  // - replaces: a project installed before the move
  // - necessity: this checkout no longer renders the old routes
  // - real-option: the real CLI, planner and apply run against a real root
  // - proof-limit: proves the transition, not what either host loads
  // - real-proof: on the first TUI screen, Kimi Code 2.2.0's 60.3 KB AGENTS.md warning and Qwen Code 0.25.2's
  //   19,720-token count drop to no warning and 12,000 tokens (adapter READMEs)
  for (const [target, legacy] of [
    ["qwen-code", "QWEN.md"],
    ["kimi-code", path.join(".kimi-code", "AGENTS.md")],
  ]) {
    const shared = path.join(scratch, `${target}-shared`);
    mkdirSync(path.join(shared, path.dirname(legacy)), { recursive: true });
    mkdirSync(path.join(shared, ".agent-surface"), { recursive: true });
    writeFileSync(path.join(shared, legacy), "rules from an earlier install\n");
    writeFileSync(path.join(shared, ".agent-surface", `${target}-manifest.json`), `${JSON.stringify({
      target,
      scope: "project",
      managed: [{ target, source: "rules/*.mdc", output: legacy }],
    })}\n`);
    const codex = project(shared, "codex", ["--category", "rules"]);
    assert.equal(codex.code, 0, codex.out);
    const replaced = project(shared, target, ["--category", "rules"]);
    assert.equal(replaced.code, 0, replaced.out);
    assert.match(read(shared, "AGENTS.md"), /^# AGENTS\.md - agent-surface rules$/m);
    assert.ok(!existsSync(path.join(shared, legacy)) && !claims(shared, target, legacy), `${target}: the old copy is retired`);
    assert.ok(claims(shared, target, "AGENTS.md") && claims(shared, "codex", "AGENTS.md"), `${target}: both owners claim the one root AGENTS.md`);
  }

  // The same identity for a document Cline's OS Documents folder relocates after a real development
  // install: a refresh writes it at the new route and retires the old route. Linux only, through the
  // real xdg-user-dir, which reads this home's user-dirs.dirs.
  if (spawnSync("xdg-user-dir", ["DOCUMENTS"]).status === 0) {
    const dest = path.join(scratch, "cline-relocated");
    const userDirs = path.join(home, ".config", "user-dirs.dirs");
    const cline = () => install(["--target", "cline", "--scope", "user", "--dest", dest, "--category", "development", "--no-mcps"]);
    const oldRules = path.join("Documents", "Cline", "Rules", "agent-surface.md");
    const newRules = path.join("Cline", "Rules", "agent-surface.md");
    mkdirSync(path.dirname(userDirs), { recursive: true });
    writeFileSync(userDirs, "XDG_DOCUMENTS_DIR=\"$HOME/Documents\"\n");
    try {
      const first = cline();
      assert.equal(first.code, 0, first.out);
      const rules = read(dest, oldRules);
      // No DOCUMENTS entry: the extension reads ~/Cline, and rules go there alone.
      writeFileSync(userDirs, "");
      const refreshed = cline();
      assert.equal(refreshed.code, 0, refreshed.out);
      assert.equal(read(dest, newRules), rules, "the relocated document holds the same rules");
      assert.ok(!existsSync(path.join(dest, oldRules)) && !claims(dest, "cline", oldRules), "the old route is retired with its replacement");
      assert.ok(existsSync(path.join(dest, ".cline", "skills", "ops-nuke", "SKILL.md")), "explicit manual skill stays under .cline/skills");
    } finally {
      rmSync(userDirs, { force: true });
    }
  } else if (process.platform === "linux") {
    console.log("ownership: xdg-user-dir is not installed — skipping the Cline relocation case");
  }

  // An install that stops partway leaves whole files that no manifest claims yet, so running it again
  // takes them over and finishes. The interruption is a file-size limit, which fails a write in the
  // middle as a full disk does.
  {
    const dest = path.join(scratch, "interrupted");
    const joint = ["--target", "droid,zed", "--scope", "project", "--dest", dest];
    const cli = path.join(root, "src", "cli.mjs");
    const first = spawnSync("sh", ["-c", 'ulimit -f 8 && exec "$0" "$@"', process.execPath, cli, "install", ...joint], { env, encoding: "utf8" });
    assert.equal(first.status, 1, first.stdout);
    assert.match(first.stdout, /^install interrupted: droid: EFBIG/m);
    const landed = Object.keys(snapshot(dest)).filter((file) => !file.endsWith(path.sep));
    assert.ok(landed.length > 0, "some writes landed before the limit");
    const rerun = install(joint);
    assert.equal(rerun.code, 0, rerun.out);
    assert.ok(landed.every((file) => claims(dest, "droid", file)), `the rerun claims what the first run left: ${landed}`);
    assert.ok(claims(dest, "droid", "AGENTS.md") && claims(dest, "zed", "AGENTS.md"));
  }

  // A manifest entry whose output is not a safe relative path is unusable: `generated/../AGENTS.md`
  // cannot make an operator's AGENTS.md look owned, and `../outside.md` cannot have a file outside
  // the root deleted as a stale one.
  {
    const dest = path.join(scratch, "unsafe-claim");
    mkdirSync(path.join(dest, ".agent-surface"), { recursive: true });
    writeFileSync(path.join(dest, "AGENTS.md"), "operator notes\n");
    writeFileSync(path.join(dest, ".agent-surface", "codex-manifest.json"), `${JSON.stringify({
      target: "codex",
      scope: "project",
      managed: [{ target: "codex", source: "rules/*.mdc", output: "generated/../AGENTS.md" }],
      config_entries: [],
    }, null, 2)}\n`);
    const refused = project(dest, "zed");
    assert.notEqual(refused.code, 0, refused.out);
    assert.match(refused.out, /UNOWNED_DESTINATION: AGENTS\.md exists/);
    assert.equal(read(dest, "AGENTS.md"), "operator notes\n");

    writeFileSync(path.join(scratch, "outside.md"), "operator notes\n");
    rmSync(path.join(dest, "AGENTS.md"));
    writeFileSync(path.join(dest, ".agent-surface", "codex-manifest.json"), `${JSON.stringify({
      target: "codex",
      scope: "project",
      managed: [{ target: "codex", source: "rules/*.mdc", output: "../outside.md" }],
    })}\n`);
    const escaping = project(dest, "codex");
    assert.equal(escaping.code, 1, escaping.out);
    assert.match(escaping.out, /unsafe stale managed path: \.\.\/outside\.md/);
    assert.equal(read(scratch, "outside.md"), "operator notes\n");
  }

  // Symbolic links are followed: an install root on another volume, and the host folders and single
  // settings files that dotfile managers link below it.
  {
    const real = path.join(scratch, "real-root");
    const linked = path.join(scratch, "linked-root");
    mkdirSync(real);
    symlinkSync(real, linked, "dir");
    const viaLink = project(linked, "zed");
    assert.equal(viaLink.code, 0, viaLink.out);
    assert.ok(existsSync(path.join(real, "AGENTS.md")) && claims(real, "zed", "AGENTS.md"), "writes and the manifest land in the link's target");

    const dotfiles = path.join(scratch, "dotfiles");
    const settings = path.join(dotfiles, "mcp.json");
    const inner = path.join(scratch, "inner-links");
    mkdirSync(path.join(dotfiles, "claude"), { recursive: true });
    mkdirSync(inner);
    writeFileSync(settings, `${JSON.stringify({ mcpServers: { mine: { command: "mine" } } })}\n`);
    chmodSync(settings, 0o600);
    symlinkSync(path.join(dotfiles, "claude"), path.join(inner, ".claude"), "dir");
    symlinkSync(settings, path.join(inner, ".mcp.json"));
    const throughLinks = project(inner, "claude-code");
    assert.equal(throughLinks.code, 0, throughLinks.out);
    assert.ok(existsSync(path.join(dotfiles, "claude", "skills", "ops-docs", "SKILL.md")), "skills land in the linked folder");
    assert.ok(lstatSync(path.join(inner, ".mcp.json")).isSymbolicLink(), "a linked settings file stays a link");
    const { mcpServers } = JSON.parse(readFileSync(settings, "utf8"));
    assert.ok(Object.hasOwn(mcpServers, "mine") && Object.hasOwn(mcpServers, "synapse"), "the merge lands in the file it points to");
    assert.equal(statSync(settings).mode & 0o777, 0o600, "which keeps its mode");

    // So does a link to a file that isn't there yet: the file is created where the link points. Without
    // its folder, as with dotfiles that aren't mounted yet, the install fails and leaves the link alone.
    const kilo = path.join(inner, "kilo.jsonc");
    const linkKilo = (file) => {
      rmSync(kilo, { force: true });
      symlinkSync(file, kilo);
      const result = project(inner, "kilo", ["--category", "mcps"]);
      assert.ok(lstatSync(kilo).isSymbolicLink(), `a link to a missing file stays a link: ${result.out}`);
      return result;
    };
    const created = linkKilo(path.join(dotfiles, "kilo.jsonc"));
    assert.equal(created.code, 0, created.out);
    assert.ok(Object.hasOwn(JSON.parse(read(dotfiles, "kilo.jsonc")).mcp, "synapse"), "the merge lands in the new file");
    const unmounted = linkKilo(path.join(scratch, "not-mounted", "kilo.jsonc"));
    assert.equal(unmounted.code, 1, unmounted.out);
    assert.match(unmounted.out, /install interrupted: kilo: ENOENT.*kilo\.jsonc/);
    assert.ok(!existsSync(path.join(scratch, "not-mounted")), "no folder is made up for it");

    // HOME itself is a link, and a user-scope install merges MCP config under it.
    const linkedHome = path.join(scratch, "linked-home");
    symlinkSync(home, linkedHome, "dir");
    const userViaLink = status(["install", "--target", "claude-code", "--scope", "user", "--allow-scope-root", "--category", "mcps"], {
      env: { ...env, HOME: linkedHome, XDG_CONFIG_HOME: path.join(linkedHome, ".config") },
    });
    assert.equal(userViaLink.status, 0, `${userViaLink.stdout}${userViaLink.stderr}`);
    assert.ok(Object.hasOwn(JSON.parse(read(home, ".claude.json")).mcpServers, "synapse"), "the MCP merge lands in the linked home");
  }

  // A destination the planner cannot read blocks with a named line, as an unparsable config does,
  // instead of ending the run with a bare filesystem error; nothing is written.
  {
    const dest = path.join(scratch, "unreadable");
    const rule = path.join(".cursor", "rules", "agent-surface-core.mdc");
    // A directory where a file belongs fails the same read for any user.
    mkdirSync(path.join(dest, rule), { recursive: true });
    const directory = project(dest, "cursor", ["--category", "rules"]);
    assert.equal(directory.code, 1, directory.out);
    assert.match(directory.out, /^ {2}managed output \.cursor\/rules\/agent-surface-core\.mdc cannot be read \(EISDIR\)$/m);
    assert.equal(manifest(dest, "cursor"), null, "the refused run wrote no manifest");
    rmSync(path.join(dest, rule), { recursive: true });

    const unreadable = [
      ["cursor", path.join(".cursor", "mcp.json"), "mcps", "{\"mcpServers\":{}}\n", /^ {2}MCP config \.cursor\/mcp\.json cannot be read \(EACCES\)$/m],
      ["cursor", rule, "rules", "the operator's text\n", /^ {2}managed output \.cursor\/rules\/agent-surface-core\.mdc cannot be read \(EACCES\)$/m],
      ["kilo", "kilo.jsonc", "rules", "{}\n", /^ {2}Kilo config kilo\.jsonc cannot be read \(EACCES\)$/m],
    ];
    for (const [target, relative, category, content, line] of unreadable) {
      const file = path.join(dest, relative);
      writeFileSync(file, content);
      chmodSync(file, 0o000);
      try {
        if (canOpen(file)) continue;
        const refused = project(dest, target, ["--category", category]);
        assert.equal(refused.code, 1, refused.out);
        assert.match(refused.out, line);
        assert.doesNotMatch(refused.out, /EACCES: permission denied/, "no bare filesystem error");
      } finally {
        chmodSync(file, 0o644);
      }
      assert.equal(read(dest, relative), content, `${relative} is untouched`);
      assert.equal(manifest(dest, target), null, "the refused run wrote no manifest");
    }
  }

  // A stale managed output the planner cannot read blocks the same way: a development install leaves
  // a command a later general install no longer plans, and it has lost its read permission.
  {
    const dest = path.join(scratch, "unreadable-stale");
    const staleCommand = path.join(".cursor", "skills", "ship-release", "SKILL.md");
    const developed = project(dest, "cursor", ["--category", "development", "--no-mcps"]);
    assert.equal(developed.code, 0, developed.out);
    const content = read(dest, staleCommand);
    const recorded = manifest(dest, "cursor");
    const file = path.join(dest, staleCommand);
    chmodSync(file, 0o000);
    try {
      if (!canOpen(file)) {
        const refused = project(dest, "cursor");
        assert.equal(refused.code, 1, refused.out);
        assert.match(refused.out, /^ {2}stale managed output \.cursor\/skills\/ship-release\/SKILL\.md cannot be read \(EACCES\)$/m);
        assert.doesNotMatch(refused.out, /EACCES: permission denied/, "no bare filesystem error");
      }
    } finally {
      chmodSync(file, 0o644);
    }
    assert.equal(read(dest, staleCommand), content, "the stale command is untouched");
    assert.deepEqual(manifest(dest, "cursor"), recorded, "the refused run kept the manifest");
    assert.ok(!existsSync(path.join(dest, ".cursor", "skills", "ops-docs")), "the refused run wrote no general skill");
  }

  // A manifest directory that cannot be listed or searched blocks the plan with MANIFEST_UNREADABLE
  // instead of a bare filesystem error. A directory that lists but cannot be searched blocks even
  // with no manifest in it, since the run could not write its own there.
  {
    const dest = path.join(scratch, "unreadable-claims");
    mkdirSync(path.join(dest, ".agent-surface"), { recursive: true });
    const locked = [
      [path.join(dest, ".agent-surface"), 0o000, /^install blocked: .*: MANIFEST_UNREADABLE: \.agent-surface cannot be listed \(EACCES\); /m],
      [path.join(dest, ".agent-surface"), 0o444, /^install blocked: .*: MANIFEST_UNREADABLE: \.agent-surface cannot be searched \(EACCES\); /m],
    ];
    for (const [directory, mode, line] of locked) {
      chmodSync(directory, mode);
      try {
        if (canOpen(directory) && canSearch(directory)) continue;
        const refused = project(dest, "cursor", ["--category", "rules"]);
        assert.equal(refused.code, 1, refused.out);
        assert.match(refused.out, line);
        assert.doesNotMatch(refused.out, /^Error: /m, "no bare filesystem error");
      } finally {
        chmodSync(directory, 0o755);
      }
    }
    assert.equal(manifest(dest, "cursor"), null, "the refused runs wrote no manifest");
  }
} finally {
  rmSync(scratch, { recursive: true, force: true });
}

console.log("ownership: ok");
