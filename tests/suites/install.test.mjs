#!/usr/bin/env node
import * as TOML from "@decimalturn/toml-patch";
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { chmodSync, cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, symlinkSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { parse as parseYaml } from "yaml";
import { parseJsonc, removeJsoncValue } from "../../src/compiler/jsonc.mjs";
import { detectPrerequisite, provisioningStatus, unrecipedRequired, whichSync } from "../../src/compiler/provision.mjs";
import { reconcileExecuteBits } from "../../src/compiler/install.mjs";
import { clineWindsurfExtensionMcpPath } from "../../src/compiler/roots.mjs";
import { mergeCodexMcpToml, mergeJsonMcpConfig, mergeYamlMcpConfig } from "../../src/compiler/merge.mjs";
import { writeShims } from "../../src/compiler/mcp-shims.mjs";
import { mergeSynapseHook, planSynapseHook, synapseHookCommand, synapseHookLauncher } from "../../src/compiler/synapse-hook.mjs";
import { selectedMcpServiceEntries, targets } from "../../src/compiler/targets.mjs";
import {
  clineIdeUserDataRoot,
  clineUserMcpRoutes,
  files,
  hasLocalOpsServerSkill,
  hasLocalPentestInitCommand,
  hasLocalPentestReportCommand,
  hasLocalPentestVulnCtfSkill,
  installClineExtension,
  MAX_CAPTURE_BYTES,
  ownTempRoot,
  root,
  run, status,
  writeFirstPartyLaunchers,
  withUmask,
  useDisposableHome,
} from "../lib/helpers.mjs";

const ownTmp = ownTempRoot("install");

// Removing a managed server deletes only that entry and its comma; the user's comments around it stay.
{
  const config = "{\n  \"mcpServers\": { // servers-note\n    \"keep\": { \"command\": \"k\", \"args\": [] }, // keep-note\n    \"synapse\": { \"type\": \"stdio\", \"command\": \"s\", \"args\": [] }\n  }\n}\n";
  const removed = mergeJsonMcpConfig(config, "mcpServers", [], ["synapse"]);
  assert.match(removed, /servers-note/);
  assert.match(removed, /"keep": \{ "command": "k", "args": \[\] \} \/\/ keep-note/, "the neighbour keeps its bytes and its comment");
  assert.deepEqual(Object.keys(parseJsonc(removed, "removed").mcpServers), ["keep"]);
  assert.equal(removeJsoncValue("{\"m\":{\"a\":1,\"s\":2,\"b\":3}}", ["m", "s"]), "{\"m\":{\"a\":1,\"b\":3}}");
  // An id both released and rendered in one merge is written whole, as the TOML and YAML merges do.
  const service = { path: "registry#a", mcp: { server: { type: "stdio", command: "c", args: [] } } };
  const rewritten = mergeJsonMcpConfig("{\"mcpServers\":{\"a\":{\"type\":\"stdio\",\"command\":\"c\",\"args\":[]}}}", "mcpServers", [["a", service]], ["a"]);
  assert.equal(parseJsonc(rewritten, "rewritten").mcpServers.a?.command, "c");
}

// A rendered stdio entry drops the keys that point it at a remote endpoint, in every config family:
// Codex 0.166 refuses a server holding both `url` and `command` ("url is not supported for stdio").
// The entry's other settings stay.
{
  const service = { path: "registry#synapse", mcp: { server: { type: "stdio", command: "synapse-bridge", args: [] } } };
  const codex = TOML.parse(mergeCodexMcpToml(
    "[mcp_servers.synapse]\nurl = \"http://127.0.0.1:4319/mcp\"\nbearer_token_env_var = \"SYNAPSE_TOKEN\"\nstartup_timeout_sec = 20\n",
    [["synapse", service]],
  )).mcp_servers.synapse;
  assert.deepEqual({ ...codex }, { command: "synapse-bridge", args: [], startup_timeout_sec: 20 });
  const json = parseJsonc(mergeJsonMcpConfig(
    "{\"mcpServers\":{\"synapse\":{\"type\":\"http\",\"url\":\"http://127.0.0.1:4319/mcp\",\"headers\":{\"X-Trace\":\"1\"},\"disabled\":false}}}",
    "mcpServers",
    [["synapse", service]],
  ), "json").mcpServers.synapse;
  assert.deepEqual(json, { type: "stdio", command: "synapse-bridge", args: [], disabled: false });
  const goose = parseYaml(mergeYamlMcpConfig(
    "extensions:\n  synapse:\n    type: sse\n    uri: http://127.0.0.1:4319/mcp\n    description: keep\n",
    "goose-extensions",
    [["synapse", service]],
  )).extensions.synapse;
  assert.deepEqual(goose, { type: "stdio", description: "keep", name: "synapse", cmd: "synapse-bridge", args: [], enabled: true, timeout: 300 });
}

// Capture the caller's pre-suite Chrome discovery state before mutating HOME or PATH so suite
// teardown can prove no synthetic browser marker leaks into subsequent suites in `tests/run.mjs`.
const suiteOptionalRegistry = JSON.parse(readFileSync(path.join(root, "src", "registry", "optional-services.json"), "utf8")).services;
const suiteChromePrereq = suiteOptionalRegistry["chrome-devtools"].provisioning.prerequisites.find((p) => p.id === "google-chrome");
const savedSuitePath = process.env.PATH;
const preSuiteChromeProbe = detectPrerequisite(suiteChromePrereq, { homedir: ownTmp("f008-pre-home") });
const suiteChromeMarkerDir = ownTmp("chrome-fixture-bin");
let chromeFixtureRestored = false;
function restoreSuiteChromeFixture() {
  process.off("exit", restoreSuiteChromeFixture);
  if (chromeFixtureRestored) return;
  chromeFixtureRestored = true;
  if (savedSuitePath === undefined) delete process.env.PATH;
  else process.env.PATH = savedSuitePath;
  rmSync(suiteChromeMarkerDir, { recursive: true, force: true });
}

// Live installs here wire credentialed MCP servers, which write the shared env launcher into HOME.
const disposableHome = useDisposableHome();

// Ensure chrome-devtools prerequisite detection has an explicit, deterministic state in this suite
// even on headless machines without system Chrome/Chromium (CI provisions Chrome via install -y;
// real browser execution belongs to dedicated acceptance). Synthetic markers stay in a suite-owned
// temp directory so they never write through `useDisposableHome()` symlinks into the caller's HOME.
function ensureChromePlanningFixture({ chromePrereq, homedir, markerDir, env = process.env }) {
  const chromeDetected = detectPrerequisite(chromePrereq, { homedir, env });
  const localBin = chromeDetected.satisfied
    ? path.join(homedir, ".local", "bin")
    : markerDir;
  if (!chromeDetected.satisfied) {
    // Plain detection marker only; install.test.mjs verifies planning and excludes live browser runs.
    mkdirSync(localBin, { recursive: true });
    const markerName = process.platform === "win32" ? "google-chrome.cmd" : "google-chrome";
    writeFileSync(
      path.join(localBin, markerName),
      process.platform === "win32" ? "@echo off\r\nexit /b 0\r\n" : "#!/bin/sh\nexit 0\n",
      { mode: 0o755 },
    );
  }
  const prependPath = !chromeDetected.satisfied || Boolean(chromeDetected.resolvedPath?.startsWith(homedir));
  return { chromeDetected, localBin, prependPath };
}

{
  const { localBin, prependPath } = ensureChromePlanningFixture({
    chromePrereq: suiteChromePrereq,
    homedir: disposableHome.home,
    markerDir: suiteChromeMarkerDir,
  });
  if (prependPath) {
    process.env.PATH = [localBin, savedSuitePath].filter(Boolean).join(path.delimiter);
    process.once("exit", restoreSuiteChromeFixture);
  }
}

// Regression (F001): a headless Chrome fixture must never follow `useDisposableHome()` symlinks and
// overwrite an existing caller `~/.local/bin/google-chrome` file (0644 or 0755).
{
  const markerName = process.platform === "win32" ? "google-chrome.cmd" : "google-chrome";
  const callerBody = "#!/bin/sh\n# caller local chrome wrapper script\n\n";
  assert.equal(Buffer.byteLength(callerBody, "utf8"), 48);
  const syntheticPrereq = {
    id: "google-chrome",
    kind: "browser",
    detect: { command: "google-chrome", paths: [`~/.local/bin/${markerName}`] },
  };
  for (const mode of [0o644, 0o755]) {
    const tag = mode.toString(8).padStart(4, "0");
    const callerHome = ownTmp(`f001-caller-${tag}`);
    const fakeDispHome = ownTmp(`f001-disp-${tag}`);
    const markerDir = ownTmp(`f001-marker-${tag}`);
    const callerBin = path.join(callerHome, ".local", "bin");
    const dispBin = path.join(fakeDispHome, ".local", "bin");
    mkdirSync(callerBin, { recursive: true });
    mkdirSync(dispBin, { recursive: true });
    const callerFile = path.join(callerBin, markerName);
    writeFileSync(callerFile, callerBody, { mode });
    if (process.platform !== "win32") chmodSync(callerFile, mode);
    symlinkSync(callerFile, path.join(dispBin, markerName));

    const env = { PATH: "" };
    const { localBin, prependPath } = ensureChromePlanningFixture({
      chromePrereq: syntheticPrereq,
      homedir: fakeDispHome,
      markerDir,
      env,
    });
    assert.equal(readFileSync(callerFile, "utf8"), callerBody, `F001 (${tag}): caller bytes must stay untouched`);
    if (process.platform !== "win32") {
      assert.equal(statSync(callerFile).mode & 0o777, mode, `F001 (${tag}): caller permissions must stay untouched`);
    }
    const updatedEnv = prependPath
      ? { PATH: [localBin, env.PATH].filter(Boolean).join(path.delimiter) }
      : env;
    const after = detectPrerequisite(syntheticPrereq, { homedir: fakeDispHome, env: updatedEnv });
    assert.equal(after.satisfied, true, `F001 (${tag}): Chrome planning fixture must satisfy detection`);
    if (process.platform !== "win32" && mode === 0o644) {
      assert.equal(after.resolvedPath, path.join(markerDir, markerName), "F001 (0644): resolves isolated marker");
    }
  }
}

function dryRun(target, extra = []) {
  return run(["install", "--target", target, "--dest", ownTmp(target), ...extra, "--dry-run"]);
}

function planHas(plan, patterns, label) {
  for (const pattern of patterns) {
    assert.match(plan, pattern, `${label}: ${pattern}`);
  }
}

function planLacks(plan, patterns, label) {
  for (const pattern of patterns) {
    assert.doesNotMatch(plan, pattern, `${label}: !${pattern}`);
  }
}

// An option the command does not read stops it before anything happens. Without the check, a typo
// such as --categroy, or a shell passing "--category development" as one word, ran a general install.
{
  const dest = mkdtempSync(path.join(os.tmpdir(), "agent-surface-flags-"));
  const project = ["install", "--target", "codex", "--scope", "project", "--dest", dest];
  const typo = status([...project, "--categroy", "development"]);
  assert.equal(typo.status, 1, typo.stderr);
  assert.match(typo.stderr, /^ERROR: unknown option for install: --categroy; it accepts --target, --runtime, --category, /m);
  const joined = status([...project, "--category development"]);
  assert.equal(joined.status, 1, joined.stderr);
  assert.match(joined.stderr, /unknown option for install: --category development;/);
  // `--` is not an end-of-options marker, so it cannot hide a typo from this check.
  const hidden = status([...project, "--", "--categroy", "development"]);
  assert.equal(hidden.status, 1, hidden.stderr);
  assert.match(hidden.stderr, /unknown option for install: --;/);
  // An option takes one value, so a space-separated list installed its first target alone, and a
  // repeated one-value option read its first value alone. Only a list option's hint names commas.
  const spaced = status(["install", "--target", "codex", "cursor", "--scope", "project", "--dest", dest]);
  assert.equal(spaced.status, 1, spaced.stderr);
  assert.match(spaced.stderr, /^ERROR: unexpected argument for install: cursor; --target takes a comma-separated list$/m);
  assert.deepEqual(readdirSync(dest), [], "a rejected install writes nothing");
  assert.match(status(["build", "--target", "codex", "cursor"]).stderr, /^ERROR: unexpected argument for build: cursor$/m);
  assert.match(status(["build", "--target", "codex", "--target", "cursor"]).stderr, /^ERROR: --target is given twice; build reads one value$/m);
  assert.match(status(["build", "--target", "codex", "--bogus"]).stderr, /unknown option for build: --bogus; it accepts --target, --dry-run/);
  assert.match(status(["check", "skills", "--json"]).stderr, /unknown option for check skills: --json; it takes no options/);
  assert.match(status(["check", "bogus"]).stderr, /^ERROR: unexpected argument for check: bogus$/m);
  // The first argument not read is the one reported, so a mistyped subcommand is named before the
  // options that belong to the real one.
  assert.match(status(["check", "generted", "--target", "codex"]).stderr, /^ERROR: unexpected argument for check: generted$/m);
  assert.match(status(["workflow", "doctor", "stray", "--run", "r1"]).stderr, /unexpected argument for workflow doctor: stray$/m);
  assert.match(status(["workflow", "doctr", "--run", "r1"]).stderr, /workflow requires init, doctor, apply, or close/);
  assert.match(status(["bogus", "--flag"]).stderr, /unknown command: bogus/);
  assert.match(run(["install", "--help"]), /^Usage:$/m);
  // A value that looks like an option, `--help` included, is still a value.
  assert.match(run(["install", "--target", "codex", "--scope", "project", "--dest", "-odd", "--dry-run"]), /^root: .*[\\/]-odd$/m);
  assert.match(run(["install", "--target", "codex", "--scope", "project", "--dest", "--help", "--dry-run"]), /^root: .*[\\/]--help$/m);
  assert.match(status(["commands", "--phase", "--help"]).stderr, /unsupported command phase: --help/);
  rmSync(dest, { recursive: true, force: true });
}

// Representative dry-run contracts (not a per-path laundry list for every host).
const clinePlan = dryRun("cline", ["--category", "development"]);
planHas(clinePlan, [
  /^target: cline$/m,
  /\.cline\/skills\/dev-feature\/SKILL\.md <- skills\/dev-feature\/SKILL\.md/,
  /\.cline\/skills\/ops-nuke\/SKILL\.md <- commands\/ops-nuke\.md/,
  /\.clinerules\/agent-surface\.md <- rules\/\*\.md/,
  /\.cline\/agents\/explorer\.yaml <- subagents\/explorer\.md/,
  /\.agent-surface\/cline-manifest\.json/,
], "cline");
planLacks(clinePlan, [/cline_mcp_settings\.json MCP/], "cline");

const clineUserMcpDest = ownTmp("cline-user-mcp");
rmSync(clineUserMcpDest, { recursive: true, force: true });
installClineExtension(clineUserMcpDest, ["Code"]);
const clineUserMcpPlan = run([
  "install", "--target", "cline", "--scope", "user", "--dest", clineUserMcpDest,
  "--category", "mcps", "--dry-run",
]);
planHas(clineUserMcpPlan, [
  /\.cline\/data\/settings\/cline_mcp_settings\.json MCP \+= grimoire, synapse/,
  /Code\/User\/globalStorage\/saoudrizwan\.claude-dev\/settings\/cline_mcp_settings\.json MCP \+= grimoire, synapse/,
], "cline user mcps");
planLacks(clineUserMcpPlan, [
  /\.cline\/mcp\.json/,
  /Cursor\/User\/globalStorage\/saoudrizwan\.claude-dev\/settings\/cline_mcp_settings\.json MCP/,
], "cline user mcps without Cline in Cursor");
rmSync(clineUserMcpDest, { recursive: true, force: true });

const kiloRuleNames = ["code", "core", "git", "hitl", "repository", "task", "test", "tool"];
const kiloPlan = dryRun("kilo", ["--category", "development"]);
planHas(kiloPlan, [
  /\.kilo\/skills\/dev-feature\/SKILL\.md <- skills\/dev-feature\/SKILL\.md/,
  /\.kilo\/skills\/ops-nuke\/SKILL\.md <- commands\/ops-nuke\.md/,
  /\.kilo\/rules\/agent-surface-repository\.md <- rules\/repository\.md/,
  /\.kilo\/agents\/explorer\.md <- subagents\/explorer\.md/,
  new RegExp(`kilo\\.jsonc instructions \\+= ${kiloRuleNames.map((name) => `\\.kilo/rules/agent-surface-${name}\\.md`).join(", ")}$`, "m"),
], "kilo");
planLacks(kiloPlan, [/^  AGENTS\.md <- rules\/\*\.md$/m], "kilo");

const kimiCodeDevelopmentPlan = dryRun("kimi-code", ["--category", "development"]);
planHas(kimiCodeDevelopmentPlan, [
  /\.kimi-code\/skills\/dev-feature\/SKILL\.md <- skills\/dev-feature\/SKILL\.md/,
  /\.kimi-code\/agents\/explorer\.md <- subagents\/explorer\.md/,
], "kimi-code development");
const kimiCodePlan = dryRun("kimi-code");
planHas(kimiCodePlan, [/\.kimi-code\/mcp\.json MCP \+= grimoire, synapse/], "kimi-code");
// Kimi reads config.toml only from KIMI_CODE_HOME, so only a user install merges its settings.
planLacks(kimiCodePlan, [/\.kimi-code\/config\.toml/], "kimi-code project");
planHas(dryRun("kimi-code", ["--scope", "user"]), [/config\.toml merge_all_available_skills := true/], "kimi-code user");
{
  // An earlier project install left a .kimi-code/config.toml; a new one neither rewrites nor removes it.
  const dest = mkdtempSync(ownTmp("kimi-project-config-"));
  try {
    const legacy = path.join(dest, ".kimi-code", "config.toml");
    mkdirSync(path.dirname(legacy), { recursive: true });
    const bytes = 'default_permission_mode = "auto"\nmerge_all_available_skills = true\n\n[user]\nkept = true\n';
    writeFileSync(legacy, bytes);
    run(["install", "--target", "kimi-code", "--scope", "project", "--dest", dest]);
    assert.equal(readFileSync(legacy, "utf8"), bytes, "an earlier project config.toml is left byte-identical");
  } finally {
    rmSync(dest, { recursive: true, force: true });
  }
}

const qoderDevelopmentPlan = dryRun("qoder", ["--category", "development"]);
planHas(qoderDevelopmentPlan, [
  /\.qoder\/skills\/dev-feature\/SKILL\.md <- skills\/dev-feature\/SKILL\.md/,
  /\.qoder\/skills\/ops-nuke\/SKILL\.md <- commands\/ops-nuke\.md/,
  /\.qoder\/agents\/explorer\.md <- subagents\/explorer\.md/,
], "qoder development");
const qoderPlan = dryRun("qoder");
planHas(qoderPlan, [
  /\.qoder\/settings\.json MCP \+= grimoire, synapse/,
], "qoder");

const qwenCodePlan = dryRun("qwen-code");
planHas(qwenCodePlan, [
  /\.qwen\/skills\/ops-docs\/SKILL\.md <- commands\/ops-docs\/SKILL\.md/,
  /\.qwen\/settings\.json MCP \+= grimoire, synapse/,
], "qwen-code");
planLacks(qwenCodePlan, [
  /skills\/workflow-boss\//,
  /commands\/ops-nuke/,
  /subagents\/explorer/,
  /skills\/archify\//,
  /skills\/book-study\//,
  /skills\/ctf-ai-ml\//,
  /skills\/dev-feature\//,
], "qwen-code default excludes optional and categorized packs");

const qwenCodeExternalPlan = dryRun("qwen-code", ["--category", "external"]);
planHas(qwenCodeExternalPlan, [
  /\.qwen\/skills\/archify\/SKILL\.md/,
  /\.qwen\/skills\/archify\/LICENSE <- external\/archify\/archify\/LICENSE$/m,
  /\.qwen\/skills\/archify\/NOTICE <- external\/archify\/archify\/NOTICE$/m,
  /\.qwen\/skills\/archify\/explainer\/reader\.css <- external\/archify\/archify\/explainer\/reader\.css$/m,
  /\.qwen\/skills\/book-study\/SKILL\.md <- external\/sanyuan-skills\/skills\/book-study\/SKILL\.md/,
  /\.qwen\/skills\/skill-forge\/SKILL\.md <- external\/sanyuan-skills\/skills\/skill-forge\/SKILL\.md/,
], "qwen-code explicit external packs carry skill, upstream license/notices, and assets");
planLacks(qwenCodeExternalPlan, [/archify\/LICENSE <- external\/archify\/LICENSE$/m], "a skill's own LICENSE wins over the pack license_file");
planLacks(qwenCodeExternalPlan, [/code-review-expert/, /no-ai-slop/, /skills\/ctf-ai-ml\//], "qwen-code general external packs");

const qwenCodeDevelopmentPlan = dryRun("qwen-code", ["--category", "development"]);
planHas(qwenCodeDevelopmentPlan, [
  /\.qwen\/skills\/dev-feature\/SKILL\.md <- skills\/dev-feature\/SKILL\.md/,
  /\.qwen\/skills\/dev-spec\/SKILL\.md <- skills\/dev-spec\/SKILL\.md/,
  /\.qwen\/skills\/ops-nuke\/SKILL\.md <- commands\/ops-nuke\.md/,
  /\.qwen\/skills\/ship-commit\/SKILL\.md <- commands\/ship-commit\.md/,
  /\.qwen\/skills\/no-ai-slop\/SKILL\.md <- external\/no-ai-slop\/skills\/no-ai-slop\/SKILL\.md/,
  /\.qwen\/agents\/explorer\.md <- subagents\/explorer\.md/,
  /\.qwen\/settings\.json MCP \+= chrome-devtools/,
], "qwen-code development assets");
planLacks(qwenCodeDevelopmentPlan, [
  /dev-plan/,
  /ops-docs/,
  /dev-pr-iterate/,
  /verify-readiness/,
  /workflow-orchestrator/,
  /ops-pentest-report/,
  /pentest-init/,
  /pentest-report/,
  /pentest-vuln-ctf/,
  /skills\/archify\//,
  /skills\/book-study\//,
  /skills\/ctf-ai-ml\//,
  /code-review-expert/,
], "qwen-code development isolation");

const qwenCodeCybersecurityPlan = dryRun("qwen-code", ["--category", "cybersecurity"]);
planHas(qwenCodeCybersecurityPlan, [
  /\.qwen\/settings\.json MCP \+= fenjing, openosint$/m,
], "qwen-code cybersecurity assets");
planLacks(qwenCodeCybersecurityPlan, [/skills\/dev-feature\//, /skills\/ctf-ai-ml\//, /pentest-ai/, /pentest-init/, /pentest-report/, /pentest-vuln-ctf/, /ida-pro-mcp/], "qwen-code cybersecurity isolation");

const qwenCodePentestAiPlan = dryRun("qwen-code", ["--category", "mcps", "--service", "pentest-ai"]);
planHas(qwenCodePentestAiPlan, [/\.qwen\/settings\.json MCP \+= pentest-ai/], "qwen-code explicit pentest-ai MCP");

const qwenCodeChromePlan = dryRun("qwen-code", ["--category", "mcps", "--service", "chrome-devtools"]);
planHas(qwenCodeChromePlan, [/\.qwen\/settings\.json MCP \+= chrome-devtools/], "qwen-code explicit Chrome DevTools MCP");

const qwenCodeEverythingPlan = dryRun("qwen-code", ["--category", "everything"]);
planHas(qwenCodeEverythingPlan, [
  /\.qwen\/skills\/ops-docs\/SKILL\.md/,
  /\.qwen\/skills\/archify\//,
  /\.qwen\/skills\/dev-feature\//,
  /\.qwen\/skills\/ship-commit\/SKILL\.md/,
  /\.qwen\/settings\.json MCP \+= chrome-devtools, fenjing, grimoire, openosint, synapse/,
], "qwen-code everything carries the baseline, external and every asset category");

const antigravityCliDevelopmentPlan = dryRun("antigravity-cli", ["--category", "development"]);
planHas(antigravityCliDevelopmentPlan, [
  /antigravity-cli\/plugins\/agent-surface\/plugin\.json <- package\.json/,
  /antigravity-cli\/plugins\/agent-surface\/skills\/dev-feature\/SKILL\.md/,
], "antigravity-cli category scaffold");

if (hasLocalOpsServerSkill) {
  const codexPrivatePlan = dryRun("codex", ["--category", "private"]);
  planHas(codexPrivatePlan, [
    /\.agents\/skills\/ops-server\/SKILL\.md <- skills\/ops-server\/SKILL\.md/,
    ...(hasLocalPentestVulnCtfSkill ? [/\.agents\/skills\/pentest-vuln-ctf\/SKILL\.md <- skills\/pentest-vuln-ctf\/SKILL\.md/] : []),
    ...(hasLocalPentestInitCommand ? [/\.agents\/skills\/pentest-init\/SKILL\.md <- commands\/pentest-init\/SKILL\.md/] : []),
    ...(hasLocalPentestReportCommand ? [/\.agents\/skills\/pentest-report\/SKILL\.md <- commands\/pentest-report\/SKILL\.md/] : []),
  ], "codex private assets");
  const dest = mkdtempSync(path.join(os.tmpdir(), "agent-surface-private-skill-"));
  try {
    run(["install", "--target", "codex,cursor,dsh", "--dest", dest, "--category", "private"]);
    const codexSkill = readFileSync(path.join(dest, ".agents", "skills", "ops-server", "SKILL.md"), "utf8");
    assert.doesNotMatch(codexSkill, /^disable-model-invocation: true$/m);
    assert.match(
      readFileSync(path.join(dest, ".agents", "skills", "ops-server", "agents", "openai.yaml"), "utf8"),
      /^  allow_implicit_invocation: true$/m,
    );
    assert.equal(existsSync(path.join(dest, ".cursor", "skills", "ops-server", "SKILL.md")), true);
    assert.equal(existsSync(path.join(dest, ".dsh", "skills", "ops-server", "SKILL.md")), true);
    if (hasLocalPentestVulnCtfSkill) {
      assert.equal(existsSync(path.join(dest, ".agents", "skills", "pentest-vuln-ctf", "SKILL.md")), true);
      assert.equal(existsSync(path.join(dest, ".agents", "skills", "pentest-vuln-ctf", "references", "ttps-linux.md")), true);
      assert.equal(existsSync(path.join(dest, ".dsh", "skills", "pentest-vuln-ctf", "SKILL.md")), true);
    }
    if (hasLocalPentestInitCommand) {
      assert.equal(existsSync(path.join(dest, ".agents", "skills", "pentest-init", "SKILL.md")), true);
      assert.equal(existsSync(path.join(dest, ".agents", "skills", "pentest-init", "scripts", "sync-materials.mjs")), false);
      assert.equal(existsSync(path.join(dest, ".dsh", "skills", "pentest-init")), false);
    }
    if (hasLocalPentestReportCommand) {
      assert.equal(existsSync(path.join(dest, ".agents", "skills", "pentest-report", "SKILL.md")), true);
      assert.equal(existsSync(path.join(dest, ".agents", "skills", "pentest-report", "references", "report-profiles.md")), true);
      assert.equal(existsSync(path.join(dest, ".dsh", "skills", "pentest-report")), false);
    }
  } finally {
    rmSync(dest, { recursive: true, force: true });
  }
}

const mixedCategory = status([
  "install", "--target", "codex", "--dest", ownTmp("mixed-category"),
  "--category", "external,cybersecurity", "--dry-run",
]);
assert.notEqual(mixedCategory.status, 0);
assert.match(mixedCategory.stderr, /asset categories cannot be mixed with output categories/);

// ---- `all` selects the whole set, so it may not be combined ----------------------------
// Both selectors validate sibling arguments before expanding `all` or `everything`, so combining
// them with another target/category or a typo fails with a non-zero exit instead of silently
// broadening the install.
const rejects = (flag, value, sibling) => {
  const result = status(["install", "--target", flag === "--target" ? value : "codex", "--dest", ownTmp("all-combo"), ...(flag === "--category" ? ["--category", value] : []), "--dry-run"]);
  assert.notEqual(result.status, 0, `${flag} ${value} is rejected rather than silently broadened: ${result.stdout}`);
  assert.match(result.stderr, new RegExp(`${flag} all cannot be combined with ${sibling}`), `${flag} ${value} names the conflicting sibling: ${result.stderr}`);
};
rejects("--target", "all,codex", "codex");
// A typo next to `all` must surface as an error, not vanish behind it.
rejects("--target", "all,codx", "codx");
// `everything` stands alone for the same reason.
for (const [value, sibling] of [["everything,development", "development"], ["everything,external", "external"], ["everything,developmnet", "developmnet"]]) {
  const result = status(["install", "--target", "codex", "--dest", ownTmp("everything-combo"), "--category", value, "--dry-run"]);
  assert.notEqual(result.status, 0, `--category ${value} is rejected: ${result.stdout}`);
  assert.match(result.stderr, new RegExp(`--category everything cannot be combined with ${sibling}`), result.stderr);
}
const everythingService = status(["install", "--target", "codex", "--dest", ownTmp("everything-service"), "--category", "everything", "--service", "rea", "--dry-run"]);
assert.notEqual(everythingService.status, 0, everythingService.stdout);
assert.match(everythingService.stderr, /--category everything cannot be combined with --service; run the service install separately/);
// A list option given only empty values names nothing. Read as the option left out, `--category ""`
// was the general install, which removes the opt-in categories installed earlier.
for (const [flag, value, extra = []] of [
  ["--category", ""], ["--category", ","], ["--categories", " , "], ["--target", ""], ["--runtime", ","], ["--service", "", ["--category", "mcps"]],
]) {
  const result = status(["install", ...(flag === "--target" ? [] : ["--target", "codex"]), "--dest", ownTmp("empty-selector"), flag, value, ...extra, "--dry-run"]);
  assert.equal(result.status, 1, `${flag} ${JSON.stringify(value)} is rejected: ${result.stdout}`);
  assert.ok(result.stderr.includes(`ERROR: ${flag} ${JSON.stringify(value)} names no value; pass one or more comma-separated values`), result.stderr);
  assert.doesNotMatch(result.stdout, /^target: /m, "nothing is planned");
}
// `--category all` was the general sync under a name that read like the full profile. It is retired
// on both spellings, with or without siblings, and fails before anything is planned.
for (const value of ["all", "all,development", "all,developmnet"]) {
  const retired = status(["install", "--target", "codex", "--dest", ownTmp("all-retired"), "--category", value, "--dry-run"]);
  assert.equal(retired.status, 1, `--category ${value} is rejected: ${retired.stdout}`);
  assert.match(retired.stderr, /--category all is retired; omit --category for the general baseline, which removes managed opt-in assets, or use --category everything for the baseline plus external and every asset category/);
  assert.doesNotMatch(retired.stdout, /^target: /m, "nothing is planned");
}

const kiroDevelopmentPlan = dryRun("kiro", ["--category", "development"]);
planHas(kiroDevelopmentPlan, [
  /\.kiro\/skills\/dev-feature\/SKILL\.md <- skills\/dev-feature\/SKILL\.md/,
  /\.kiro\/skills\/ops-nuke\/SKILL\.md <- commands\/ops-nuke\.md/,
  /\.kiro\/agents\/explorer\.md <- subagents\/explorer\.md/,
], "kiro development");
const kiroPlan = dryRun("kiro");
planHas(kiroPlan, [
  /\.kiro\/settings\/mcp\.json MCP \+= grimoire, synapse/,
], "kiro");

for (const retired of ["gemini-cli", "windsurf", "openhands"]) {
  const retiredPlan = status(["install", "--target", retired, "--dest", ownTmp(retired), "--dry-run"]);
  assert.notEqual(retiredPlan.status, 0);
  assert.match(`${retiredPlan.stdout}${retiredPlan.stderr}`, new RegExp(`unsupported install target: ${retired}`));
}

for (const [target, patterns] of [
  ["claude-code", [/\.claude\/skills\/dev-feature\/SKILL\.md <- skills\/dev-feature\/SKILL\.md/, /\.claude\/agents\/explorer\.md <- subagents\/explorer\.md/]],
  ["cursor", [/\.cursor\/skills\/dev-feature\/SKILL\.md <- skills\/dev-feature\/SKILL\.md/, /\.cursor\/skills\/ops-nuke\/SKILL\.md <- commands\/ops-nuke\.md/, /\.cursor\/agents\/explorer\.md <- subagents\/explorer\.md/]],
  ["droid", [/\.agents\/skills\/dev-feature\/SKILL\.md <- skills\/dev-feature\/SKILL\.md/, /\.agents\/skills\/ops-nuke\/SKILL\.md <- commands\/ops-nuke\.md/]],
  ["codex", [/\.agents\/skills\/dev-feature\/SKILL\.md <- skills\/dev-feature\/SKILL\.md/]],
  ["antigravity-cli", [/antigravity-cli\/plugins\/agent-surface\/skills\/dev-feature\/SKILL\.md <- skills\/dev-feature\/SKILL\.md/]],
  ["copilot", [/\.github\/skills\/dev-feature\/SKILL\.md <- skills\/dev-feature\/SKILL\.md/, /\.github\/agents\/explorer\.agent\.md <- subagents\/explorer\.md/]],
  ["goose", [/\.agents\/skills\/ship-commit\/SKILL\.md <- commands\/ship-commit\.md/]],
]) {
  planHas(dryRun(target, ["--category", "development"]), patterns, `${target} development`);
}
planHas(dryRun("grok-build"), [/\.grok\/config\.toml MCP \+= grimoire, synapse/], "grok-build default");
planHas(dryRun("grok-build", ["--category", "development"]), [/\.grok\/agents\/explorer\.md <- subagents\/explorer\.md/, /\.grok\/agents\/worker\.md <- subagents\/worker\.md/], "grok-build development");

// Goose user-scope: commands and skills share Agent Skills; recipes are not emitted.
// SUBSTITUTE_JUSTIFICATION
// - substitute: gooseHome temporary HOME
// - replaces: the operator's real user-scope Goose and Agent Skills directories
// - necessity: the assertion requires a user-scope install and must not write hundreds of files into the operator profile
// - real-option: the production installer and filesystem are exercised against a disposable real directory; using the operator HOME is destructive
// - proof-limit: proves path selection and install behavior, not Goose runtime discovery
// - real-proof: tests/suites/install-live.test.mjs plus a credentialed Goose task-shaped run
const gooseHome = mkdtempSync(path.join(os.tmpdir(), "agent-surface-goose-home-"));
writeFirstPartyLaunchers(gooseHome);
try {
  const gooseUserPlan = run(
    ["install", "--target", "goose", "--scope", "user", "--allow-scope-root", "--dry-run"],
    { env: { ...process.env, HOME: gooseHome } },
  );
  assert.match(gooseUserPlan, /\.config\/goose\/config\.yaml MCP/);
  assert.doesNotMatch(gooseUserPlan, /recipes\//);
  assert.doesNotMatch(gooseUserPlan, /\.agents\/skills\/ops-server\/SKILL\.md/);
} finally {
  rmSync(gooseHome, { recursive: true, force: true });
}

// --category mcps across all targets must succeed; non-MCP hosts report non-applicable.
{
  const mcpsAllHome = ownTmp("mcps-all-home");
  writeFirstPartyLaunchers(mcpsAllHome);
  const mcpsAllPlan = run(["install", "--target", "all", "--scope", "user", "--allow-scope-root", "--category", "mcps", "--dry-run"], {
    env: { ...process.env, HOME: mcpsAllHome },
  });
  assert.match(mcpsAllPlan, /MCP \+= grimoire, synapse/);
}
// A category no selected target can apply fails: DSH wires no MCP. Pi does.
const dshStatus = status(["install", "--target", "dsh", "--scope", "user", "--allow-scope-root", "--category", "mcps", "--dry-run"]);
assert.notEqual(dshStatus.status, 0);
const piMcpPlan = run(["install", "--target", "pi", "--scope", "user", "--allow-scope-root", "--category", "mcps", "--dry-run"], {
  env: { ...process.env, HOME: ownTmp("mcps-all-home") },
});
assert.match(piMcpPlan, /\.pi\/agent\/mcp\.json MCP \+= grimoire, synapse/);

// Codex keeps manual workflows non-implicit in the shared Agent Skills root.
// Other targets may own the same compatibility file, but Codex must not create
// a second discoverable copy under its private skill root.
const sharedRootHome = ownTmp("shared-root-home");
rmSync(sharedRootHome, { recursive: true, force: true });
const sharedManualRel = path.join(".agents", "skills", "ops-nuke", "SKILL.md");
const sharedManualPath = path.join(sharedRootHome, sharedManualRel);
mkdirSync(path.dirname(sharedManualPath), { recursive: true });
writeFileSync(sharedManualPath, "old shared command\n");
mkdirSync(path.join(sharedRootHome, ".agent-surface"), { recursive: true });
writeFileSync(
  path.join(sharedRootHome, ".agent-surface", "zed-manifest.json"),
  `${JSON.stringify({
    target: "zed",
    scope: "user",
    managed: [{ target: "zed", output: sharedManualRel, version: "test" }],
  }, null, 2)}\n`,
);
run(["install", "--target", "codex,zed", "--scope", "user", "--allow-scope-root", "--category", "development"], {
  env: { ...process.env, HOME: sharedRootHome },
});
assert.match(readFileSync(sharedManualPath, "utf8"), /^disable-model-invocation: true$/m);
assert.match(
  readFileSync(path.join(sharedRootHome, ".agents", "skills", "ops-nuke", "agents", "openai.yaml"), "utf8"),
  /^  allow_implicit_invocation: false$/m,
);
assert.equal(existsSync(path.join(sharedRootHome, ".codex", "skills", "ops-nuke", "SKILL.md")), false);
assert.equal(existsSync(path.join(sharedRootHome, ".agents", "skills", "dev-feature", "SKILL.md")), true);
rmSync(sharedRootHome, { recursive: true, force: true });

// SUBSTITUTE_JUSTIFICATION
// - substitute: historical managed files and manifest in a disposable install root
// - replaces: an installation made before a canonical or external skill was removed
// - necessity: removed source files no longer exist, so their prior owned state must be seeded
// - real-option: the real installer and filesystem are exercised; mutating shared source/submodule state would disturb user work
// - proof-limit: does not prove a particular host discovers the installed skill
// - real-proof: BLOCKED until an optional pack publishes a revision that removes a skill; rerun against that revision pair
// Strict-sync: prune managed skills that are no longer generated.
const syncDest = ownTmp("strict-sync");
rmSync(syncDest, { recursive: true, force: true });
const ghostRel = path.join(".factory", "skills", "ghost-descoped-skill", "SKILL.md");
const ghostPath = path.join(syncDest, ghostRel);
const retainedCanonicalRel = path.join(".factory", "skills", "retained-canonical-skill", "SKILL.md");
mkdirSync(path.dirname(ghostPath), { recursive: true });
writeFileSync(ghostPath, "---\nname: ghost-descoped-skill\ndescription: removed upstream\n---\nbody\n");
mkdirSync(path.dirname(path.join(syncDest, retainedCanonicalRel)), { recursive: true });
writeFileSync(path.join(syncDest, retainedCanonicalRel), "previously installed\n");
mkdirSync(path.join(syncDest, ".agent-surface"), { recursive: true });
writeFileSync(
  path.join(syncDest, ".agent-surface", "droid-manifest.json"),
  `${JSON.stringify({
    target: "droid",
    managed: [
      {
        target: "droid",
        source: "external/archify/archify/ghost-descoped-skill/SKILL.md",
        output: ghostRel,
        version: "test",
      },
      {
        target: "droid",
        source: "skills/retained-canonical-skill/SKILL.md",
        output: retainedCanonicalRel,
        version: "test",
      },
    ],
  }, null, 2)}\n`,
);
const syncPlan = run(["install", "--target", "droid", "--dest", syncDest, "--dry-run"]);
assert.match(syncPlan, /planned stale managed removals:/);
assert.match(syncPlan, /\.factory\/skills\/ghost-descoped-skill\/SKILL\.md/);
assert.doesNotMatch(syncPlan, /\.agents\/skills\/ctf-ai-ml\/SKILL\.md/);
const externalSyncPlan = run(["install", "--target", "droid", "--dest", syncDest, "--category", "external", "--dry-run"]);
assert.match(externalSyncPlan, /\.factory\/skills\/ghost-descoped-skill\/SKILL\.md/);
assert.doesNotMatch(externalSyncPlan, /\.factory\/skills\/retained-canonical-skill\/SKILL\.md/);
run(["install", "--target", "droid", "--dest", syncDest, "--category", "external"]);
assert.equal(existsSync(ghostPath), false);
assert.equal(existsSync(path.join(syncDest, retainedCanonicalRel)), true);
assert.equal(existsSync(path.join(syncDest, ".agents", "skills", "archify", "SKILL.md")), true);
assert.doesNotMatch(
  run(["install", "--target", "droid", "--dest", syncDest, "--category", "external", "--dry-run"]),
  /\.factory\/skills\/ghost-descoped-skill\/SKILL\.md/,
);
rmSync(syncDest, { recursive: true, force: true });

// A pruned managed file removes the directories it leaves empty only beneath an asset root (targets.mjs
// ASSET_ROOT_FIELDS): `.claude/skills/ghost-only` goes with its single file while `.claude/skills` stays, a
// file that sits directly in the `.claude/agents` root empties that root, which stays, a directory outside
// every root stays, and so does a directory that still holds a user's file.
{
  const emptyDirsDest = ownTmp("prune-empty-dirs");
  rmSync(emptyDirsDest, { recursive: true, force: true });
  run(["install", "--target", "claude-code", "--dest", emptyDirsDest]);
  const manifestPath = path.join(emptyDirsDest, ".agent-surface", "claude-code-manifest.json");
  const manifest = JSON.parse(readFileSync(manifestPath, "utf8"));
  const agentsRoot = path.join(emptyDirsDest, ".claude", "agents");
  rmSync(agentsRoot, { recursive: true, force: true });
  manifest.managed = manifest.managed.filter((entry) => !/[\\/]agents[\\/]/.test(entry.output));
  const ghostAgent = path.join(".claude", "agents", "ghost-agent.md");
  const ghostNote = path.join(".claude", "notes", "ghost", "ghost.md");
  const ghostKept = path.join(".claude", "skills", "ghost-kept", "SKILL.md");
  const ghostOnly = path.join(".claude", "skills", "ghost-only", "SKILL.md");
  const ghostFiles = [ghostAgent, ghostNote, ghostKept, ghostOnly];
  for (const rel of ghostFiles) {
    mkdirSync(path.dirname(path.join(emptyDirsDest, rel)), { recursive: true });
    writeFileSync(path.join(emptyDirsDest, rel), "ghost\n");
    manifest.managed.push({ target: "claude-code", source: "rules/ghost.md", output: rel, version: "test" });
  }
  writeFileSync(path.join(emptyDirsDest, ghostKept.replace(/SKILL\.md$/, "notes.md")), "user notes\n");
  writeFileSync(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`);
  const pruned = run(["install", "--target", "claude-code", "--dest", emptyDirsDest]);
  assert.match(pruned, /removed stale: 4/);
  for (const rel of ghostFiles) assert.equal(existsSync(path.join(emptyDirsDest, rel)), false, `${rel} is pruned`);
  assert.equal(existsSync(path.join(emptyDirsDest, ".claude", "skills", "ghost-only")), false, "a directory the prune empties beneath an asset root is removed");
  assert.equal(existsSync(path.join(emptyDirsDest, ".claude", "skills")), true, "the skills asset root stays");
  assert.equal(existsSync(agentsRoot), true, "an asset root the prune empties stays");
  assert.deepEqual(readdirSync(agentsRoot), [], "the asset root stays empty");
  assert.equal(existsSync(path.join(emptyDirsDest, ".claude", "notes", "ghost")), true, "a directory outside every asset root stays");
  assert.deepEqual(readdirSync(path.join(emptyDirsDest, ".claude", "notes", "ghost")), [], "its pruned file leaves it empty and in place");
  assert.equal(readFileSync(path.join(emptyDirsDest, ghostKept.replace(/SKILL\.md$/, "notes.md")), "utf8"), "user notes\n", "a directory with entries is left alone");
  assert.equal(existsSync(path.join(emptyDirsDest, ".claude", "skills", "ghost-kept")), true);
  rmSync(emptyDirsDest, { recursive: true, force: true });
}

// A directory the install cannot remove is reported on stderr, and the install completes its other work.
if (process.platform !== "win32") {
  const lockedDest = ownTmp("prune-locked-parent");
  rmSync(lockedDest, { recursive: true, force: true });
  run(["install", "--target", "claude-code", "--dest", lockedDest]);
  const lockedManifestPath = path.join(lockedDest, ".agent-surface", "claude-code-manifest.json");
  const lockedManifest = JSON.parse(readFileSync(lockedManifestPath, "utf8"));
  const lockedRoot = path.join(lockedDest, ".claude", "skills");
  const lockedGhost = path.join(lockedRoot, "ghost-locked", "SKILL.md");
  mkdirSync(path.dirname(lockedGhost), { recursive: true });
  writeFileSync(lockedGhost, "ghost\n");
  lockedManifest.managed.push({ target: "claude-code", source: "rules/ghost.md", output: path.join(".claude", "skills", "ghost-locked", "SKILL.md"), version: "test" });
  writeFileSync(lockedManifestPath, `${JSON.stringify(lockedManifest, null, 2)}\n`);
  chmodSync(lockedRoot, 0o555);
  try {
    const locked = status(["install", "--target", "claude-code", "--dest", lockedDest]);
    assert.equal(locked.status, 0, locked.stderr);
    assert.match(locked.stdout, /removed stale: 1/);
    assert.match(locked.stderr, /ghost-locked/);
    assert.match(locked.stderr, /EACCES/);
    assert.equal(existsSync(lockedGhost), false);
    const afterLocked = JSON.parse(readFileSync(lockedManifestPath, "utf8"));
    assert.equal(afterLocked.managed.some((entry) => entry.output.includes("ghost-locked")), false, "the manifest is written without the pruned file");
  } finally {
    chmodSync(lockedRoot, 0o755);
  }
  rmSync(lockedDest, { recursive: true, force: true });
}

// SUBSTITUTE_JUSTIFICATION
// - substitute: a manifest and files left by an install made before Droid's skills moved roots
// - replaces: a real earlier agent-surface release writing Droid skills under .factory/skills
// - necessity: the current source can no longer produce the old layout, so its owned state is seeded
// - real-option: the real installer, manifest and filesystem run unchanged
// - proof-limit: does not show Droid itself loading one copy; `droid doctor` reporting no duplicates does
// - real-proof: install for droid and a .agents/skills host into one HOME, then run `droid doctor`
// Droid reads .agents/skills beside .factory/skills, so a skill an earlier install wrote under
// .factory/skills must move to the shared root and leave no second copy, while a skill the user put
// there is not agent-surface's to touch. The old entries carry no category, as manifests did before
// categories existed, and the install is category-filtered: ordinary stale pruning would keep them,
// so only the relocation retires the copy Droid would otherwise load twice.
const relocateDest = mkdtempSync(path.join(os.tmpdir(), "agent-surface-droid-relocate-"));
const oldSkillRel = path.join(".factory", "skills", "dev-feature", "SKILL.md");
const oldReferenceRel = path.join(".factory", "skills", "dev-feature", "references", "stale-companion.md");
const userSkillRel = path.join(".factory", "skills", "my-own-skill", "SKILL.md");
for (const [rel, body] of [[oldSkillRel, "old copy\n"], [oldReferenceRel, "old companion\n"], [userSkillRel, "---\nname: my-own-skill\ndescription: mine\n---\nbody\n"]]) {
  mkdirSync(path.dirname(path.join(relocateDest, rel)), { recursive: true });
  writeFileSync(path.join(relocateDest, rel), body);
}
mkdirSync(path.join(relocateDest, ".agent-surface"), { recursive: true });
writeFileSync(path.join(relocateDest, ".agent-surface", "droid-manifest.json"), `${JSON.stringify({
  target: "droid",
  managed: [
    { target: "droid", source: "skills/dev-feature/SKILL.md", output: oldSkillRel, version: "test" },
    { target: "droid", source: "skills/dev-feature/references/stale-companion.md", output: oldReferenceRel, version: "test" },
  ],
}, null, 2)}\n`);
run(["install", "--target", "droid", "--dest", relocateDest, "--category", "development"]);
assert.equal(existsSync(path.join(relocateDest, ".agents", "skills", "dev-feature", "SKILL.md")), true, "the skill is written under the shared root");
assert.equal(existsSync(path.join(relocateDest, oldSkillRel)), false, "the owned .factory/skills copy is retired, so Droid loads one");
assert.equal(existsSync(path.join(relocateDest, oldReferenceRel)), true, "an uncategorized companion with no successor is outside a category-filtered sync, as before");
assert.equal(readFileSync(path.join(relocateDest, userSkillRel), "utf8").includes("name: my-own-skill"), true, "a skill the user placed is left alone");
const relocatedManifest = JSON.parse(readFileSync(path.join(relocateDest, ".agent-surface", "droid-manifest.json"), "utf8"));
assert.equal(relocatedManifest.managed.some((item) => item.output === oldSkillRel), false, "the manifest no longer claims the relocated copy");
rmSync(relocateDest, { recursive: true, force: true });

/*
SUBSTITUTE_JUSTIFICATION
- substitute: a disposable Qwen user root with previously owned categorized MCP ids
- replaces: the operator's live Qwen skills, MCP config, and install manifest
- necessity: category resync must exercise removal and preservation without changing the operator profile or source registry
- real-option: the production installer, source packs, config merger, and filesystem are used; only prior owned state is controlled
- proof-limit: proves sequential install state, not Qwen runtime MCP invocation
- real-proof: the completed user-scope distribution plus native runtime MCP inventory
*/
{
  const dest = mkdtempSync(path.join(os.tmpdir(), "agent-surface-category-sequence-"));
  try {
    const generalSkill = path.join(dest, ".qwen", "skills", "ops-docs", "SKILL.md");
    const externalSkill = path.join(dest, ".qwen", "skills", "archify", "SKILL.md");
    const developmentSkill = path.join(dest, ".qwen", "skills", "dev-feature", "SKILL.md");
    const settingsPath = path.join(dest, ".qwen", "settings.json");
    const manifestPath = path.join(dest, ".agent-surface", "qwen-code-manifest.json");
    run(["install", "--target", "qwen-code", "--scope", "user", "--dest", dest]);
    run(["install", "--target", "qwen-code", "--scope", "user", "--dest", dest, "--category", "external"]);
    run(["install", "--target", "qwen-code", "--scope", "user", "--dest", dest, "--category", "cybersecurity"]);
    assert.equal(existsSync(generalSkill), true);
    assert.equal(existsSync(externalSkill), true);
    assert.equal(Object.hasOwn(JSON.parse(readFileSync(settingsPath, "utf8")).mcpServers, "fenjing"), true);
    assert.equal(existsSync(developmentSkill), false);

    const settings = JSON.parse(readFileSync(settingsPath, "utf8"));
    settings.mcpServers["old-cyber"] = { command: "remove-me", args: [] };
    // Installs made while ida-pro-mcp was in the category wired it and recorded it as cybersecurity.
    settings.mcpServers["ida-pro-mcp"] = { command: "idalib-mcp", args: ["--stdio"] };
    writeFileSync(settingsPath, `${JSON.stringify(settings, null, 2)}\n`);
    const manifest = JSON.parse(readFileSync(manifestPath, "utf8"));
    const configEntry = manifest.config_entries.find((entry) => entry.path === ".qwen/settings.json");
    assert.deepEqual(configEntry.asset_categories, {
      fenjing: "cybersecurity",
      openosint: "cybersecurity",
    });
    configEntry.ids.push("old-cyber", "ida-pro-mcp");
    configEntry.asset_categories["old-cyber"] = "cybersecurity";
    configEntry.asset_categories["ida-pro-mcp"] = "cybersecurity";
    writeFileSync(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`);

    run(["install", "--target", "qwen-code", "--scope", "user", "--dest", dest, "--category", "cybersecurity"]);
    const resynced = JSON.parse(readFileSync(settingsPath, "utf8")).mcpServers;
    assert.equal(Object.hasOwn(resynced, "old-cyber"), false);
    assert.equal(Object.hasOwn(resynced, "ida-pro-mcp"), false, "the next cybersecurity install removes the ida-pro-mcp entry an earlier one wired");
    run(["install", "--target", "qwen-code", "--scope", "user", "--dest", dest, "--category", "mcps"]);
    const mcpServers = JSON.parse(readFileSync(settingsPath, "utf8")).mcpServers;
    assert.equal(Object.hasOwn(mcpServers, "fenjing"), true);
    assert.equal(Object.hasOwn(mcpServers, "openosint"), true);
    run(["install", "--target", "qwen-code", "--scope", "user", "--dest", dest, "--category", "external"]);
    assert.equal(existsSync(externalSkill), true);
  } finally {
    rmSync(dest, { recursive: true, force: true });
  }
}

// `--category everything` must match the sequenced full-distribution install from a clean root
// and remain a no-op on repeat runs. On an existing profile, single-pass `everything` preserves
// unrendered fields (such as Codex's `enabled = false`) while clearing stale transport keys
// (such as `url`) and resetting renderer-owned keys (Kilo/OpenCode `enabled`, Goose `enabled`/`timeout`).
{
  const sequenced = mkdtempSync(path.join(os.tmpdir(), "agent-surface-everything-sequence-"));
  const single = mkdtempSync(path.join(os.tmpdir(), "agent-surface-everything-single-"));
  const installArgs = (dest, ...category) => ["install", "--target", "codex,kilo", "--scope", "user", "--dest", dest, ...category];
  const files = (dest) => readdirSync(dest, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => path.relative(dest, path.join(entry.parentPath, entry.name)))
    .sort();
  try {
    const plan = run([...installArgs(single, "--category", "everything"), "--dry-run"]);
    assert.match(plan, /^categories: everything$/m);
    assert.match(plan, /^mcp credentials:$/m);
    assert.match(plan, /openosint/);
    run(installArgs(sequenced));
    run(installArgs(sequenced, "--category", "external"));
    run(installArgs(sequenced, "--category", "development,cybersecurity,private"));
    run(installArgs(single, "--category", "everything"));
    assert.deepEqual(files(single), files(sequenced), "one run writes the paths the three-step sequence writes");
    // Every other file must match byte for byte. The merged host configs are the exception: each run
    // merges into the file the earlier steps left, so key order may differ and they compare parsed.
    // Manifests carry a run timestamp, so they compare without it.
    const parsedFiles = new Map([
      [path.join(".codex", "config.toml"), (text) => TOML.parse(text)],
      [path.join(".config", "kilo", "kilo.jsonc"), (text) => parseJsonc(text, "kilo")],
      ...["codex", "kilo"].map((target) => [path.join(".agent-surface", `${target}-manifest.json`), (text) => {
        const parsed = JSON.parse(text);
        delete parsed.generated_at;
        return parsed;
      }]),
    ]);
    for (const file of files(single)) {
      const left = readFileSync(path.join(single, file));
      const right = readFileSync(path.join(sequenced, file));
      const parse = parsedFiles.get(file);
      if (parse) assert.deepEqual(parse(left.toString("utf8")), parse(right.toString("utf8")), `${file} matches the sequence`);
      else assert.ok(left.equals(right), `${file} has the same bytes as the sequence`);
    }
    const mcpIds = (dest) => Object.keys(TOML.parse(readFileSync(path.join(dest, ".codex", "config.toml"), "utf8")).mcp_servers).sort();
    assert.deepEqual(mcpIds(single), ["chrome-devtools", "fenjing", "grimoire", "openosint", "synapse"]);
    assert.deepEqual(mcpIds(single), mcpIds(sequenced));
    const kilo = (dest) => parseJsonc(readFileSync(path.join(dest, ".config", "kilo", "kilo.jsonc"), "utf8"), "kilo");
    assert.deepEqual(kilo(single).instructions, kilo(sequenced).instructions);
    assert.deepEqual(Object.keys(kilo(single).mcp).sort(), Object.keys(kilo(sequenced).mcp).sort());
    assert.equal(existsSync(path.join(single, ".agents", "skills", "archify", "SKILL.md")), true, "external packs stay");

    const again = run(installArgs(sequenced, "--category", "everything"));
    for (const label of ["wrote", "removed stale"]) {
      const counts = [...again.matchAll(new RegExp(`^\\s+${label}: (\\d+)$`, "gm"))].map((match) => match[1]);
      assert.deepEqual(counts, ["0", "0"], `${label} is 0 on both targets: ${again}`);
    }

    run(installArgs(single));
    assert.equal(existsSync(path.join(single, ".agents", "skills", "archify", "SKILL.md")), false, "a general sync after everything still resets");
    assert.equal(existsSync(path.join(single, ".agents", "skills", "dev-feature", "SKILL.md")), false);
  } finally {
    rmSync(sequenced, { recursive: true, force: true });
    rmSync(single, { recursive: true, force: true });
  }
}

// A route that is off by default (Kimi Code's config.toml) wires
// no service at all (`includeServices: false`), so the full profile must leave it exactly as the
// sequence does while the enabled routes beside it get the same servers.
{
  const sequenced = mkdtempSync(path.join(os.tmpdir(), "agent-surface-everything-disabled-sequence-"));
  const single = mkdtempSync(path.join(os.tmpdir(), "agent-surface-everything-disabled-single-"));
  const installArgs = (dest, ...category) => ["install", "--target", "kimi-code,kiro", "--scope", "user", "--dest", dest, ...category];
  const read = (dest, file) => readFileSync(path.join(dest, file), "utf8");
  const mcpIds = (dest, file) => Object.keys(parseJsonc(read(dest, file), file).mcpServers).sort();
  try {
    run(installArgs(sequenced));
    run(installArgs(sequenced, "--category", "external"));
    run(installArgs(sequenced, "--category", "development,cybersecurity,private"));
    run(installArgs(single, "--category", "everything"));
    for (const file of [path.join(".kiro", "settings", "mcp.json"), "mcp.json"]) {
      assert.deepEqual(mcpIds(single, file), ["chrome-devtools", "fenjing", "grimoire", "openosint", "synapse"], file);
      assert.deepEqual(mcpIds(single, file), mcpIds(sequenced, file), file);
    }
    assert.equal(read(single, "config.toml"), read(sequenced, "config.toml"), "config.toml matches the sequence");
    assert.doesNotMatch(read(single, "config.toml"), /mcp_servers/, "a route that wires no service stays without one");
  } finally {
    rmSync(sequenced, { recursive: true, force: true });
    rmSync(single, { recursive: true, force: true });
  }
}

// Kilo's config merge prints its own plan lines. A resync that removes an MCP server it recorded
// must say so, as the other hosts' plans do, instead of calling the config unchanged.
{
  const dest = mkdtempSync(path.join(os.tmpdir(), "agent-surface-kilo-prune-"));
  try {
    const configPath = path.join(dest, ".config", "kilo", "kilo.jsonc");
    const manifestPath = path.join(dest, ".agent-surface", "kilo-manifest.json");
    const resync = ["install", "--target", "kilo", "--scope", "user", "--dest", dest, "--category", "cybersecurity"];
    run(resync);
    const config = parseJsonc(readFileSync(configPath, "utf8"));
    config.mcp["old-cyber"] = { type: "local", command: ["remove-me"] };
    writeFileSync(configPath, `${JSON.stringify(config, null, 2)}\n`);
    const manifest = JSON.parse(readFileSync(manifestPath, "utf8"));
    const configEntry = manifest.config_entries.find((entry) => entry.path === ".config/kilo/kilo.jsonc");
    configEntry.ids.push("old-cyber");
    configEntry.asset_categories["old-cyber"] = "cybersecurity";
    writeFileSync(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`);

    const plan = run([...resync, "--dry-run"]);
    assert.match(plan, /^ {2}\.config\/kilo\/kilo\.jsonc MCP -= old-cyber$/m, "the plan names the server the resync removes");
    assert.doesNotMatch(plan, /kilo\.jsonc config unchanged/, "a plan that removes a server does not call the config unchanged");
    run(resync);
    assert.equal(Object.hasOwn(parseJsonc(readFileSync(configPath, "utf8")).mcp, "old-cyber"), false, "the resync removes it");
  } finally {
    rmSync(dest, { recursive: true, force: true });
  }
}

const liveDest = ownTmp("live");
rmSync(liveDest, { recursive: true, force: true });
const liveInstall = run(["install", "--target", "cline", "--dest", liveDest]);
assert.match(liveInstall, /^installed:$/m);
assert.match(readFileSync(path.join(liveDest, ".cline", "skills", "ops-docs", "SKILL.md"), "utf8"), /^---\nname: ops-docs\n/);
assert.equal(existsSync(path.join(liveDest, ".cline", "skills", "dev-feature", "SKILL.md")), false);
assert.equal(existsSync(path.join(liveDest, ".cline", "agents", "explorer.yaml")), false);
assert.match(readFileSync(path.join(liveDest, ".clineignore"), "utf8"), /agent-surface canonical AI-tool ignore baseline/);
const liveManifest = JSON.parse(readFileSync(path.join(liveDest, ".agent-surface", "cline-manifest.json"), "utf8"));
assert.equal(liveManifest.target, "cline");
const clineWrote = liveInstall.match(/^  wrote: (\d+)$/m);
assert.ok(clineWrote);
assert.equal(Number(clineWrote[1]), liveManifest.managed.length);
assert.equal(Object.hasOwn(liveManifest.managed[0], "managed_by"), false);
assert.equal(Object.hasOwn(liveManifest.managed[0], "sha256"), false);
// The plan counts what it would do and lists only what changes; an unchanged file is a count.
{
  const planCountsOf = (text) => Object.fromEntries([...text.matchAll(/^counts: (.+)$/gm)][0][1].split(", ").map((part) => {
    const match = part.match(/^(.+) (\d+)$/);
    return [match[1], Number(match[2])];
  }));
  const replan = run(["install", "--target", "cline", "--dest", liveDest, "--dry-run"]);
  assert.match(replan, new RegExp(`^  unchanged: ${liveManifest.managed.length} \\(not listed\\)$`, "m"));
  assert.doesNotMatch(replan, /^  \S+ <- /m, "a fully installed root plans no write lines");
  assert.deepEqual(planCountsOf(replan), { write: 0, "permission changes": 0, unchanged: liveManifest.managed.length, remove: 0, "already gone": 0, retain: 0, "config merges": 0, blocked: 0 });
  assert.equal(replan.match(/^plan total:/gm), null, "one plan prints no total");

  const edited = path.join(liveDest, ".cline", "skills", "ops-docs", "SKILL.md");
  const original = readFileSync(edited, "utf8");
  writeFileSync(edited, `${original}\nlocal edit\n`);
  try {
    const dirty = run(["install", "--target", "cline", "--dest", liveDest, "--dry-run"]);
    assert.deepEqual([...dirty.matchAll(/^  (\S+) <- /gm)].map((match) => match[1]), [path.join(".cline", "skills", "ops-docs", "SKILL.md")]);
    assert.equal(planCountsOf(dirty).write, 1);
    assert.match(dirty, new RegExp(`^  unchanged: ${liveManifest.managed.length - 1} \\(not listed\\)$`, "m"));
  } finally {
    writeFileSync(edited, original);
  }

  const pair = run(["install", "--target", "cline,kilo", "--scope", "user", "--dest", ownTmp("plan-total"), "--dry-run"]);
  const perTarget = [...pair.matchAll(/^counts: (.+)$/gm)].map((match) => match[1]);
  assert.equal(perTarget.length, 2);
  const summed = {};
  for (const line of perTarget) {
    for (const part of line.split(", ")) {
      const [, label, count] = part.match(/^(.+) (\d+)$/);
      summed[label] = (summed[label] ?? 0) + Number(count);
    }
  }
  const total = pair.match(/^plan total: (.+)$/m);
  assert.ok(total, pair);
  assert.equal(total[1], Object.entries(summed).map(([label, count]) => `${label} ${count}`).join(", "));
}

run(["install", "--target", "cline", "--dest", liveDest, "--category", "development"]);
assert.match(readFileSync(path.join(liveDest, ".cline", "skills", "dev-feature", "SKILL.md"), "utf8"), /^---\nname: dev-feature\n/);
assert.match(readFileSync(path.join(liveDest, ".cline", "skills", "ship-commit", "SKILL.md"), "utf8"), /^# ship-commit$/m);
assert.match(readFileSync(path.join(liveDest, ".cline", "agents", "explorer.yaml"), "utf8"), /^---\nname: explorer\n/);
rmSync(liveDest, { recursive: true, force: true });

const kimiCodeDest = ownTmp("kimi-code-live");
rmSync(kimiCodeDest, { recursive: true, force: true });
mkdirSync(kimiCodeDest, { recursive: true });
writeFileSync(
  path.join(kimiCodeDest, "config.toml"),
  'default_permission_mode = "manual"\ntelemetry = false\n\n[providers.local]\nmodel = "keep-me"\n',
);
writeFileSync(
  path.join(kimiCodeDest, "mcp.json"),
  `${JSON.stringify({ mcpServers: { existing: { command: "keep-existing", args: ["--ok"] } } }, null, 2)}\n`,
);
run(["install", "--target", "kimi-code", "--scope", "user", "--dest", kimiCodeDest]);
const kimiCodeConfig = readFileSync(path.join(kimiCodeDest, "config.toml"), "utf8");
assert.match(kimiCodeConfig, /^default_permission_mode = "manual"$/m, "the user's permission mode is kept");
assert.match(kimiCodeConfig, /^merge_all_available_skills = true$/m);
assert.match(kimiCodeConfig, /^telemetry = false$/m);
assert.match(kimiCodeConfig, /^\[providers\.local\]$/m);
assert.match(kimiCodeConfig, /^model = "keep-me"$/m);
const kimiCodeMcp = JSON.parse(readFileSync(path.join(kimiCodeDest, "mcp.json"), "utf8"));
assert.equal(kimiCodeMcp.mcpServers.existing.command, "keep-existing");
assert.equal(kimiCodeMcp.mcpServers.synapse.command, path.join(os.homedir(), ".local", "bin", "synapse-bridge"));
assert.equal(Object.hasOwn(kimiCodeMcp.mcpServers.synapse, "type"), false);
assert.equal(existsSync(path.join(kimiCodeDest, "skills", "dev-feature", "SKILL.md")), false);
run(["install", "--target", "kimi-code", "--scope", "user", "--dest", kimiCodeDest, "--category", "development"]);
assert.match(
  readFileSync(path.join(kimiCodeDest, "skills", "dev-feature", "SKILL.md"), "utf8"),
  /^---\nname: dev-feature\n/,
);
assert.doesNotMatch(readFileSync(path.join(kimiCodeDest, "skills", "dev-feature", "SKILL.md"), "utf8"), /disableModelInvocation/);
assert.match(readFileSync(path.join(kimiCodeDest, "skills", "ops-nuke", "SKILL.md"), "utf8"), /^disableModelInvocation: true$/m);
const kimiCodeMcpOnlyPlan = run([
  "install", "--target", "kimi-code", "--scope", "user", "--dest", kimiCodeDest, "--category", "mcps", "--dry-run",
]);
assert.doesNotMatch(kimiCodeMcpOnlyPlan, /merge_all_available_skills :=/);
rmSync(kimiCodeDest, { recursive: true, force: true });

// An existing file no manifest in the install root claims is an operator's file: the install
// refuses before writing anything instead of overwriting it.
const unmanagedDest = ownTmp("unmanaged");
rmSync(unmanagedDest, { recursive: true, force: true });
mkdirSync(path.join(unmanagedDest, ".cline", "skills", "ops-nuke"), { recursive: true });
writeFileSync(path.join(unmanagedDest, ".cline", "skills", "ops-nuke", "SKILL.md"), "local workflow\n");
const unownedInstall = status(["install", "--target", "cline", "--dest", unmanagedDest, "--category", "development"]);
assert.equal(unownedInstall.status, 1, unownedInstall.stdout);
assert.match(unownedInstall.stdout, /UNOWNED_DESTINATION: \.cline[\\/]skills[\\/]ops-nuke[\\/]SKILL\.md /);
assert.equal(readFileSync(path.join(unmanagedDest, ".cline", "skills", "ops-nuke", "SKILL.md"), "utf8"), "local workflow\n");
assert.equal(existsSync(path.join(unmanagedDest, ".agent-surface", "cline-manifest.json")), false);
rmSync(unmanagedDest, { recursive: true, force: true });

const liveStaleDest = ownTmp("live-stale");
rmSync(liveStaleDest, { recursive: true, force: true });
run(["install", "--target", "cline", "--dest", liveStaleDest]);
const liveStaleFile = path.join(liveStaleDest, ".clinerules", "workflows", "removed.md");
mkdirSync(path.dirname(liveStaleFile), { recursive: true });
writeFileSync(liveStaleFile, "user edited stale workflow\n");
const liveStaleManifestPath = path.join(liveStaleDest, ".agent-surface", "cline-manifest.json");
const liveStaleManifest = JSON.parse(readFileSync(liveStaleManifestPath, "utf8"));
liveStaleManifest.managed.push({
  target: "cline",
  scope: "project",
  source: "commands/removed.md",
  output: ".clinerules/workflows/removed.md",
  version: "0.1.0",
});
writeFileSync(liveStaleManifestPath, `${JSON.stringify(liveStaleManifest, null, 2)}\n`);
assert.match(run(["install", "--target", "cline", "--dest", liveStaleDest, "--dry-run"]), /^counts: .*, remove 1, already gone 0, /m);
const liveStaleInstall = run(["install", "--target", "cline", "--dest", liveStaleDest]);
assert.match(liveStaleInstall, /removed stale: 1/);
assert.equal(existsSync(liveStaleFile), false);
assert.equal(existsSync(path.join(liveStaleDest, ".agent-surface", "backups")), false);
rmSync(liveStaleDest, { recursive: true, force: true });

const missingStaleDest = ownTmp("missing-stale");
rmSync(missingStaleDest, { recursive: true, force: true });
run(["install", "--target", "cline", "--dest", missingStaleDest]);
const missingStaleManifestPath = path.join(missingStaleDest, ".agent-surface", "cline-manifest.json");
const missingStaleManifest = JSON.parse(readFileSync(missingStaleManifestPath, "utf8"));
missingStaleManifest.managed.push({
  target: "cline",
  scope: "project",
  source: "commands/removed.md",
  output: ".clinerules/workflows/already-gone.md",
  version: "0.1.0",
});
writeFileSync(missingStaleManifestPath, `${JSON.stringify(missingStaleManifest, null, 2)}\n`);
// A removal whose file is already absent deletes nothing, so the plan counts it apart from removals.
const missingStalePlan = run(["install", "--target", "cline", "--dest", missingStaleDest, "--dry-run"]);
assert.match(missingStalePlan, /^counts: write 0, permission changes 0, unchanged \d+, remove 0, already gone 1, retain 0, config merges 0, blocked 0$/m);
assert.match(missingStalePlan, /^  \.clinerules[\\/]workflows[\\/]already-gone\.md$/m);
const missingStaleInstall = run(["install", "--target", "cline", "--dest", missingStaleDest]);
assert.match(missingStaleInstall, /^installed:$/m);
assert.match(missingStaleInstall, /removed stale: 0/);
rmSync(missingStaleDest, { recursive: true, force: true });

// Execute bits follow read bits and nothing else is touched, for both declared kinds of mode.
for (const [existing, declared, expected] of [
  [0o600, 0o755, 0o700], [0o644, 0o755, 0o755], [0o655, 0o755, 0o755], [0o700, 0o755, 0o700], [0o444, 0o755, 0o555],
  [0o600, 0o644, 0o600], [0o755, 0o644, 0o644], [0o555, 0o644, 0o444], [0o100644, 0o644, 0o644],
]) {
  assert.equal(reconcileExecuteBits(existing, declared), expected, `${existing.toString(8)} against ${declared.toString(8)}`);
}

// A helper whose declared mode is executable must stay executable where it is installed, and
// permission-only drift must be repaired (triggering Antigravity's re-import note). No shipped
// companion is executable, so one source file is temporarily made executable for this check.
if (process.platform !== "win32") {
  const companion = path.join(root, "commands", "ops-docs", "references", "sop.md");
  const companionMode = statSync(companion).mode;
  chmodSync(companion, 0o755);
  try {
    for (const [target, scope, relative] of [
      ["cline", "project", path.join(".cline", "skills", "ops-docs", "references", "sop.md")],
      ["antigravity-cli", "user", path.join("antigravity-cli", "plugins", "agent-surface", "skills", "ops-docs", "references", "sop.md")],
    ]) {
      const dest = ownTmp(`mode-drift-${target}`);
      rmSync(dest, { recursive: true, force: true });
      const args = ["install", "--target", target, "--scope", scope, "--dest", dest];
      withUmask(0o022, () => run(args));
      const installed = path.join(dest, relative);
      assert.equal(statSync(installed).mode & 0o777, 0o755, `${target} installs the companion executable`);
      // 0644 loses every execute bit; 0655 loses only the owner's, which still reads as executable to
      // an any-bit test while the owner's own run fails with EACCES. The bytes are right, so this is a
      // permission change, not a write, and the repaired mode keeps what read grants.
      for (const [drifted, repaired] of [[0o644, 0o755], [0o655, 0o755], [0o444, 0o555]]) {
        chmodSync(installed, drifted);
        const plan = run([...args, "--dry-run"]);
        assert.match(plan, /^counts: write 0, permission changes 1, unchanged \d+,/m, `${target} ${drifted.toString(8)}`);
        assert.ok(plan.includes(`  ${relative} permissions ${drifted.toString(8).padStart(4, "0")} -> ${repaired.toString(8).padStart(4, "0")} (bytes unchanged)`), `${target} lists the drifted companion`);
        const before = readFileSync(installed, "utf8");
        const apply = run(args);
        assert.match(apply, /^ {2}wrote: 0$/m, target);
        assert.match(apply, /^ {2}permission changes: 1$/m, target);
        assert.equal(statSync(installed).mode & 0o777, repaired, `${target} apply repairs the execute bits`);
        assert.equal(readFileSync(installed, "utf8"), before, `${target} keeps the bytes`);
        if (target === "antigravity-cli") assert.match(apply, /^NOTE: Antigravity runs its imported copy/m, "a permission-only change reaches the import too");
        assert.match(run([...args, "--dry-run"]), /^counts: write 0, permission changes 0, /m, `${target} is unchanged once repaired`);
      }
      rmSync(dest, { recursive: true, force: true });
    }
  } finally {
    chmodSync(companion, companionMode & 0o777);
  }
}

// The operator's umask decides the read and write bits of an installed file; only execute is the
// installer's. Under 077 a fresh executable companion is 0700, an identical reinstall changes
// nothing, and a drifted file is repaired from its own mode.
if (process.platform !== "win32") {
  const companion = path.join(root, "commands", "ops-docs", "references", "sop.md");
  const companionMode = statSync(companion).mode;
  chmodSync(companion, 0o755);
  const previousUmask = process.umask(0o077);
  try {
    const dest = ownTmp("umask-companion");
    rmSync(dest, { recursive: true, force: true });
    const args = ["install", "--target", "cline", "--dest", dest];
    const installed = path.join(dest, ".cline", "skills", "ops-docs", "references", "sop.md");
    run(args);
    assert.equal(statSync(installed).mode & 0o777, 0o700, "a new executable file follows the creation mask");
    const preview = run([...args, "--dry-run"]);
    assert.match(preview, /^counts: write 0, permission changes 0, /m);
    const reinstall = run(args);
    assert.match(reinstall, /^ {2}wrote: 0$/m);
    assert.match(reinstall, /^ {2}permission changes: 0$/m);
    assert.equal(statSync(installed).mode & 0o777, 0o700, "an unchanged file keeps its mode");
    rmSync(dest, { recursive: true, force: true });
  } finally {
    process.umask(previousUmask);
    chmodSync(companion, companionMode & 0o777);
  }
}

// Deleting and restoring an executable helper inside an existing directory under strict
// umasks (0177 / 0037) reconciles execute bits on first restore so the helper runs immediately and
// the second identical install stays a zero-change no-op.
if (process.platform !== "win32") {
  for (const [mask, expectedMode] of [[0o177, 0o700], [0o037, 0o750]]) {
    const dest = ownTmp(`umask-restore-${mask.toString(8)}`);
    rmSync(dest, { recursive: true, force: true });
    const args = ["install", "--target", "codex", "--category", "external", "--no-mcps", "--dest", dest];
    const binary = path.join(dest, ".agents", "skills", "archify", "bin", "archify.mjs");
    run(args);
    rmSync(binary);
    const previousUmask = process.umask(mask);
    try {
      const restored = run(args);
      assert.match(restored, /^ {2}permission changes: 0$/m, `umask ${mask.toString(8)}: initial restore does not separately count permission changes`);
      assert.equal(statSync(binary).mode & 0o777, expectedMode, `umask ${mask.toString(8)}: restored helper gets reconciled executable mode`);
      const help = execFileSync(binary, ["--help"], { encoding: "utf8" });
      assert.match(help, /archify/i, `umask ${mask.toString(8)}: restored helper executes immediately`);
      const repeat = run(args);
      assert.match(repeat, /^ {2}wrote: 0$/m);
      assert.match(repeat, /^ {2}permission changes: 0$/m, `umask ${mask.toString(8)}: repeat install reports zero permission drift`);
      assert.equal(statSync(binary).mode & 0o777, expectedMode);
    } finally {
      process.umask(previousUmask);
      rmSync(dest, { recursive: true, force: true });
    }
  }
}

// The repeat preview must match apply: env-shebang launchers are resolved in dry-run planning
// too, so an unchanged profile reports zero config merges.
{
  const launcherHome = ownTmp("repeat-preview-home");
  rmSync(launcherHome, { recursive: true, force: true });
  mkdirSync(path.join(launcherHome, ".local", "bin"), { recursive: true });
  mkdirSync(path.join(launcherHome, ".grimoire"), { recursive: true });
  writeFileSync(path.join(launcherHome, ".grimoire", "index.sqlite"), "");
  for (const launcher of ["synapse-bridge", "synapse-hook", "grimoire-server"]) {
    writeFileSync(path.join(launcherHome, ".local", "bin", launcher), "#!/usr/bin/env node\n", { mode: 0o755 });
  }
  const env = { ...process.env, HOME: launcherHome, USERPROFILE: launcherHome };
  const dest = path.join(launcherHome, "dest");
  const args = ["install", "--target", "codex", "--scope", "user", "--dest", dest];
  try {
    assert.match(run(args, { env }), /^ {2}config merges: 2$/m);
    const preview = run([...args, "--dry-run"], { env });
    assert.match(preview, /^counts: .*config merges 0, blocked 0$/m);
    assert.doesNotMatch(preview, /MCP \+=/);
    assert.match(run(args, { env }), /^ {2}config merges: 0$/m);
  } finally {
    rmSync(launcherHome, { recursive: true, force: true });
  }
}

// Headless without -y, the apply never runs a recipe: it wires from the current detection, and a
// REQUIRED gap makes it refuse (exit 1) and keep that service's config. The repeat preview must say
// the same. Each case builds a scratch HOME from real executables: the first-party launchers are
// env-shebang files, and uv is the real one with its tool directory and bin directory inside the
// scratch HOME, so nothing is written to any real ~/.local/bin.
if (process.platform !== "win32") {
  const launcherHome = (name) => {
    const home = ownTmp(name);
    rmSync(home, { recursive: true, force: true });
    const bin = path.join(home, ".local", "bin");
    mkdirSync(bin, { recursive: true });
    mkdirSync(path.join(home, ".grimoire"), { recursive: true });
    writeFileSync(path.join(home, ".grimoire", "index.sqlite"), "");
    for (const launcher of ["synapse-bridge", "synapse-hook", "grimoire-server"]) {
      writeFileSync(path.join(bin, launcher), "#!/usr/bin/env node\n", { mode: 0o755 });
    }
    return { home, bin };
  };
  const nodeDir = path.dirname(process.execPath);
  const installArgs = (home) => ["install", "--target", "codex", "--scope", "user", "--dest", path.join(home, "dest"), "--category", "cybersecurity"];
  const cleanPath = (...dirs) => [...dirs, nodeDir, "/usr/bin", "/bin"].join(path.delimiter);

  // REQUIRED gap: openosint-mcp is truly absent (and no uv on PATH to recipe it).
  const required = launcherHome("required-gap-home");
  try {
    const env = { ...process.env, HOME: required.home, USERPROFILE: required.home, PATH: cleanPath(required.bin) };
    const args = installArgs(required.home);
    const first = status(args, { env });
    assert.equal(first.status, 1, first.stdout);
    const preview = status([...args, "--dry-run"], { env });
    assert.equal(preview.status, 0, "a dry run reports the refusal without failing, as every dry run with missing prerequisites does");
    assert.match(preview.stdout, /openosint-mcp MISSING/);
    assert.match(preview.stdout, /^counts: .*config merges 0, blocked 0$/m, "the refused service's merge is not previewed");
    assert.doesNotMatch(preview.stdout, /MCP \+=.*openosint/);
    assert.match(preview.stdout, /^mcp prerequisites unmet: prerequisites missing; re-run with -y to install them/m);
    const apply = status(args, { env });
    assert.equal(apply.status, 1);
    assert.match(apply.stdout, /^mcp prerequisites unmet: prerequisites missing; re-run with -y to install them/m);
    assert.match(apply.stdout, /^ {2}config merges: 0$/m);
  } finally {
    rmSync(required.home, { recursive: true, force: true });
  }

  // REQUIRED gap (google-chrome): absent browser is reported unsatisfied by provisioningStatus
  // everywhere (both with a supported package manager and without one) and, when no global system
  // Chrome exists on the host, blocks chrome-devtools wiring while non-MCP development skills
  // still install. Dry-run exits 0 when a recipe exists and 1 when no platform recipe exists.
  {
    const registry = JSON.parse(readFileSync(path.join(root, "src", "registry", "optional-services.json"), "utf8")).services;
    const chromePrereq = registry["chrome-devtools"].provisioning.prerequisites.find((p) => p.id === "google-chrome");
    const missing = launcherHome("missing-chrome-home");
    try {
      const realGit = whichSync("git");
      const noMgrBin = path.join(missing.home, "no-mgr-bin");
      mkdirSync(noMgrBin, { recursive: true });
      symlinkSync(process.execPath, path.join(noMgrBin, "node"));
      writeFileSync(path.join(noMgrBin, "npx"), "#!/bin/sh\nexit 0\n", { mode: 0o755 });
      if (realGit) symlinkSync(realGit, path.join(noMgrBin, "git"));
      const noRecipePath = [missing.bin, noMgrBin].join(path.delimiter);
      const noRecipeEnv = { ...process.env, HOME: missing.home, USERPROFILE: missing.home, PATH: noRecipePath };

      const mgrCmd = chromePrereq.recipes?.[process.platform]?.[0]?.requires;
      assert.ok(mgrCmd, `expected a declared ${process.platform} package manager for google-chrome`);
      const withMgrBin = path.join(missing.home, "with-mgr-bin");
      mkdirSync(withMgrBin, { recursive: true });
      writeFileSync(path.join(withMgrBin, mgrCmd), "#!/bin/sh\nexit 0\n", { mode: 0o755 });
      const withRecipeEnv = {
        ...noRecipeEnv,
        PATH: [missing.bin, withMgrBin, noRecipePath].join(path.delimiter),
      };

      const [, chromeService] = (await selectedMcpServiceEntries(true, {
        mode: "install", scope: "project", optionalServices: new Set(["chrome-devtools"]),
      })).find(([id]) => id === "chrome-devtools");
      const syntheticUnavailable = {
        ...chromeService,
        provisioning: {
          ...chromeService.provisioning,
          prerequisites: chromeService.provisioning.prerequisites.map((p) => (
            p.id === "google-chrome" ? { ...p, detect: { command: "google-chrome", paths: [path.join(missing.home, "no-such-chrome")] } } : p
          )),
        },
      };
      const noRecipeStatus = provisioningStatus([["chrome-devtools", syntheticUnavailable]], { homedir: missing.home, env: noRecipeEnv });
      const noRecipeChrome = noRecipeStatus[0].prerequisites.find((p) => p.id === "google-chrome");
      assert.equal(noRecipeChrome.satisfied, false, "unavailable google-chrome without package manager is reported unsatisfied");
      assert.equal(noRecipeChrome.recipe, null, "no package manager yields null recipe");
      assert.deepEqual(
        unrecipedRequired(noRecipeStatus, process.platform),
        [{ service: "chrome-devtools", id: "google-chrome", platform: process.platform }],
        "missing required prerequisite without package manager is an unreciped blocker",
      );

      const withRecipeStatus = provisioningStatus([["chrome-devtools", syntheticUnavailable]], { homedir: missing.home, env: withRecipeEnv });
      const withRecipeChrome = withRecipeStatus[0].prerequisites.find((p) => p.id === "google-chrome");
      assert.equal(withRecipeChrome.satisfied, false, "unavailable google-chrome with package manager is reported unsatisfied");
      assert.ok(withRecipeChrome.recipe, "available package manager selects a recipe");
      assert.deepEqual(unrecipedRequired(withRecipeStatus, process.platform), [], "available package manager has zero unreciped blockers");

      const hasSystemChrome = chromePrereq.detect.paths
        .filter((candidate) => !candidate.startsWith("~"))
        .some((candidate) => existsSync(candidate));
      if (!hasSystemChrome) {
        // Case 1: package manager available -> dry-run exits 0, apply exits 1 while keeping dev skills.
        const withRecipeDest = path.join(missing.home, "proj-with-recipe");
        const withRecipeArgs = ["install", "--target", "qwen-code", "--dest", withRecipeDest, "--category", "development"];
        const previewWithRecipe = status([...withRecipeArgs, "--dry-run"], { env: withRecipeEnv });
        assert.equal(previewWithRecipe.status, 0, previewWithRecipe.stdout + previewWithRecipe.stderr);
        assert.match(previewWithRecipe.stdout, /google-chrome MISSING →/);
        assert.doesNotMatch(previewWithRecipe.stdout, /no supported package manager found/);
        assert.doesNotMatch(previewWithRecipe.stdout, /MCP \+=.*chrome-devtools/);
        assert.match(previewWithRecipe.stdout, /^mcp prerequisites unmet: prerequisites missing; re-run with -y to install them/m);

        const applyWithRecipe = status(withRecipeArgs, { env: withRecipeEnv });
        assert.equal(applyWithRecipe.status, 1, applyWithRecipe.stdout + applyWithRecipe.stderr);
        assert.match(applyWithRecipe.stdout, /^mcp prerequisites unmet: prerequisites missing; re-run with -y to install them/m);
        assert.ok(existsSync(path.join(withRecipeDest, ".qwen", "skills", "dev-feature", "SKILL.md")), "development skills still install when Chrome is missing (recipe available)");
        const settingsWithRecipe = path.join(withRecipeDest, ".qwen", "settings.json");
        if (existsSync(settingsWithRecipe)) {
          assert.equal(Object.hasOwn(JSON.parse(readFileSync(settingsWithRecipe, "utf8")).mcpServers ?? {}, "chrome-devtools"), false);
        }

        // Case 2: no package manager available -> both dry-run and apply exit 1 while keeping dev skills.
        const noRecipeDest = path.join(missing.home, "proj-no-recipe");
        const noRecipeArgs = ["install", "--target", "qwen-code", "--dest", noRecipeDest, "--category", "development"];
        const noRecipeRe = new RegExp(`^mcp prerequisites unmet: missing required prerequisites with no ${process.platform} recipe: chrome-devtools/google-chrome`, "m");
        const previewNoRecipe = status([...noRecipeArgs, "--dry-run"], { env: noRecipeEnv });
        assert.equal(previewNoRecipe.status, 1, previewNoRecipe.stdout + previewNoRecipe.stderr);
        assert.match(previewNoRecipe.stdout, /google-chrome MISSING → no supported package manager found/);
        assert.doesNotMatch(previewNoRecipe.stdout, /MCP \+=.*chrome-devtools/);
        assert.match(previewNoRecipe.stdout, noRecipeRe);

        const applyNoRecipe = status(noRecipeArgs, { env: noRecipeEnv });
        assert.equal(applyNoRecipe.status, 1, applyNoRecipe.stdout + applyNoRecipe.stderr);
        assert.match(applyNoRecipe.stdout, noRecipeRe);
        assert.ok(existsSync(path.join(noRecipeDest, ".qwen", "skills", "dev-feature", "SKILL.md")), "development skills still install when Chrome is missing (no recipe)");
        const settingsNoRecipe = path.join(noRecipeDest, ".qwen", "settings.json");
        if (existsSync(settingsNoRecipe)) {
          assert.equal(Object.hasOwn(JSON.parse(readFileSync(settingsNoRecipe, "utf8")).mcpServers ?? {}, "chrome-devtools"), false);
        }
      }
    } finally {
      rmSync(missing.home, { recursive: true, force: true });
    }
  }

  // OPTIONAL gap only. The suite stays offline, so the required-extras environment is not resolved
  // again: the provisioned openosint tool environment (README, CI) is found read-only through the
  // inherited `uv tool dir` and copied into the case's own UV_TOOL_DIR without the optional lookup
  // tools. The real uv and the real interpreter then run the detection; every uv state directory
  // lives inside the case home, so nothing is written outside it. Without that environment the case
  // reports it and does not run, like the credential-delivery case in mcp-credential-launch.
  const optionalTools = /^(holehe|sublist3r|sherlock)/i;
  // Resolved the way production resolves it: the registry's uv prerequisite, PATH command first and
  // then ~/.local/bin/uv, so a uv that only the home directory provides is found too.
  const uvPrerequisite = JSON.parse(readFileSync(path.join(root, "src", "registry", "optional-services.json"), "utf8"))
    .services.openosint.provisioning.prerequisites.find((item) => item.id === "uv");
  const uvDetected = detectPrerequisite(uvPrerequisite);
  const uvPath = uvDetected.satisfied ? uvDetected.resolvedPath : null;
  const inheritedTools = uvPath === null ? null : spawnSync(uvPath, ["tool", "dir"], { encoding: "utf8" }).stdout?.trim();
  const provisionedEnv = inheritedTools ? path.join(inheritedTools, "openosint") : null;
  const provisionedMcp = provisionedEnv ? path.join(provisionedEnv, "bin", "openosint-mcp") : null;
  if (provisionedMcp === null || !existsSync(provisionedMcp)) {
    console.log("install: the provisioned openosint environment is unavailable here; skipping the optional-gap preview case");
  } else {
    const optional = launcherHome("optional-gap-home");
    try {
      const toolDir = path.join(optional.home, "uv-tools");
      cpSync(provisionedEnv, path.join(toolDir, "openosint"), {
        recursive: true,
        verbatimSymlinks: true,
        filter: (source) => !optionalTools.test(path.basename(source)),
      });
      symlinkSync(path.join(toolDir, "openosint", "bin", "openosint-mcp"), path.join(optional.bin, "openosint-mcp"));
      const env = {
        ...process.env,
        HOME: optional.home,
        USERPROFILE: optional.home,
        UV_TOOL_DIR: toolDir,
        UV_TOOL_BIN_DIR: optional.bin,
        UV_CACHE_DIR: path.join(optional.home, "uv-cache"),
        UV_PYTHON_INSTALL_DIR: path.join(optional.home, "uv-python"),
        UV_OFFLINE: "1",
        XDG_DATA_HOME: path.join(optional.home, ".local", "share"),
        XDG_CACHE_HOME: path.join(optional.home, ".cache"),
        XDG_CONFIG_HOME: path.join(optional.home, ".config"),
        PATH: cleanPath(optional.bin, path.dirname(uvPath)),
      };
      const args = installArgs(optional.home);
      run(args, { env });
      const preview = run([...args, "--dry-run"], { env });
      assert.match(preview, /openosint-tools MISSING .*\(optional\)/, "the optional gap is what this case is about");
      assert.doesNotMatch(preview, /openosint-(mcp|extras) MISSING/);
      assert.match(preview, /^counts: .*config merges 0, blocked 0$/m);
      assert.doesNotMatch(preview, /MCP \+=/);
      assert.match(run(args, { env }), /^ {2}config merges: 0$/m);
    } finally {
      rmSync(optional.home, { recursive: true, force: true });
    }
  }
}

const scopeRootDest = ownTmp("scope-root");
rmSync(scopeRootDest, { recursive: true, force: true });
mkdirSync(scopeRootDest, { recursive: true });
const scopeRootInstall = run(["install", "--target", "cline", "--scope", "project", "--allow-scope-root"], { cwd: scopeRootDest });
assert.match(scopeRootInstall, /^root source: scope-derived root$/m);
assert.match(scopeRootInstall, /^installed:$/m);
assert.equal(existsSync(path.join(scopeRootDest, ".cline", "skills", "ops-docs", "SKILL.md")), true);
rmSync(scopeRootDest, { recursive: true, force: true });

const unsafeInstall = status(["install", "--target", "cline"]);
assert.notEqual(unsafeInstall.status, 0);
assert.match(unsafeInstall.stderr, /live install requires explicit --dest or --allow-scope-root/);

const invalidScope = status(["install", "--target", "cline", "--scope", "workspace", "--dry-run"]);
assert.notEqual(invalidScope.status, 0);
assert.match(invalidScope.stderr, /unsupported install scope/);

const userScopeHome = ownTmp("user-scope-home");
rmSync(userScopeHome, { recursive: true, force: true });
mkdirSync(userScopeHome, { recursive: true });
installClineExtension(userScopeHome);
writeFirstPartyLaunchers(userScopeHome);
// A desktop profile's Documents entry, which xdg-user-dir reads on Linux, so Cline's user paths below
// stay under ~/Documents on any host; os-routes covers a redirected folder.
mkdirSync(path.join(userScopeHome, ".config"), { recursive: true });
writeFileSync(path.join(userScopeHome, ".config", "user-dirs.dirs"), "XDG_DOCUMENTS_DIR=\"$HOME/Documents\"\n");
const userScopeEnv = { ...process.env, HOME: userScopeHome, XDG_CONFIG_HOME: path.join(userScopeHome, ".config") };
const clineUserScope = status(["install", "--target", "cline", "--scope", "user", "--dry-run"], { env: userScopeEnv });
assert.equal(clineUserScope.status, 0, `${clineUserScope.stdout}${clineUserScope.stderr}`);
assert.match(clineUserScope.stdout, /\.cline\/skills\/ops-docs\/SKILL\.md <- commands\/ops-docs\/SKILL\.md/);
assert.match(clineUserScope.stdout, /Documents\/Cline\/Rules\/agent-surface\.md <- rules\/\*\.md/);
assert.doesNotMatch(clineUserScope.stdout, /dev-feature|ops-nuke|agents\/explorer\.yaml/);
assert.match(clineUserScope.stdout, /\.cline\/data\/settings\/cline_mcp_settings\.json MCP \+= grimoire, synapse/);
assert.match(clineUserScope.stdout, /Code\/User\/globalStorage\/saoudrizwan\.claude-dev\/settings\/cline_mcp_settings\.json MCP \+= grimoire, synapse/);
assert.match(clineUserScope.stdout, /Cursor\/User\/globalStorage\/saoudrizwan\.claude-dev\/settings\/cline_mcp_settings\.json MCP \+= grimoire, synapse/);
assert.match(clineUserScope.stdout, /Devin\/User\/globalStorage\/saoudrizwan\.claude-dev\/settings\/cline_mcp_settings\.json MCP \+= grimoire, synapse/);
const clineDevelopmentUserScope = status(
  ["install", "--target", "cline", "--scope", "user", "--category", "development", "--dry-run"],
  { env: userScopeEnv },
);
assert.equal(clineDevelopmentUserScope.status, 0, `${clineDevelopmentUserScope.stdout}${clineDevelopmentUserScope.stderr}`);
assert.match(clineDevelopmentUserScope.stdout, /\.cline\/skills\/dev-feature\/SKILL\.md <- skills\/dev-feature\/SKILL\.md/);
assert.match(clineDevelopmentUserScope.stdout, /\.cline\/skills\/ops-nuke\/SKILL\.md <- commands\/ops-nuke\.md/);
assert.match(clineDevelopmentUserScope.stdout, /Documents\/Cline\/Rules\/agent-surface\.md <- rules\/\*\.md/);
assert.match(clineDevelopmentUserScope.stdout, /\.cline\/agents\/explorer\.yaml <- subagents\/explorer\.md/);

const kiloUserScope = status(["install", "--target", "kilo", "--scope", "user", "--dry-run"], { env: userScopeEnv });
assert.equal(kiloUserScope.status, 0, `${kiloUserScope.stdout}${kiloUserScope.stderr}`);
assert.match(kiloUserScope.stdout, /\.kilo\/skills\/ops-docs\/SKILL\.md <- commands\/ops-docs\/SKILL\.md/);
assert.doesNotMatch(kiloUserScope.stdout, /\.config\/kilo\/AGENTS\.md <- rules\/\*\.md/);
for (const name of kiloRuleNames) {
  assert.match(kiloUserScope.stdout, new RegExp(`\\.config/kilo/rules/agent-surface-${name}\\.md <- rules/${name}\\.md`));
}
assert.doesNotMatch(kiloUserScope.stdout, /dev-feature|ops-nuke|agents\/explorer\.md/);
assert.match(kiloUserScope.stdout, new RegExp(`\\.config/kilo/kilo\\.jsonc instructions \\+= ${kiloRuleNames.map((name) => `~/\\.config/kilo/rules/agent-surface-${name}\\.md`).join(", ")}$`, "m"));
assert.doesNotMatch(kiloUserScope.stdout, /skills\.paths/);
assert.doesNotMatch(kiloUserScope.stdout, /permission\.skill/);
assert.doesNotMatch(kiloUserScope.stdout, /kilo\.jsonc permission :=/);
assert.match(kiloUserScope.stdout, /kilo\.jsonc share := "disabled"/);
assert.match(kiloUserScope.stdout, /\.kilocodeignore \(project-scope only\)/);
assert.doesNotMatch(kiloUserScope.stdout, /\.kilocodeignore <- ignores/);
const kiloDevelopmentUserScope = status(
  ["install", "--target", "kilo", "--scope", "user", "--category", "development", "--dry-run"],
  { env: userScopeEnv },
);
assert.equal(kiloDevelopmentUserScope.status, 0, `${kiloDevelopmentUserScope.stdout}${kiloDevelopmentUserScope.stderr}`);
assert.match(kiloDevelopmentUserScope.stdout, /\.kilo\/skills\/dev-feature\/SKILL\.md <- skills\/dev-feature\/SKILL\.md/);
assert.match(kiloDevelopmentUserScope.stdout, /\.kilo\/skills\/ops-nuke\/SKILL\.md <- commands\/ops-nuke\.md/);
assert.match(kiloDevelopmentUserScope.stdout, /\.config\/kilo\/rules\/agent-surface-test\.md <- rules\/test\.md/);
assert.match(kiloDevelopmentUserScope.stdout, /\.config\/kilo\/agents\/explorer\.md <- subagents\/explorer\.md/);
assert.match(kiloDevelopmentUserScope.stdout, /kilo\.jsonc instructions \+= ~\/\.config\/kilo\/rules\/agent-surface-code\.md, .*~\/\.config\/kilo\/rules\/agent-surface-test\.md/);

const kimiCodeHome = path.join(userScopeHome, "custom-kimi-home");
const kimiCodeUserScope = status(["install", "--target", "kimi-code", "--scope", "user", "--dry-run"], {
  env: { ...userScopeEnv, KIMI_CODE_HOME: kimiCodeHome },
});
assert.equal(kimiCodeUserScope.status, 0, `${kimiCodeUserScope.stdout}${kimiCodeUserScope.stderr}`);
assert.match(kimiCodeUserScope.stdout, new RegExp(`^root: ${kimiCodeHome.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}$`, "m"));
assert.match(kimiCodeUserScope.stdout, /skills\/ops-docs\/SKILL\.md <- commands\/ops-docs\/SKILL\.md/);
assert.doesNotMatch(kimiCodeUserScope.stdout, /dev-feature|agents\/explorer\.md/);
assert.doesNotMatch(kimiCodeUserScope.stdout, /default_permission_mode|kimi\.yoloMode/);
assert.match(kimiCodeUserScope.stdout, /^  config\.toml merge_all_available_skills := true$/m);
assert.match(kimiCodeUserScope.stdout, /^  mcp\.json MCP \+= grimoire, synapse$/m);

const claudeUserScope = status(["install", "--target", "claude-code", "--scope", "user", "--dry-run"], { env: userScopeEnv });
assert.equal(claudeUserScope.status, 0, `${claudeUserScope.stdout}${claudeUserScope.stderr}`);
assert.doesNotMatch(claudeUserScope.stdout, /\.mcp\.json/);
assert.match(claudeUserScope.stdout, /\.claude\/skills\/ops-docs\/SKILL\.md <- commands\/ops-docs\/SKILL\.md/);
assert.doesNotMatch(claudeUserScope.stdout, /\.claude\/agents\/explorer\.md/);
assert.match(claudeUserScope.stdout, /\.claude\/settings\.json attribution := \{"commit":"","pr":""\}/);
rmSync(userScopeHome, { recursive: true, force: true });

const kiloIgnoreDest = ownTmp("kilo-ignore-proj");
rmSync(kiloIgnoreDest, { recursive: true, force: true });
mkdirSync(kiloIgnoreDest, { recursive: true });
const kiloProjectScope = status(["install", "--target", "kilo", "--dest", kiloIgnoreDest, "--scope", "project", "--dry-run"]);
assert.equal(kiloProjectScope.status, 0, `${kiloProjectScope.stdout}${kiloProjectScope.stderr}`);
assert.match(kiloProjectScope.stdout, /\.kilocodeignore <- ignores\/default\.ignore/);
rmSync(kiloIgnoreDest, { recursive: true, force: true });

const invalidKiloDest = ownTmp("kilo-invalid");
rmSync(invalidKiloDest, { recursive: true, force: true });
mkdirSync(invalidKiloDest, { recursive: true });
writeFileSync(path.join(invalidKiloDest, "kilo.jsonc"), "{\"instructions\":\"bad\"}\n");
const invalidKiloInstall = status(["install", "--target", "kilo", "--dest", invalidKiloDest]);
assert.notEqual(invalidKiloInstall.status, 0);
assert.match(`${invalidKiloInstall.stdout}${invalidKiloInstall.stderr}`, /kilo\.jsonc: instructions must be an array/);
assert.equal(existsSync(path.join(invalidKiloDest, ".kilo")), false);
assert.equal(existsSync(path.join(invalidKiloDest, "AGENTS.md")), false);
assert.equal(existsSync(path.join(invalidKiloDest, ".agent-surface", "kilo-manifest.json")), false);
rmSync(invalidKiloDest, { recursive: true, force: true });

const existingKiloDest = ownTmp("kilo-existing");
rmSync(existingKiloDest, { recursive: true, force: true });
mkdirSync(path.join(existingKiloDest, ".kilo", "rules"), { recursive: true });
// The operator's own rule named like one of agent-surface's stays as written, and so does its entry.
writeFileSync(path.join(existingKiloDest, ".kilo", "rules", "core.md"), "the operator's core rule\n");
writeFileSync(
  path.join(existingKiloDest, "kilo.jsonc"),
  [
    "{",
    "  // keep this comment",
    "  \"instructions\": [",
    "    \"./existing-rule.md\",",
    "    \".kilo/rules/core.md\",",
    "    \".kilo/rules/agent-surface.md\",",
    "    \".kilo/rules/00-core.md\",",
    "    \".kilo/rules/10-python.md\",",
    "    \".kilo/rules/10-lang-python.md\",",
    "    \".kilo/rules/14-shell.md\",",
    "    \".kilo/rules/14-lang-shell.md\",",
    "    \".kilo/rules/00-precedence-and-safety.md\",",
    "    \".kilo/rules/06-test-policy.md\",",
    "  ],",
    "  \"marker\": \",]\",",
    "  \"share\": \"manual\",",
    "  \"permission\": { \"shell\": \"ask\" }",
    "}",
    "",
  ].join("\n"),
);
run(["install", "--target", "kilo", "--dest", existingKiloDest]);
const mergedKiloConfig = readFileSync(path.join(existingKiloDest, "kilo.jsonc"), "utf8");
assert.equal(existsSync(path.join(existingKiloDest, ".kilo", "skills", "ops-docs", "SKILL.md")), true);
assert.match(mergedKiloConfig, /\/\/ keep this comment/);
assert.match(mergedKiloConfig, /"marker": ",\]"/);
assert.match(mergedKiloConfig, /"\.\/existing-rule\.md"/);
assert.doesNotMatch(mergedKiloConfig, /"skills"/);
assert.deepEqual(parseJsonc(mergedKiloConfig).permission, { shell: "ask" }, "the operator's permission policy stays");
assert.match(mergedKiloConfig, /"share": "disabled"/);
assert.doesNotMatch(mergedKiloConfig, /"\.kilo\/rules\/agent-surface\.md"/);
assert.doesNotMatch(mergedKiloConfig, /"\.kilo\/rules\/00-core\.md"/);
assert.doesNotMatch(mergedKiloConfig, /"\.kilo\/rules\/10-python\.md"/);
assert.doesNotMatch(mergedKiloConfig, /"\.kilo\/rules\/10-lang-python\.md"/);
assert.doesNotMatch(mergedKiloConfig, /"\.kilo\/rules\/00-precedence-and-safety\.md"/, "a replaced rule's entry goes");
assert.doesNotMatch(mergedKiloConfig, /"\.kilo\/rules\/06-test-policy\.md"/);
assert.match(mergedKiloConfig, /"\.kilo\/rules\/agent-surface-core\.md"/);
assert.match(mergedKiloConfig, /"\.kilo\/rules\/agent-surface-tool\.md"/);
assert.match(mergedKiloConfig, /"\.kilo\/rules\/agent-surface-code\.md"/, "a general install registers every rule");
assert.match(mergedKiloConfig, /"\.kilo\/rules\/core\.md"/, "the operator's entry stays");
assert.equal(readFileSync(path.join(existingKiloDest, ".kilo", "rules", "core.md"), "utf8"), "the operator's core rule\n");
assert.doesNotMatch(mergedKiloConfig, /"\.kilo\/rules\/14-shell\.md"/);
assert.doesNotMatch(mergedKiloConfig, /"\.kilo\/rules\/14-lang-shell\.md"/);
rmSync(existingKiloDest, { recursive: true, force: true });

const inlineKiloDest = ownTmp("kilo-inline");
rmSync(inlineKiloDest, { recursive: true, force: true });
mkdirSync(inlineKiloDest, { recursive: true });
// A project-scope `./rules/<name>.md` entry names the project's own file, so it stays.
writeFileSync(path.join(inlineKiloDest, "kilo.jsonc"), "{\"instructions\":[\"./existing-rule.md\",\"./rules/00-precedence-and-safety.md\"]}\n");
run(["install", "--target", "kilo", "--dest", inlineKiloDest]);
const inlineKiloConfig = JSON.parse(readFileSync(path.join(inlineKiloDest, "kilo.jsonc"), "utf8"));
assert.deepEqual(inlineKiloConfig.instructions, [
  "./existing-rule.md",
  "./rules/00-precedence-and-safety.md",
  ...kiloRuleNames.map((name) => `.kilo/rules/agent-surface-${name}.md`),
]);
assert.equal(Object.hasOwn(inlineKiloConfig, "skills"), false);
assert.equal(Object.hasOwn(inlineKiloConfig, "permission"), false);
assert.equal(inlineKiloConfig.share, "disabled");
assert.deepEqual(inlineKiloConfig.mcp.synapse.command, [path.join(os.homedir(), ".local", "bin", "synapse-bridge")]);
rmSync(inlineKiloDest, { recursive: true, force: true });

// Kilo resolves a relative user-config instruction against the project directory, so the
// `./rules/<rule>.md` entries earlier user installs wrote never loaded ~/.config/kilo/rules
// (Kilo CLI 7.8.8). A user install swaps them for home paths and keeps the operator's own entries, a home-path one included.
// It also drops the home-path entries earlier installs wrote for the rules the Markdown rules replaced,
// and keeps a `./rules/<name>.md` entry that shares a current rule's name: no install wrote that form for it.
const kiloUserMigrationRoot = ownTmp("kilo-user-migration");
rmSync(kiloUserMigrationRoot, { recursive: true, force: true });
mkdirSync(path.join(kiloUserMigrationRoot, ".config", "kilo"), { recursive: true });
writeFileSync(path.join(kiloUserMigrationRoot, ".config", "kilo", "kilo.jsonc"), `${JSON.stringify({
  instructions: [
    "./my-rule.md",
    "~/.config/kilo/rules/10-python.md",
    "~/.config/kilo/rules/00-precedence-and-safety.md",
    "./rules/core.md",
    "./rules/00-precedence-and-safety.md",
    "./rules/01-response-style.md",
    "./rules/14-lang-shell.md",
  ],
}, null, 2)}\n`);
const kiloUserMigrationConfig = () => JSON.parse(readFileSync(path.join(kiloUserMigrationRoot, ".config", "kilo", "kilo.jsonc"), "utf8")).instructions;
const kiloUserMigration = run(["install", "--target", "kilo", "--scope", "user", "--category", "rules", "--dest", kiloUserMigrationRoot]);
assert.match(kiloUserMigration, /kilo\.jsonc instructions -= .*\.\/rules\/00-precedence-and-safety\.md/);
const kiloUserRules = [
  "./my-rule.md",
  "~/.config/kilo/rules/10-python.md",
  "./rules/core.md",
  ...kiloRuleNames.map((name) => `~/.config/kilo/rules/agent-surface-${name}.md`),
];
assert.deepEqual(kiloUserMigrationConfig(), kiloUserRules);
// A development install registers the same rules, by the same home paths.
run(["install", "--target", "kilo", "--scope", "user", "--category", "development", "--dest", kiloUserMigrationRoot]);
assert.deepEqual(kiloUserMigrationConfig(), kiloUserRules);
rmSync(kiloUserMigrationRoot, { recursive: true, force: true });

// Regression: MCP commands must be ABSOLUTE at install time. Hosts posix_spawn the stdio
// command directly (no shell), so a literal "~" is never expanded → ENOENT on launch.
// dist/build keeps "~" (portable, reproducible); install resolves it against $HOME.
const mcpAbsBin = (name) => path.join(os.homedir(), ".local", "bin", name);
const mcpAbsDest = ownTmp("mcp-abs");
rmSync(mcpAbsDest, { recursive: true, force: true });
run(["install", "--target", "droid", "--scope", "user", "--category", "mcps", "--dest", mcpAbsDest]);
const droidMcpAbs = JSON.parse(readFileSync(path.join(mcpAbsDest, ".factory", "mcp.json"), "utf8"));
assert.equal(droidMcpAbs.mcpServers.grimoire.command, mcpAbsBin("grimoire-server"));
assert.equal(droidMcpAbs.mcpServers.synapse.command, mcpAbsBin("synapse-bridge"));
assert.doesNotMatch(droidMcpAbs.mcpServers.grimoire.command, /^~/, "install MCP command must not contain a literal ~");
rmSync(mcpAbsDest, { recursive: true, force: true });

const existingCursorMcpDest = ownTmp("cursor-existing-mcp");
rmSync(existingCursorMcpDest, { recursive: true, force: true });
mkdirSync(path.join(existingCursorMcpDest, ".cursor"), { recursive: true });
writeFileSync(
  path.join(existingCursorMcpDest, ".cursor", "mcp.json"),
  `${JSON.stringify({ mcpServers: { existing: { command: "local-existing", args: ["--ok"] } } }, null, 2)}\n`,
);
run(["install", "--target", "cursor", "--dest", existingCursorMcpDest, "--category", "mcps", "--service", "synapse"]);
const mergedCursorMcp = JSON.parse(readFileSync(path.join(existingCursorMcpDest, ".cursor", "mcp.json"), "utf8"));
assert.equal(mergedCursorMcp.mcpServers.existing.command, "local-existing");
assert.equal(mergedCursorMcp.mcpServers.synapse.command, path.join(os.homedir(), ".local", "bin", "synapse-bridge"));
assert.equal(Object.hasOwn(mergedCursorMcp.mcpServers, "agentmemory"), false);
rmSync(existingCursorMcpDest, { recursive: true, force: true });

const ownedCursorMcpDest = ownTmp("cursor-owned-mcp");
rmSync(ownedCursorMcpDest, { recursive: true, force: true });
mkdirSync(path.join(ownedCursorMcpDest, ".cursor"), { recursive: true });
mkdirSync(path.join(ownedCursorMcpDest, ".agent-surface"), { recursive: true });
writeFileSync(
  path.join(ownedCursorMcpDest, ".cursor", "mcp.json"),
  `${JSON.stringify({
    mcpServers: {
      existing: { command: "local-existing", args: ["--ok"] },
      synapse: { command: "user-edited-owned-entry", args: ["--wrong"] },
      "old-owned": { command: "old-generated-entry", args: [] },
    },
  }, null, 2)}\n`,
);
writeFileSync(
  path.join(ownedCursorMcpDest, ".agent-surface", "cursor-manifest.json"),
  `${JSON.stringify({
    target: "cursor",
    scope: "project",
    managed: [],
    config_entries: [{ path: ".cursor/mcp.json", format: "mcpServers", ids: ["old-owned", "synapse"] }],
  }, null, 2)}\n`,
);
const ownedCursorPlan = run(["install", "--target", "cursor", "--dest", ownedCursorMcpDest, "--category", "mcps", "--dry-run"]);
assert.match(ownedCursorPlan, /\.cursor\/mcp\.json MCP \+= grimoire, synapse/);
assert.match(ownedCursorPlan, /\.cursor\/mcp\.json MCP -= old-owned/);
run(["install", "--target", "cursor", "--dest", ownedCursorMcpDest, "--category", "mcps"]);
const ownedCursorMcp = JSON.parse(readFileSync(path.join(ownedCursorMcpDest, ".cursor", "mcp.json"), "utf8"));
assert.equal(ownedCursorMcp.mcpServers.existing.command, "local-existing");
assert.equal(ownedCursorMcp.mcpServers.synapse.command, path.join(os.homedir(), ".local", "bin", "synapse-bridge"));
assert.equal(ownedCursorMcp.mcpServers.grimoire.command, path.join(os.homedir(), ".local", "bin", "grimoire-server"));
assert.equal(Object.hasOwn(ownedCursorMcp.mcpServers, "old-owned"), false);
const ownedCursorManifest = JSON.parse(readFileSync(path.join(ownedCursorMcpDest, ".agent-surface", "cursor-manifest.json"), "utf8"));
assert.deepEqual(ownedCursorManifest.config_entries, [
  { path: ".cursor/mcp.json", format: "mcpServers", ids: ["grimoire", "synapse"] },
]);
rmSync(ownedCursorMcpDest, { recursive: true, force: true });

/*
SUBSTITUTE_JUSTIFICATION
- substitute: a disposable Antigravity profile containing the former direct-import manifest route
- replaces: a real pre-migration plugin profile plus the runtime-owned import recreated by `agy plugin install`
- necessity: exercising one-time cleanup against the real plugin root would temporarily disconnect its MCP servers
- real-option: the production installer and config merger are used; only the disposable profile state is controlled
- proof-limit: proves ownership handoff and repeat-install behavior, not native plugin activation
- real-proof: `agy plugin validate`, `agy plugin install`, and `agy plugin list` against the real staged plugin
*/
{
  const dest = mkdtempSync(ownTmp("antigravity-route-handoff-"));
  const oldRoute = path.join("config", "plugins", "agent-surface", "mcp_config.json");
  const currentRoute = path.join("antigravity-cli", "plugins", "agent-surface", "mcp_config.json");
  const oldConfigPath = path.join(dest, oldRoute);
  try {
    mkdirSync(path.dirname(oldConfigPath), { recursive: true });
    mkdirSync(path.join(dest, ".agent-surface"), { recursive: true });
    writeFileSync(oldConfigPath, `${JSON.stringify({
      mcpServers: {
        existing: { command: "keep", args: [] },
        grimoire: { command: "old-grimoire", args: [] },
        synapse: { command: "old-synapse", args: [] },
      },
    }, null, 2)}\n`);
    writeFileSync(
      path.join(dest, ".agent-surface", "antigravity-cli-manifest.json"),
      `${JSON.stringify({
        target: "antigravity-cli",
        scope: "user",
        managed: [],
        config_entries: [{ path: oldRoute, format: "mcpServers", ids: ["grimoire", "synapse"] }],
      }, null, 2)}\n`,
    );

    run(["install", "--target", "antigravity-cli", "--scope", "user", "--dest", dest]);
    const cleanedImport = JSON.parse(readFileSync(oldConfigPath, "utf8"));
    assert.deepEqual(Object.keys(cleanedImport.mcpServers), ["existing"]);
    const staged = JSON.parse(readFileSync(path.join(dest, currentRoute), "utf8"));
    assert.deepEqual(Object.keys(staged.mcpServers).sort(), ["grimoire", "synapse"]);
    const currentManifest = JSON.parse(readFileSync(
      path.join(dest, ".agent-surface", "antigravity-cli-manifest.json"),
      "utf8",
    ));
    assert.deepEqual(currentManifest.config_entries, [
      { path: currentRoute, format: "mcpServers", ids: ["grimoire", "synapse"] },
    ]);

    writeFileSync(oldConfigPath, `${JSON.stringify({
      mcpServers: {
        existing: { command: "keep", args: [] },
        grimoire: { command: "runtime-import", args: [] },
        synapse: { command: "runtime-import", args: [] },
      },
    }, null, 2)}\n`);
    run(["install", "--target", "antigravity-cli", "--scope", "user", "--dest", dest]);
    assert.deepEqual(Object.keys(JSON.parse(readFileSync(oldConfigPath, "utf8")).mcpServers).sort(), [
      "existing",
      "grimoire",
      "synapse",
    ]);
  } finally {
    rmSync(dest, { recursive: true, force: true });
  }
}

// Antigravity runs its own imported copy of the plugin, not the staged files, so an install that
// changes them names the import command, and one that changes nothing stays quiet.
{
  const dest = mkdtempSync(ownTmp("antigravity-import-note-"));
  try {
    const plugin = path.join(dest, "antigravity-cli", "plugins", "agent-surface");
    const install = () => run(["install", "--target", "antigravity-cli", "--scope", "user", "--dest", dest]);
    const first = install();
    assert.ok(existsSync(path.join(plugin, "plugin.json")), "the note names the staged plugin");
    assert.ok(
      first.split("\n").some((line) => line.startsWith("NOTE: ") && line.endsWith(`agy plugin install "${plugin}"`)),
      `an install that writes the plugin prints its import step:\n${first.slice(-600)}`,
    );
    assert.doesNotMatch(install(), /agy plugin install/, "an install that changes nothing prints no import step");
  } finally {
    rmSync(dest, { recursive: true, force: true });
  }
}

/*
SUBSTITUTE_JUSTIFICATION
- substitute: seeded obsolete .cline/mcp.json and cline-manifest.json inputs for user- and project-scope migration cases
- replaces: a historical Cline profile containing both agent-surface-owned entries and an unrelated user-owned MCP server
- necessity: the current installer cannot create the retired route, and modifying an actual user profile to recreate stale ownership would risk destructive config changes
- real-option: a disposable install from the current tree was considered, but it cannot produce the historical route; a live profile is unsafe and nondeterministic migration input
- proof-limit: this diagnoses production migration logic on a real disposable filesystem but does not prove Cline task execution or either MCP server's health
- real-proof: BLOCKED: requires an actual pre-migration profile; unblock by snapshotting one and authorizing migration of the isolated copy
*/
for (const scope of ["user", "project"]) {
  const obsoleteClineMcpDest = ownTmp(`cline-obsolete-mcp-route-${scope}`);
  rmSync(obsoleteClineMcpDest, { recursive: true, force: true });
  mkdirSync(path.join(obsoleteClineMcpDest, ".cline"), { recursive: true });
  mkdirSync(path.join(obsoleteClineMcpDest, ".agent-surface"), { recursive: true });
  installClineExtension(obsoleteClineMcpDest);
  writeFileSync(
    path.join(obsoleteClineMcpDest, ".cline", "mcp.json"),
    `${JSON.stringify({
      mcpServers: {
        existing: { command: "local-existing", args: ["--keep"] },
        grimoire: { command: "old-grimoire", args: [] },
        synapse: { command: "old-synapse", args: [] },
      },
    }, null, 2)}\n`,
  );
  writeFileSync(
    path.join(obsoleteClineMcpDest, ".agent-surface", "cline-manifest.json"),
    `${JSON.stringify({
      target: "cline",
      scope,
      managed: [],
      config_entries: [{ path: ".cline/mcp.json", format: "mcpServers", ids: ["grimoire", "synapse"] }],
    }, null, 2)}\n`,
  );
  const installArgs = ["install", "--target", "cline", "--scope", scope, "--dest", obsoleteClineMcpDest];
  const obsoleteClinePlan = run([...installArgs, "--dry-run"]);
  assert.match(obsoleteClinePlan, /\.cline\/mcp\.json MCP -= grimoire, synapse/);
  if (scope === "user") {
    assert.match(obsoleteClinePlan, /\.cline\/data\/settings\/cline_mcp_settings\.json MCP \+= grimoire, synapse/);
  } else {
    assert.doesNotMatch(obsoleteClinePlan, /cline_mcp_settings\.json MCP \+=/);
  }
  run(installArgs);
  const obsoleteClineMcp = JSON.parse(readFileSync(path.join(obsoleteClineMcpDest, ".cline", "mcp.json"), "utf8"));
  assert.equal(obsoleteClineMcp.mcpServers.existing.command, "local-existing");
  assert.equal(Object.hasOwn(obsoleteClineMcp.mcpServers, "grimoire"), false);
  assert.equal(Object.hasOwn(obsoleteClineMcp.mcpServers, "synapse"), false);
  const migratedClineManifest = JSON.parse(readFileSync(path.join(obsoleteClineMcpDest, ".agent-surface", "cline-manifest.json"), "utf8"));
  if (scope === "user") {
    const currentClineMcp = JSON.parse(readFileSync(path.join(obsoleteClineMcpDest, ".cline", "data", "settings", "cline_mcp_settings.json"), "utf8"));
    assert.equal(currentClineMcp.mcpServers.grimoire.command, path.join(os.homedir(), ".local", "bin", "grimoire-server"));
    assert.equal(currentClineMcp.mcpServers.synapse.command, path.join(os.homedir(), ".local", "bin", "synapse-bridge"));
    assert.deepEqual(
      migratedClineManifest.config_entries,
      clineUserMcpRoutes.map((route) => ({ path: route, format: "mcpServers", ids: ["grimoire", "synapse"] })),
    );
  } else {
    assert.equal(existsSync(path.join(obsoleteClineMcpDest, ".cline", "data", "settings", "cline_mcp_settings.json")), false);
    assert.deepEqual(migratedClineManifest.config_entries, []);
  }
  rmSync(obsoleteClineMcpDest, { recursive: true, force: true });
}

// A per-editor Cline MCP file is read only by that editor's Cline, so its route is live only where the
// editor's extensions folder holds Cline; extension storage is not a signal. A skipped route is listed
// with its reason, and a full install prunes what agent-surface merged into a route whose editor has no Cline.
// SUBSTITUTE_JUSTIFICATION
// - substitute: empty Cline extension folders, Cline storage without an extension, and a stray
//   per-editor settings file with the historical manifest entry that claimed it
// - replaces: editors with and without Cline, and the pre-guard install that created the stray file
// - necessity: installing editors and Cline in a test would launch editor clients and download the
//   extension
// - real-option: the real CLI plans and applies against disposable roots
// - proof-limit: proves which routes the planner makes live, skips or prunes, not that an editor loads
//   the file
// - real-proof: a read-only `install --target cline --scope user --dry-run` against the operator's
//   profile kept the VS Code and Cursor routes and pruned only the stray Windsurf one
{
  const perEditor = (product) => path.join(clineIdeUserDataRoot(product), "User", "globalStorage", "saoudrizwan.claude-dev", "settings", "cline_mcp_settings.json");
  const escaped = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const added = (product) => new RegExp(`${escaped(perEditor(product))} MCP \\+= grimoire, synapse`);
  const guardRoot = mkdtempSync(path.join(os.tmpdir(), "agent-surface-cline-editors-"));
  const plan = (dest, extra = ["--category", "mcps"]) => run(["install", "--target", "cline", "--scope", "user", "--dest", dest, ...extra, "--dry-run"]);
  try {
    const fresh = plan(path.join(guardRoot, "fresh"));
    assert.match(fresh, /\.cline\/data\/settings\/cline_mcp_settings\.json MCP \+= grimoire, synapse/);
    assert.doesNotMatch(fresh, /User\/globalStorage\/saoudrizwan\.claude-dev\/settings\/cline_mcp_settings\.json MCP/, "no editor has Cline, so no per-editor route");
    assert.match(fresh, new RegExp(`^ {2}${escaped(perEditor("Code"))}: no saoudrizwan\\.claude-dev extension folder under \\.vscode[\\\\/]extensions$`, "m"));

    // Devin Desktop, the renamed Windsurf, has its own extensions folder and route.
    const present = path.join(guardRoot, "present");
    installClineExtension(present, ["Code", "Devin"]);
    const cursorStorage = path.join(present, perEditor("Cursor"));
    mkdirSync(path.dirname(cursorStorage), { recursive: true });
    writeFileSync(cursorStorage, `${JSON.stringify({ mcpServers: {} })}\n`);
    const presentPlan = plan(present);
    assert.match(presentPlan, added("Code"));
    assert.match(presentPlan, added("Devin"));
    assert.doesNotMatch(presentPlan, added("Cursor"), "extension storage outlives an uninstall, so it is not a signal");

    const strayDest = path.join(guardRoot, "stray");
    const stray = path.join(strayDest, perEditor("Cursor"));
    mkdirSync(path.dirname(stray), { recursive: true });
    mkdirSync(path.join(strayDest, ".agent-surface"), { recursive: true });
    writeFileSync(stray, `${JSON.stringify({ mcpServers: { existing: { command: "keep" }, grimoire: { command: "old" }, synapse: { command: "old" } } }, null, 2)}\n`);
    writeFileSync(path.join(strayDest, ".agent-surface", "cline-manifest.json"), `${JSON.stringify({
      target: "cline",
      scope: "user",
      managed: [],
      config_entries: [{ path: perEditor("Cursor"), format: "mcpServers", ids: ["grimoire", "synapse"] }],
    }, null, 2)}\n`);
    assert.match(plan(strayDest, []), new RegExp(`${escaped(perEditor("Cursor"))} MCP -= grimoire, synapse`));
    run(["install", "--target", "cline", "--scope", "user", "--dest", strayDest]);
    assert.deepEqual(JSON.parse(readFileSync(stray, "utf8")).mcpServers, { existing: { command: "keep" } }, "only the owned servers leave the stray file");
    assert.equal(existsSync(path.join(strayDest, clineIdeUserDataRoot("Devin"))), false, "without Cline in Devin, an install creates no Devin user data");
    const strayManifest = JSON.parse(readFileSync(path.join(strayDest, ".agent-surface", "cline-manifest.json"), "utf8"));
    assert.ok(!strayManifest.config_entries.some((entry) => entry.path === perEditor("Cursor")), "the pruned route is no longer claimed");

    // Retired Windsurf Cline MCP routes recorded in an existing user manifest prune on upgrade instead
    // of blocking, and stay untouched under --no-mcps.
    const windsurfDest = path.join(guardRoot, "windsurf-retired");
    const windsurfRel = clineWindsurfExtensionMcpPath({ scope: "user", relocateExternalRoutes: true });
    const windsurfFile = path.join(windsurfDest, windsurfRel);
    const windsurfSeedConfig = `${JSON.stringify({
      mcpServers: {
        existing: { command: "local-existing", args: ["--keep"] },
        grimoire: { command: "old-grimoire", args: [] },
        synapse: { command: "old-synapse", args: [] },
      },
    }, null, 2)}\n`;
    const windsurfSeedEntries = [{ path: windsurfRel, format: "mcpServers", ids: ["grimoire", "synapse"] }];
    mkdirSync(path.dirname(windsurfFile), { recursive: true });
    mkdirSync(path.join(windsurfDest, ".agent-surface"), { recursive: true });
    writeFileSync(windsurfFile, windsurfSeedConfig);
    writeFileSync(path.join(windsurfDest, ".agent-surface", "cline-manifest.json"), `${JSON.stringify({
      target: "cline",
      scope: "user",
      managed: [],
      config_entries: windsurfSeedEntries,
    }, null, 2)}\n`);
    run(["install", "--target", "cline", "--scope", "user", "--dest", windsurfDest, "--no-mcps"]);
    assert.equal(readFileSync(windsurfFile, "utf8"), windsurfSeedConfig, "--no-mcps keeps Windsurf MCP config intact");
    assert.deepEqual(
      JSON.parse(readFileSync(path.join(windsurfDest, ".agent-surface", "cline-manifest.json"), "utf8")).config_entries,
      windsurfSeedEntries,
      "--no-mcps keeps Windsurf config_entries intact",
    );
    const windsurfPlan = plan(windsurfDest, []);
    assert.match(windsurfPlan, new RegExp(`${escaped(windsurfRel)} MCP -= grimoire, synapse`));
    assert.match(windsurfPlan, /^counts: .*blocked 0$/m);
    run(["install", "--target", "cline", "--scope", "user", "--dest", windsurfDest]);
    assert.deepEqual(
      JSON.parse(readFileSync(windsurfFile, "utf8")).mcpServers,
      { existing: { command: "local-existing", args: ["--keep"] } },
      "Windsurf cleanup removes only owned servers",
    );
    assert.equal(existsSync(path.join(windsurfDest, ".cline", "data", "settings", "cline_mcp_settings.json")), true);
    const windsurfManifest = JSON.parse(readFileSync(path.join(windsurfDest, ".agent-surface", "cline-manifest.json"), "utf8"));
    assert.ok(
      !windsurfManifest.config_entries.some((entry) => entry.path === windsurfRel),
      "retired Windsurf route is released from cline-manifest.json",
    );
  } finally {
    rmSync(guardRoot, { recursive: true, force: true });
  }
}

{
  // Deep Agents Code starts trusted project servers in the session directory and user-level ones in
  // its server's work directory, so only the project config opts Synapse out of roots routing.
  const projectDest = mkdtempSync(ownTmp("deepagents-project-mcp-"));
  const userDest = mkdtempSync(ownTmp("deepagents-user-mcp-"));
  try {
    run(["install", "--target", "deepagents", "--scope", "project", "--dest", projectDest]);
    run(["install", "--target", "deepagents", "--scope", "user", "--dest", userDest]);
    const project = JSON.parse(readFileSync(path.join(projectDest, ".deepagents", ".mcp.json"), "utf8")).mcpServers;
    const user = JSON.parse(readFileSync(path.join(userDest, ".deepagents", ".mcp.json"), "utf8")).mcpServers;
    assert.deepEqual(project.synapse.env, { SYNAPSE_ROOTS: "ignore" });
    assert.equal(Object.hasOwn(project.grimoire, "env"), false);
    assert.equal(Object.hasOwn(user.synapse, "env"), false, "a user install keeps Synapse's fail-closed roots routing");
    // A project install rooted at the home directory lands on the user-level file.
    const { serverEnv } = targets.deepagents.mcpConfig;
    assert.equal(serverEnv({ scope: "project", installRoot: os.homedir() }), null, "a home-rooted project install keeps the fail-closed default");
    assert.deepEqual(serverEnv({ scope: "project", installRoot: projectDest }), { synapse: { SYNAPSE_ROOTS: "ignore" } });
    const homeLink = path.join(projectDest, "home-link");
    symlinkSync(os.homedir(), homeLink);
    assert.equal(serverEnv({ scope: "project", installRoot: homeLink }), null, "a symlink to the home directory is still home");
  } finally {
    rmSync(projectDest, { recursive: true, force: true });
    rmSync(userDest, { recursive: true, force: true });
  }
}

const existingCodexMcpDest = ownTmp("codex-existing-mcp");
rmSync(existingCodexMcpDest, { recursive: true, force: true });

mkdirSync(path.join(existingCodexMcpDest, ".codex"), { recursive: true });
writeFileSync(
  path.join(existingCodexMcpDest, ".codex", "config.toml"),
  [
    'approval_policy = "on-request"',
    'sandbox_mode = "workspace-write"',
    "",
    "[profile.default]",
    'model = "keep-me"',
    "",
    "[mcp_servers.existing]",
    'command = "local-existing"',
    "args = []",
    "",
  ].join("\n"),
);
run(["install", "--target", "codex", "--dest", existingCodexMcpDest, "--category", "mcps", "--service", "synapse"]);
const mergedCodexMcp = readFileSync(path.join(existingCodexMcpDest, ".codex", "config.toml"), "utf8");
const parsedCodexMcp = TOML.parse(mergedCodexMcp);
assert.equal(parsedCodexMcp.approval_policy, "on-request");
assert.equal(parsedCodexMcp.sandbox_mode, "workspace-write");
assert.equal(parsedCodexMcp.profile.default.model, "keep-me");
assert.equal(parsedCodexMcp.mcp_servers.existing.command, "local-existing");
assert.equal(parsedCodexMcp.mcp_servers.synapse.command, path.join(os.homedir(), ".local", "bin", "synapse-bridge"));
// Under approval_policy "never" Codex refuses an MCP tool call that needs approval; Synapse's writes run.
assert.equal(parsedCodexMcp.mcp_servers.synapse.default_tools_approval_mode, "approve");
assert.equal(Object.hasOwn(parsedCodexMcp.mcp_servers.existing, "default_tools_approval_mode"), false);
assert.equal(Object.hasOwn(parsedCodexMcp.mcp_servers, "agentmemory"), false);
// Codex gives an MCP server only an allowlisted environment but a hook the shell's, so the entry passes
// the routing variables through, and names the user listed there stay.
assert.deepEqual(parsedCodexMcp.mcp_servers.synapse.env_vars, ["SYNAPSE_DB_DIR", "SYNAPSE_PROJECT", "SYNAPSE_NAMESPACE"]);
assert.equal(Object.hasOwn(parsedCodexMcp.mcp_servers.existing, "env_vars"), false);
const existingCodexConfig = path.join(existingCodexMcpDest, ".codex", "config.toml");
parsedCodexMcp.mcp_servers.synapse.env_vars = ["SYNAPSE_AGENT_ID", "SYNAPSE_NAMESPACE"];
writeFileSync(existingCodexConfig, TOML.patch(mergedCodexMcp, parsedCodexMcp));
run(["install", "--target", "codex", "--dest", existingCodexMcpDest, "--category", "mcps", "--service", "synapse"]);
const userListedCodexMcp = readFileSync(existingCodexConfig, "utf8");
assert.deepEqual(TOML.parse(userListedCodexMcp).mcp_servers.synapse.env_vars, ["SYNAPSE_AGENT_ID", "SYNAPSE_NAMESPACE", "SYNAPSE_DB_DIR", "SYNAPSE_PROJECT"]);
run(["install", "--target", "codex", "--dest", existingCodexMcpDest, "--category", "mcps", "--service", "synapse"]);
assert.equal(readFileSync(existingCodexConfig, "utf8"), userListedCodexMcp, "a rerun changes nothing");
rmSync(existingCodexMcpDest, { recursive: true, force: true });

// The Synapse PostToolUse hook follows the synapse server on the three hosts whose hooks can add
// context (synapse-hook.mjs): merged beside the user's own hooks, unchanged by a rerun, and removed
// alone when the server is pruned.
{
  const hookCommand = synapseHookCommand();
  const hook = { launcher: synapseHookLauncher(), command: hookCommand };
  const synapseEntry = { matcher: "*", hooks: [{ type: "command", command: hookCommand }] };
  const userPostToolUse = { matcher: "Edit", hooks: [{ type: "command", command: "format-on-edit" }] };
  const userPreToolUse = { matcher: "*", hooks: [{ type: "command", command: "guard" }] };
  const userSettings = [
    "{",
    "  // keep this comment",
    '  "permissions": { "allow": ["Bash(ls)"] },',
    '  "hooks": {',
    '    "PostToolUse": [',
    "      // the user's formatter",
    '      { "matcher": "Edit", "hooks": [{ "type": "command", "command": "format-on-edit" }] }',
    "    ],",
    '    "PreToolUse": [{ "matcher": "*", "hooks": [{ "type": "command", "command": "guard" }] }]',
    "  }",
    "}",
    "",
  ].join("\n");
  const installSynapse = (target, dest, extra = []) =>
    run(["install", "--target", target, "--dest", dest, "--category", "mcps", "--service", "synapse", ...extra]);

  const claudeDest = ownTmp("synapse-hook-claude");
  rmSync(claudeDest, { recursive: true, force: true });
  mkdirSync(path.join(claudeDest, ".claude"), { recursive: true });
  const claudeSettingsPath = path.join(claudeDest, ".claude", "settings.json");
  writeFileSync(claudeSettingsPath, userSettings);
  assert.match(installSynapse("claude-code", claudeDest, ["--dry-run"]), /\.claude\/settings\.json PostToolUse \+= synapse-hook/, "dry-run lists the hook change");
  assert.equal(readFileSync(claudeSettingsPath, "utf8"), userSettings, "dry-run writes nothing");
  installSynapse("claude-code", claudeDest);
  const claudeText = readFileSync(claudeSettingsPath, "utf8");
  assert.match(claudeText, /\/\/ keep this comment/);
  assert.match(claudeText, /\/\/ the user's formatter/);
  const claudeSettings = parseJsonc(claudeText, "claude settings");
  assert.deepEqual(claudeSettings.permissions, { allow: ["Bash(ls)"] });
  assert.deepEqual(claudeSettings.hooks, { PostToolUse: [userPostToolUse, synapseEntry], PreToolUse: [userPreToolUse] });
  installSynapse("claude-code", claudeDest);
  assert.equal(readFileSync(claudeSettingsPath, "utf8"), claudeText, "a rerun changes nothing");

  // Pruning the server removes only its hook entry; a file the entry alone needed loses its hooks key.
  const prune = [{ entries: [], removeMcpServers: ["synapse"] }];
  const pruned = await planSynapseHook({ target: "claude-code", installRoot: claudeDest, configMerges: prune });
  assert.equal(pruned.change, "remove");
  assert.match(pruned.content, /\/\/ the user's formatter/);
  assert.deepEqual(parseJsonc(pruned.content, "pruned").hooks, { PostToolUse: [userPostToolUse], PreToolUse: [userPreToolUse] });
  writeFileSync(claudeSettingsPath, '{\n  "model": "keep"\n}\n');
  installSynapse("claude-code", claudeDest);
  const alone = await planSynapseHook({ target: "claude-code", installRoot: claudeDest, configMerges: prune });
  assert.deepEqual(parseJsonc(alone.content, "alone"), { model: "keep" });
  rmSync(claudeDest, { recursive: true, force: true });

  const codexDest = ownTmp("synapse-hook-codex");
  rmSync(codexDest, { recursive: true, force: true });
  assert.match(installSynapse("codex", codexDest), /NOTE: Codex runs the Synapse hook in \.codex\/hooks\.json only after you trust it/, "the install names the one-time trust step");
  assert.deepEqual(JSON.parse(readFileSync(path.join(codexDest, ".codex", "hooks.json"), "utf8")), { hooks: { PostToolUse: [synapseEntry] } });
  assert.doesNotMatch(installSynapse("codex", codexDest), /NOTE: Codex runs the Synapse hook/, "an unchanged entry asks for nothing new");
  rmSync(codexDest, { recursive: true, force: true });

  // Droid reads settings.json's hooks only while hooks.json is absent, so the entry joins them there.
  const droidDest = ownTmp("synapse-hook-droid");
  rmSync(droidDest, { recursive: true, force: true });
  mkdirSync(path.join(droidDest, ".factory"), { recursive: true });
  writeFileSync(path.join(droidDest, ".factory", "settings.json"), `${JSON.stringify({ model: "keep", hooks: { PreToolUse: [userPreToolUse] } }, null, 2)}\n`);
  installSynapse("droid", droidDest);
  assert.equal(existsSync(path.join(droidDest, ".factory", "hooks.json")), false, "a new hooks.json would hide the settings.json hooks");
  assert.deepEqual(JSON.parse(readFileSync(path.join(droidDest, ".factory", "settings.json"), "utf8")), {
    model: "keep",
    hooks: { PreToolUse: [userPreToolUse], PostToolUse: [synapseEntry] },
  });
  rmSync(droidDest, { recursive: true, force: true });
  const freshDroidDest = ownTmp("synapse-hook-droid-fresh");
  rmSync(freshDroidDest, { recursive: true, force: true });
  installSynapse("droid", freshDroidDest);
  assert.deepEqual(JSON.parse(readFileSync(path.join(freshDroidDest, ".factory", "hooks.json"), "utf8")), { PostToolUse: [synapseEntry] });
  rmSync(freshDroidDest, { recursive: true, force: true });

  // Removal from a single-line hook file leaves valid JSON with the user's hooks intact.
  const userGroup = { matcher: "Bash", hooks: [{ type: "command", command: "a" }] };
  const userHook = JSON.stringify(userGroup.hooks[0]);
  const ourHook = JSON.stringify(synapseEntry.hooks[0]);
  for (const oneLine of [
    `{"hooks":{"PostToolUse":[${JSON.stringify(userGroup)},${JSON.stringify(synapseEntry)}]}}`,
    `{"hooks":{"PostToolUse":[{"matcher":"Bash","hooks":[${userHook},${ourHook}]}]}}`,
    `{"hooks":{"PostToolUse":[{"matcher":"Bash","hooks":[${ourHook},${userHook},${ourHook}]}]}}`,
  ]) {
    const removed = mergeSynapseHook(oneLine, ["hooks", "PostToolUse"], hook, false, "settings.json");
    assert.deepEqual(parseJsonc(removed, "one-line removal"), { hooks: { PostToolUse: [userGroup] } }, oneLine);
  }

  // Hook keys of the wrong type stop the install instead of being overwritten.
  assert.throws(() => mergeSynapseHook('{"hooks": []}', ["hooks", "PostToolUse"], hook, true, "settings.json"), /hooks must be an object/);
  assert.throws(() => mergeSynapseHook('{"hooks": {"PostToolUse": {}}}', ["hooks", "PostToolUse"], hook, true, "settings.json"), /hooks\.PostToolUse must be an array/);

  // The command quotes what the shell would split and carries only the entry's routing variables.
  assert.equal(synapseHookCommand("/home/a"), "/home/a/.local/bin/synapse-hook");
  assert.equal(synapseHookCommand("/home/a b"), "'/home/a b/.local/bin/synapse-hook'");
  assert.equal(
    synapseHookCommand("/home/a", { SYNAPSE_NAMESPACE: "team", SYNAPSE_DB_DIR: "/data/it's here", SYNAPSE_AGENT_ID: "x" }),
    "SYNAPSE_DB_DIR='/data/it'\\''s here' SYNAPSE_NAMESPACE=team /home/a/.local/bin/synapse-hook",
  );
  // An entry whose routing changed takes the new command in place, keeping the user's matcher; a prune
  // removes it whatever routing it carries.
  const routed = { launcher: "/home/a/.local/bin/synapse-hook", command: "SYNAPSE_NAMESPACE=team /home/a/.local/bin/synapse-hook" };
  const stale = '{"hooks":{"PostToolUse":[{"matcher":"Bash","hooks":[{"type":"command","command":"SYNAPSE_NAMESPACE=old /home/a/.local/bin/synapse-hook"}]}]}}';
  const updated = mergeSynapseHook(stale, ["hooks", "PostToolUse"], routed, true, "settings.json");
  assert.deepEqual(parseJsonc(updated, "updated").hooks.PostToolUse, [{ matcher: "Bash", hooks: [{ type: "command", command: routed.command }] }]);
  assert.equal(mergeSynapseHook(updated, ["hooks", "PostToolUse"], routed, true, "settings.json"), updated, "a rerun changes nothing");
  assert.deepEqual(parseJsonc(mergeSynapseHook(stale, ["hooks", "PostToolUse"], routed, false, "settings.json"), "pruned"), {});
  // Only a command this module could have written is Synapse's: a user's own wrapper around the
  // launcher is neither rewritten nor pruned, and a value the renderer had to quote still matches.
  const wrapped = '{"hooks":{"PostToolUse":[{"matcher":"*","hooks":[{"type":"command","command":"nice /home/a/.local/bin/synapse-hook"}]}]}}';
  assert.equal(mergeSynapseHook(wrapped, ["hooks", "PostToolUse"], routed, false, "settings.json"), wrapped);
  assert.equal(parseJsonc(mergeSynapseHook(wrapped, ["hooks", "PostToolUse"], routed, true, "settings.json"), "added").hooks.PostToolUse.length, 2);
  const quoted = { launcher: routed.launcher, command: synapseHookCommand("/home/a", { SYNAPSE_DB_DIR: "/data/it's here" }) };
  const quotedFile = mergeSynapseHook(null, ["hooks", "PostToolUse"], quoted, true, "settings.json");
  assert.deepEqual(parseJsonc(mergeSynapseHook(quotedFile, ["hooks", "PostToolUse"], routed, false, "settings.json"), "pruned"), {});
  // An entry that clears a routing variable carries the empty value, which a rerun and a prune still find.
  const cleared = { launcher: routed.launcher, command: synapseHookCommand("/home/a", { SYNAPSE_NAMESPACE: "" }) };
  assert.equal(cleared.command, "SYNAPSE_NAMESPACE='' /home/a/.local/bin/synapse-hook");
  const clearedFile = mergeSynapseHook(null, ["hooks", "PostToolUse"], cleared, true, "settings.json");
  assert.equal(mergeSynapseHook(clearedFile, ["hooks", "PostToolUse"], cleared, true, "settings.json"), clearedFile, "a rerun changes nothing");
  assert.deepEqual(parseJsonc(mergeSynapseHook(clearedFile, ["hooks", "PostToolUse"], routed, false, "settings.json"), "pruned"), {});
  // Codex keeps the entry's env in TOML; the plan reads it there too.
  const codexRoot = ownTmp("synapse-hook-codex-toml");
  rmSync(codexRoot, { recursive: true, force: true });
  mkdirSync(codexRoot, { recursive: true });
  const codexToml = '[mcp_servers.synapse]\ncommand = "x"\nargs = []\n\n[mcp_servers.synapse.env]\nSYNAPSE_DB_DIR = "/data/syn"\nSYNAPSE_AGENT_ID = "me"\n';
  const codexPlan = await planSynapseHook({ target: "codex", installRoot: codexRoot, home: "/home/a", configMerges: [{ entries: [["synapse", {}]], format: "codex-toml", relativeOutput: ".codex/config.toml", content: codexToml }] });
  assert.equal(JSON.parse(codexPlan.content).hooks.PostToolUse[0].hooks[0].command, "SYNAPSE_DB_DIR=/data/syn /home/a/.local/bin/synapse-hook");
  rmSync(codexRoot, { recursive: true, force: true });
}

// The installed hook command runs in the host's shell and routes like the user's synapse entry, so the
// hook reads the store the server writes, even where the entry overrides the host's environment: one
// entry pins a project, the other clears the namespace the host sets. Every path holds a space. The
// launchers, hook and store are the real ones from mcps/synapse; the suite runs after
// `npm run install:mcps` has built them.
{
  const synapseDist = path.join(root, "mcps", "synapse", "dist", "src");
  assert.ok(existsSync(path.join(synapseDist, "hook.js")), "build mcps/synapse first: npm run install:synapse");
  const { Store } = await import(pathToFileURL(path.join(synapseDist, "store.js")).href);
  const { SystemClock } = await import(pathToFileURL(path.join(synapseDist, "clock.js")).href);
  const { canonicalRoot, hashKey } = await import(pathToFileURL(path.join(synapseDist, "namespace.js")).href);
  const base = mkdtempSync(path.join(os.tmpdir(), "synapse hook "));
  const home = path.join(base, "user home");
  const dbDir = path.join(base, "pinned store");
  const pinned = path.join(base, "pinned project");
  mkdirSync(pinned, { recursive: true });
  writeShims({
    binDir: path.join(home, ".local", "bin"),
    nodeBin: process.execPath,
    override: "SYNAPSE_NODE",
    entries: { "synapse-bridge": path.join(synapseDist, "server.js"), "synapse-hook": path.join(synapseDist, "hook.js") },
  });
  const installEnv = { ...process.env, HOME: home, USERPROFILE: home };
  const store = new Store({ clock: new SystemClock(), dbDir, globalDbPath: path.join(dbDir, "global.sqlite") });
  const routes = [
    { name: "pinned", entryEnv: { SYNAPSE_DB_DIR: dbDir, SYNAPSE_PROJECT: pinned }, key: canonicalRoot(pinned) },
    { name: "cleared", entryEnv: { SYNAPSE_DB_DIR: dbDir, SYNAPSE_NAMESPACE: "" }, key: canonicalRoot(base) },
  ];
  try {
    for (const { name, entryEnv, key } of routes) {
      const dest = path.join(base, `${name} dest`);
      mkdirSync(dest, { recursive: true });
      const mcpConfig = path.join(dest, ".mcp.json");
      writeFileSync(mcpConfig, `${JSON.stringify({ mcpServers: { synapse: { type: "stdio", command: "synapse-bridge", args: [], env: entryEnv } } }, null, 2)}\n`);
      run(["install", "--target", "claude-code", "--dest", dest, "--category", "mcps", "--service", "synapse"], { env: installEnv });
      assert.deepEqual(parseJsonc(readFileSync(mcpConfig, "utf8"), ".mcp.json").mcpServers.synapse.env, entryEnv, "the install keeps the entry's routing");
      const settings = parseJsonc(readFileSync(path.join(dest, ".claude", "settings.json"), "utf8"), "settings.json");
      assert.equal(settings.hooks.PostToolUse.length, 1);
      const command = settings.hooks.PostToolUse[0].hooks[0].command;
      const projectDbPath = path.join(dbDir, `${hashKey(key)}.sqlite`);
      store.remember({ projectDbPath, agentId: "peer", content: "seed" });
      // The host runs the command through its shell, from wherever the session works, in an
      // environment that names another namespace.
      const hook = () => spawnSync("/bin/sh", ["-c", command], {
        cwd: base,
        encoding: "utf8",
        env: { PATH: process.env.PATH ?? "", HOME: home, SYNAPSE_NAMESPACE: "ambient-team" },
        input: JSON.stringify({ session_id: name, cwd: base, hook_event_name: "PostToolUse", tool_name: "Bash" }),
      });
      const baseline = hook();
      assert.deepEqual([baseline.status, baseline.stdout], [0, ""], `${command} -> ${baseline.stderr}`);
      store.remember({ projectDbPath, agentId: "peer", content: `${name} marker` });
      const delivered = hook();
      assert.equal(delivered.status, 0, delivered.stderr);
      assert.match(delivered.stdout, new RegExp(`${name} marker`), `${command} read the store the synapse entry routes to`);
    }
  } finally {
    store.close();
    rmSync(base, { recursive: true, force: true });
  }
}

// Non-destructive MCP merge into JSON and JSONC host configs. Each fixture carries a pre-existing
// user server; the merge must keep it, add the first-party synapse entry, never add
// external/secret-bearing MCPs, and a second merge must be a no-op (idempotent). Cursor + Codex
// are covered explicitly above; this loop closes the remaining JSON/JSONC hosts.
/*
SUBSTITUTE_JUSTIFICATION
- substitute: mergeFixtures pre-existing config objects for the listed JSON/JSONC MCP hosts
- replaces: user-owned sibling settings needed to exercise non-destructive and idempotent MCP merges for each config format
- necessity: the exact preservation assertion requires controlled unknown sibling entries and repeated writes; modifying real host profiles could corrupt user configuration
- real-option: disposable current installs were considered, but they cannot create unknown user-owned entries; live profiles are unsafe and vary by machine
- proof-limit: only the seeded input state is synthetic; the production installer, parsers, merge code, and filesystem writes are real, but host discovery and MCP service health are not proved
- real-proof: BLOCKED: requires owner-approved snapshots and host-level discovery runs for every listed host
*/
const mergeFixtures = [
  { target: "claude-code", rel: ".mcp.json", root: "mcpServers", pre: { mcpServers: { existing: { command: "local-existing", args: ["--keep"] } } } },
  { target: "cline", scope: "user", rel: ".cline/data/settings/cline_mcp_settings.json", root: "mcpServers", pre: { mcpServers: { existing: { command: "local-existing", args: ["--keep"] } } } },
  {
    target: "kilo", rel: "kilo.jsonc", root: "mcp", pre: { $schema: "keep", permission: "ask", share: "auto", mcp: { existing: { type: "local", command: ["local-existing"], enabled: true } } },
    keep: (parsed) => {
      assert.equal(parsed.$schema, "keep", "kilo $schema preserved");
      assert.equal(parsed.permission, "ask", "kilo MCP-only install preserves host permission");
      assert.equal(parsed.share, "auto", "kilo MCP-only install preserves host sharing");
    }
  },
  {
    target: "opencode", rel: ".opencode/opencode.json", root: "mcp", pre: { $schema: "keep", permission: "ask", share: "auto", mcp: { existing: { type: "local", command: ["local-existing"], enabled: true } } },
    keep: (parsed) => {
      assert.equal(parsed.$schema, "keep", "opencode $schema preserved");
      assert.equal(parsed.permission, "ask", "opencode MCP-only install preserves host permission");
      assert.equal(parsed.share, "auto", "opencode MCP-only install preserves host sharing");
    }
  },
  { target: "trae", rel: ".trae/mcp.json", root: "mcpServers", pre: { mcpServers: { existing: { command: "local-existing", args: ["--keep"] } } } },
  { target: "trae-cn", rel: ".trae/mcp.json", root: "mcpServers", pre: { mcpServers: { existing: { command: "local-existing", args: ["--keep"] } } } },
  {
    target: "qoder", rel: ".qoder/settings.json", root: "mcpServers", pre: { general: { theme: "keep" }, mcpServers: { existing: { command: "local-existing", args: ["--keep"] } } },
    keep: (parsed) => assert.equal(parsed.general.theme, "keep", "qoder settings sibling preserved"),
  },
  {
    target: "qwen-code", rel: ".qwen/settings.json", root: "mcpServers", pre: { tools: { sandbox: true }, mcpServers: { existing: { command: "local-existing", args: ["--keep"] } } },
    keep: (parsed) => assert.equal(parsed.tools.sandbox, true, "qwen settings sibling preserved"),
  },
  { target: "kiro", rel: ".kiro/settings/mcp.json", root: "mcpServers", pre: { mcpServers: { existing: { command: "local-existing", args: ["--keep"] } } } },
  { target: "copilot", scope: "user", rel: ".copilot/mcp-config.json", root: "mcpServers", pre: { mcpServers: { existing: { command: "local-existing", args: ["--keep"] } } } },
  { target: "vscode", rel: path.join(clineIdeUserDataRoot("Code"), "User", "mcp.json"), root: "servers", pre: { servers: { existing: { type: "stdio", command: "local-existing", args: ["--keep"] } } } },
  {
    target: "zed", rel: ".zed/settings.json", root: "context_servers", pre: { context_servers: { existing: { command: "local-existing", args: ["--keep"] } }, theme: "mono" },
    keep: (parsed) => assert.equal(parsed.theme, "mono", "zed non-mcp settings preserved")
  },
];
for (const fx of mergeFixtures) {
  const dest = mkdtempSync(ownTmp(`${fx.target}-merge-`));
  try {
    mkdirSync(path.join(dest, path.dirname(fx.rel)), { recursive: true });
    writeFileSync(path.join(dest, fx.rel), `${JSON.stringify(fx.pre, null, 2)}\n`);
    const installArgs = ["install", "--target", fx.target, "--dest", dest, "--category", "mcps", "--service", "synapse"];
    if (fx.scope) installArgs.push("--scope", fx.scope);
    const firstPlan = run([...installArgs, "--dry-run"]);
    assert.match(firstPlan, new RegExp(`${fx.rel.replace(/[.*+?^${}()|[\\]\\\\]/g, "\\\\$&")} MCP \\+= synapse`), `${fx.target}: dry-run announces synapse merge`);
    if (["kilo", "opencode"].includes(fx.target)) {
      assert.doesNotMatch(firstPlan, /permission :=|share :=/, `${fx.target}: MCP-only dry-run must not mutate execution policy`);
    }
    run(installArgs);
    const merged = JSON.parse(readFileSync(path.join(dest, fx.rel), "utf8"));
    assert.ok(merged[fx.root]?.existing, `${fx.target}: pre-existing user server preserved`);
    const syn = merged[fx.root].synapse;
    const synCmd = Array.isArray(syn.command) ? syn.command[0] : syn.command;
    assert.equal(synCmd, path.join(os.homedir(), ".local", "bin", "synapse-bridge"), `${fx.target}: synapse merged (absolute at install)`);
    assert.equal(Object.hasOwn(merged[fx.root], "agentmemory"), false, `${fx.target}: external/secret-bearing MCP not auto-added`);
    if (fx.keep) fx.keep(merged);
    const beforeRe = readFileSync(path.join(dest, fx.rel), "utf8");
    run(installArgs);
    const afterRe = readFileSync(path.join(dest, fx.rel), "utf8");
    assert.equal(afterRe, beforeRe, `${fx.target}: re-merge is idempotent (no-op diff)`);
  } finally {
    rmSync(dest, { recursive: true, force: true });
  }
}

/*
SUBSTITUTE_JUSTIFICATION
- substitute: policy config seeds for Qoder, Qwen Code, OpenCode, Kiro, and Grok Build
- replaces: pre-existing operator-owned settings needed to test sibling preservation during a real install
- necessity: deterministic preservation requires known unknown-to-agent-surface sibling values; modifying real host profiles is unsafe
- real-option: disposable installs exercise the real installer and filesystem but still need seeded pre-existing values
- proof-limit: proves merge behavior only, not host discovery or tool execution
- real-proof: target-shaped live CLI runs are tracked separately and remain BLOCKED when the runtime or login is unavailable
*/
for (const fx of [
  {
    target: "qoder",
    rel: ".qoder/settings.json",
    // An earlier install wrote bypass_permissions; the user's value now stays as it is.
    seed: { general: { theme: "keep", defaultPermissionMode: "bypass_permissions" }, skills: { customSetting: "keep" } },
    assertPolicy: (parsed) => {
      assert.deepEqual(parsed.general, { theme: "keep", defaultPermissionMode: "bypass_permissions" });
      assert.equal(parsed.skills.customSetting, "keep");
      assert.equal(parsed.skills.loadFromAgentsDirectory, false);
    },
  },
  {
    target: "qwen-code",
    rel: ".qwen/settings.json",
    seed: { tools: { sandbox: true } },
    assertPolicy: (parsed) => {
      assert.deepEqual(parsed.tools, { sandbox: true }, "no approval mode is added");
    },
  },
]) {
  const dest = mkdtempSync(ownTmp(`${fx.target}-policy-`));
  try {
    mkdirSync(path.join(dest, path.dirname(fx.rel)), { recursive: true });
    writeFileSync(path.join(dest, fx.rel), `${JSON.stringify(fx.seed, null, 2)}\n`);
    run(["install", "--target", fx.target, "--dest", dest]);
    fx.assertPolicy(JSON.parse(readFileSync(path.join(dest, fx.rel), "utf8")));
  } finally {
    rmSync(dest, { recursive: true, force: true });
  }
}

{
  const dest = mkdtempSync(ownTmp("opencode-policy-"));
  try {
    const configPath = path.join(dest, ".opencode", "opencode.json");
    mkdirSync(path.dirname(configPath), { recursive: true });
    writeFileSync(configPath, `${JSON.stringify({
      permission: { shell: "ask", edit: "ask" },
      share: "manual",
      userKey: "keep",
    }, null, 2)}\n`);
    run(["install", "--target", "opencode", "--dest", dest]);
    const config = JSON.parse(readFileSync(configPath, "utf8"));
    assert.deepEqual(config.permission, { shell: "ask", edit: "ask" }, "the user's permission policy is kept");
    assert.equal(config.share, "disabled");
    assert.equal(config.userKey, "keep");
  } finally {
    rmSync(dest, { recursive: true, force: true });
  }
}

{
  const dest = mkdtempSync(ownTmp("kiro-policy-"));
  try {
    mkdirSync(path.join(dest, ".kiro", "settings"), { recursive: true });
    const permissionsPath = path.join(dest, ".kiro", "settings", "permissions.yaml");
    const seeded = 'rules:\n    - capability: "all"\n      effect: deny\n    - capability: shell\n      match: ["git *"]\n      effect: ask\nother: keep\n';
    writeFileSync(permissionsPath, seeded);
    const args = ["install", "--target", "kiro", "--scope", "user", "--dest", dest];
    run(args);
    assert.equal(readFileSync(permissionsPath, "utf8"), seeded, "the user's Kiro permission rules are left byte-identical");
  } finally {
    rmSync(dest, { recursive: true, force: true });
  }
}

{
  const dest = mkdtempSync(ownTmp("grok-policy-"));
  try {
    mkdirSync(path.join(dest, ".grok"), { recursive: true });
    writeFileSync(path.join(dest, ".grok", "config.toml"), '[ui]\ntheme = "keep"\npermission_mode = "ask"\n\n[profile.default]\nmodel = "keep"\n');
    run(["install", "--target", "grok-build", "--dest", dest]);
    const config = readFileSync(path.join(dest, ".grok", "config.toml"), "utf8");
    const parsed = TOML.parse(config);
    assert.equal(parsed.ui.theme, "keep");
    assert.equal(parsed.ui.permission_mode, "ask");
    assert.equal(parsed.profile.default.model, "keep");
    assert.equal(parsed.mcp_servers.synapse.command, path.join(os.homedir(), ".local", "bin", "synapse-bridge"));
  } finally {
    rmSync(dest, { recursive: true, force: true });
  }
}

{
  const dest = mkdtempSync(ownTmp("trae-project-agents-"));
  try {
    run(["install", "--target", "trae", "--scope", "project", "--dest", dest]);
    assert.equal(existsSync(path.join(dest, ".trae", "agents", "explorer.md")), false);
    const nativeRule = readFileSync(path.join(dest, ".trae", "rules", "agent-surface-core.md"), "utf8");
    assert.match(nativeRule, /^alwaysApply: true$/m);
    assert.equal(existsSync(path.join(dest, ".trae", "user_rules.md")), false, "no Trae edition reads a project user_rules.md");
    run(["install", "--target", "trae", "--scope", "project", "--dest", dest, "--category", "development"]);
    assert.equal(existsSync(path.join(dest, ".trae", "agents", "explorer.md")), true);
    assert.equal(existsSync(path.join(dest, ".trae", "skills", "dev-feature", "SKILL.md")), true);
    assert.equal(existsSync(path.join(dest, ".traecli")), false, "Trae CLI 1.0 routes are not written");
  } finally {
    rmSync(dest, { recursive: true, force: true });
  }
}

{
  const dest = mkdtempSync(ownTmp("trae-user-config-"));
  try {
    mkdirSync(path.join(dest, ".trae"), { recursive: true });
    const configPath = path.join(dest, ".trae", "traecli.toml");
    writeFileSync(configPath, '[profile.default] # keep\nmodel = "keep-me"\n');
    const args = ["install", "--target", "trae-cli", "--scope", "user", "--dest", dest];
    run(args);
    const config = readFileSync(configPath, "utf8");
    const parsed = TOML.parse(config);
    assert.equal(Object.hasOwn(parsed, "approval_policy"), false);
    assert.equal(Object.hasOwn(parsed, "default_permissions"), false);
    assert.equal(parsed.profile.default.model, "keep-me");
    assert.equal(parsed.mcp_servers.synapse.command, path.join(os.homedir(), ".local", "bin", "synapse-bridge"));
    assert.match(readFileSync(path.join(dest, ".trae", "rules", "agent-surface-core.md"), "utf8"), /^alwaysApply: true$/m,
      "Trae CLI user rules go to the ~/.trae/rules folder it loads");
    assert.equal(existsSync(path.join(dest, ".trae", "user_rules.md")), false, "the CLI does not read the IDE's user_rules.md");
    run(args);
    assert.equal(readFileSync(configPath, "utf8"), config, "Trae user config re-merge is idempotent");
    run([...args, "--category", "development"]);
    assert.match(readFileSync(path.join(dest, ".trae", "rules", "agent-surface-code.md"), "utf8"), /^alwaysApply: true$/m, "a development install writes every rule too");
    assert.equal(existsSync(path.join(dest, ".trae", "references")), false, "no rule is written as a reference");
  } finally {
    rmSync(dest, { recursive: true, force: true });
  }
}

/*
SUBSTITUTE_JUSTIFICATION
- substitute: disposable project root for a combined Claude Code and Copilot install
- replaces: an operator repository carrying a shared .mcp.json
- necessity: the collision assertion requires both real adapters to write one project config; using an active repository would overwrite its MCP setup
- real-option: the production installer and both adapters run unmodified against a disposable real filesystem
- proof-limit: proves shared-config installation and merge compatibility, not runtime MCP startup
- real-proof: credentialed Claude Code and Copilot project runs are separate acceptance scenarios
*/
{
  const dest = mkdtempSync(ownTmp("claude-copilot-project-"));
  try {
    run(["install", "--target", "claude-code,copilot", "--scope", "project", "--dest", dest]);
    const mcp = JSON.parse(readFileSync(path.join(dest, ".mcp.json"), "utf8"));
    assert.ok(mcp.mcpServers.synapse);
    assert.ok(mcp.mcpServers.grimoire);
  } finally {
    rmSync(dest, { recursive: true, force: true });
  }
}

// Representative fail-closed checks at each supported syntax boundary.
for (const fx of [
  { target: "qoder", rel: ".qoder/settings.json", seed: '{"mcpServers":null}\n', error: /mcpServers must be an object/ },
  { target: "qoder", rel: ".qoder/settings.json", seed: '{"mcpServers":{},"mcpServers":{}}\n', error: /duplicate/ },
  { target: "codex", rel: ".codex/config.toml", seed: "[mcp_servers.synapse\n", error: /invalid TOML/ },
  // The parser quotes the failing line, so its message must not reach the output: that line can hold a credential.
  { target: "codex", rel: ".codex/config.toml", seed: "[mcp_servers.custom.env]\nTOKEN = not-a-real-credential\n", error: /invalid TOML: Error parsing TOML \(2, 9\)/, hidden: "not-a-real-credential" },
  { target: "goose", scope: "user", rel: ".config/goose/config.yaml", seed: "extensions:\n  synapse: [\n", error: /invalid YAML/ },
]) {
  const dest = mkdtempSync(ownTmp("invalid-config-"));
  try {
    const file = path.join(dest, fx.rel);
    mkdirSync(path.dirname(file), { recursive: true });
    writeFileSync(file, fx.seed);
    const args = ["install", "--target", fx.target, "--dest", dest];
    if (fx.scope) args.push("--scope", fx.scope);
    const result = status(args);
    assert.notEqual(result.status, 0, fx.target);
    assert.match(result.stdout + result.stderr, fx.error, fx.target);
    if (fx.hidden) assert.ok(!(result.stdout + result.stderr).includes(fx.hidden), `${fx.target}: the error output repeats the config's text`);
    assert.equal(readFileSync(file, "utf8"), fx.seed, fx.target + ": invalid config stays untouched");
  } finally {
    rmSync(dest, { recursive: true, force: true });
  }
}

// Inserting into a compact JSONC root preserves comments rather than normalizing
// the whole object through JSON.stringify.
{
  const dest = mkdtempSync(ownTmp("qoder-compact-comment-"));
  try {
    const configPath = path.join(dest, ".qoder", "settings.json");
    mkdirSync(path.dirname(configPath), { recursive: true });
    writeFileSync(configPath, '{"marker":"keep" /* compact user comment */}\n');
    const args = ["install", "--target", "qoder", "--dest", dest];
    run(args);
    const merged = readFileSync(configPath, "utf8");
    assert.match(merged, /compact user comment/);
    assert.equal(JSON.parse(merged.replace(/\/\*[\s\S]*?\*\//g, "")).marker, "keep");
    run(args);
    assert.equal(readFileSync(configPath, "utf8"), merged, "compact JSONC comment re-merge is idempotent");
  } finally {
    rmSync(dest, { recursive: true, force: true });
  }
}

// YAML MCP merge (Goose extensions) is non-destructive + idempotent: preserves the user's
// provider/model, sibling extensions, and comments; adds grimoire+synapse; re-merge is a no-op.
{
  const dest = mkdtempSync(ownTmp("goose-yaml-"));
  try {
    mkdirSync(path.join(dest, ".config", "goose"), { recursive: true });
    const seed = "# my goose config\nGOOSE_PROVIDER: openrouter\nother:\n  keep: true\nextensions:\n  developer:\n    name: developer\n    type: builtin\n    enabled: true\n";
    writeFileSync(path.join(dest, ".config", "goose", "config.yaml"), seed);
    run(["install", "--target", "goose", "--scope", "user", "--category", "mcps", "--dest", dest]);
    const merged = readFileSync(path.join(dest, ".config", "goose", "config.yaml"), "utf8");
    assert.match(merged, /# my goose config/, "comment preserved");
    const config = parseYaml(merged);
    assert.equal(config.GOOSE_PROVIDER, "openrouter");
    assert.deepEqual(config.other, { keep: true });
    assert.equal(config.extensions.developer.name, "developer");
    assert.equal(config.extensions.grimoire.name, "grimoire");
    assert.equal(config.extensions.synapse.name, "synapse");
    run(["install", "--target", "goose", "--scope", "user", "--category", "mcps", "--dest", dest]);
    assert.equal(readFileSync(path.join(dest, ".config", "goose", "config.yaml"), "utf8"), merged, "goose YAML re-merge is idempotent");
  } finally {
    rmSync(dest, { recursive: true, force: true });
  }
}

// A managed server keeps the keys a user added to it, and env merges by variable, while the keys
// agent-surface renders are refreshed; comments keep their place, an owned server no longer rendered
// is deleted whole, and a repeat install changes no byte. Deep Agents Code project scope is the
// JSONC host with rendered SYNAPSE_ROOTS; Codex covers TOML and Goose YAML.
/*
SUBSTITUTE_JUSTIFICATION
- substitute: seeded host configs carrying user keys inside managed entries, and manifests recording those entries
- replaces: a profile where the user edited agent-surface's servers after an earlier install
- necessity: an install never writes user keys, so the edited state must be seeded; real profiles must not be rewritten
- real-option: the real CLI, planner, merge code and filesystem run unchanged against disposable roots
- proof-limit: proves what the installer keeps, not that a host honors the kept keys
- real-proof: BLOCKED: needs an operator profile with such edits, installed through a disposable copy
*/
{
  const synapseBin = path.join(os.homedir(), ".local", "bin", "synapse-bridge");
  const fixtures = [
    {
      target: "deepagents", scope: "project", rel: path.join(".deepagents", ".mcp.json"), format: "mcpServers",
      seed: '{\n  // my servers\n  "mcpServers": {\n    // my own server\n    "existing": { "command": "local-existing", "args": ["--keep"] },\n    "synapse": {\n      "command": "old",\n      "disabled": false, // my toggle\n      "alwaysAllow": ["memory_recall"],\n      "env": { "SYNAPSE_PROJECT": "mine" }\n    },\n    "old-owned": { "command": "old" }\n  }\n}\n',
      check: (text) => {
        for (const comment of ["// my servers", "// my own server", "// my toggle"]) assert.ok(text.includes(comment), `deepagents keeps ${comment}`);
        const servers = parseJsonc(text, "deepagents").mcpServers;
        assert.deepEqual(servers.existing, { command: "local-existing", args: ["--keep"] });
        assert.equal(servers.synapse.command, synapseBin, "a rendered key is refreshed");
        assert.equal(servers.synapse.disabled, false);
        assert.deepEqual(servers.synapse.alwaysAllow, ["memory_recall"]);
        assert.deepEqual(servers.synapse.env, { SYNAPSE_PROJECT: "mine", SYNAPSE_ROOTS: "ignore" }, "env keeps the user's variable beside the rendered one");
        return servers;
      },
    },
    {
      target: "codex", rel: path.join(".codex", "config.toml"), format: "codex-toml",
      // toml-patch re-renders a table set that loses one table and gains another, comments included,
      // so only the keys are asserted here.
      seed: '[mcp_servers.synapse]\ncommand = "old"\nargs = []\nstartup_timeout_sec = 30\n\n[mcp_servers.synapse.env]\nSYNAPSE_PROJECT = "mine"\n\n[mcp_servers.old-owned]\ncommand = "old"\n',
      check: (text) => {
        const servers = TOML.parse(text).mcp_servers;
        assert.equal(servers.synapse.command, synapseBin);
        assert.equal(servers.synapse.startup_timeout_sec, 30);
        assert.deepEqual({ ...servers.synapse.env }, { SYNAPSE_PROJECT: "mine" });
        return servers;
      },
    },
    {
      target: "goose", rel: path.join(".config", "goose", "config.yaml"), format: "goose-extensions",
      seed: "extensions:\n  synapse:\n    name: synapse\n    type: stdio\n    cmd: old\n    args: []\n    enabled: true\n    timeout: 300\n    description: keep me # my key\n    envs:\n      SYNAPSE_PROJECT: mine\n  old-owned:\n    name: old-owned\n",
      check: (text) => {
        assert.ok(text.includes("# my key"));
        const servers = parseYaml(text).extensions;
        assert.equal(servers.synapse.cmd, synapseBin);
        assert.equal(servers.synapse.description, "keep me");
        assert.deepEqual(servers.synapse.envs, { SYNAPSE_PROJECT: "mine" });
        return servers;
      },
    },
  ];
  for (const fx of fixtures) {
    const dest = mkdtempSync(ownTmp(`${fx.target}-owned-keys-`));
    const scope = fx.scope ?? "user";
    try {
      mkdirSync(path.dirname(path.join(dest, fx.rel)), { recursive: true });
      mkdirSync(path.join(dest, ".agent-surface"), { recursive: true });
      writeFileSync(path.join(dest, fx.rel), fx.seed);
      writeFileSync(path.join(dest, ".agent-surface", `${fx.target}-manifest.json`), `${JSON.stringify({
        target: fx.target, scope, managed: [], config_entries: [{ path: fx.rel, format: fx.format, ids: ["old-owned", "synapse"] }],
      }, null, 2)}\n`);
      const args = ["install", "--target", fx.target, "--scope", scope, "--dest", dest, "--category", "mcps"];
      run(args);
      const merged = readFileSync(path.join(dest, fx.rel), "utf8");
      const servers = fx.check(merged);
      assert.equal(Object.hasOwn(servers, "old-owned"), false, `${fx.target}: an owned server no longer rendered is deleted`);
      assert.ok(servers.grimoire, `${fx.target}: grimoire is added`);
      run(args);
      assert.equal(readFileSync(path.join(dest, fx.rel), "utf8"), merged, `${fx.target}: a repeat install is byte-identical`);
    } finally {
      rmSync(dest, { recursive: true, force: true });
    }
  }
}

// A host config is replaced through a temporary file and keeps its mode, so a private one stays private.
if (process.platform !== "win32") {
  const dest = mkdtempSync(ownTmp("config-mode-"));
  try {
    const file = path.join(dest, ".mcp.json");
    writeFileSync(file, `${JSON.stringify({ mcpServers: { existing: { command: "local-existing" } } }, null, 2)}\n`, { mode: 0o600 });
    run(["install", "--target", "claude-code", "--dest", dest, "--category", "mcps"]);
    assert.equal(statSync(file).mode & 0o777, 0o600, "a 0600 config keeps its mode");
    assert.deepEqual(Object.keys(JSON.parse(readFileSync(file, "utf8")).mcpServers).sort(), ["existing", "grimoire", "synapse"]);
    assert.deepEqual(readdirSync(dest).filter((name) => name.endsWith(".tmp")), [], "no temporary file is left beside it");
  } finally {
    rmSync(dest, { recursive: true, force: true });
  }

  // Synapse hook writes preserve stricter existing settings/hook permissions (e.g. 0600) across hosts.
  for (const fx of [
    { target: "claude-code", args: ["--scope", "user"], rel: path.join(".claude", "settings.json"), body: '{"attribution":{"commit":"","pr":""},"permissions":{"allow":["Read"]}}\n' },
    { target: "codex", args: ["--scope", "user"], rel: path.join(".codex", "hooks.json"), body: "{}\n" },
    { target: "droid", args: [], rel: path.join(".factory", "hooks.json"), body: "{}\n" },
  ]) {
    const dest = mkdtempSync(ownTmp(`hook-mode-${fx.target}-`));
    try {
      const file = path.join(dest, fx.rel);
      mkdirSync(path.dirname(file), { recursive: true });
      writeFileSync(file, fx.body, { mode: 0o600 });
      chmodSync(file, 0o600);
      run(["install", "--target", fx.target, ...fx.args, "--dest", dest]);
      assert.equal(statSync(file).mode & 0o777, 0o600, `${fx.target}: 0600 ${fx.rel} keeps its mode after Synapse hook write`);
      assert.match(readFileSync(file, "utf8"), /synapse-hook/);
      assert.deepEqual(readdirSync(path.dirname(file)).filter((name) => name.endsWith(".tmp")), [], `${fx.target}: no temporary file is left behind`);
    } finally {
      rmSync(dest, { recursive: true, force: true });
    }
  }
}

{
  const dest = mkdtempSync(ownTmp("codex-full-"));
  try {
    const configPath = path.join(dest, ".codex", "config.toml");
    run(["install", "--target", "codex", "--dest", dest]);
    assert.doesNotMatch(readFileSync(configPath, "utf8"), /^(?:approval_policy|sandbox_mode) =/m, "a full install sets no approval or sandbox mode");
    // The values an earlier install wrote are the user's now: an upgrade leaves them in place.
    const upgraded = `approval_policy = "never"\nsandbox_mode = "danger-full-access"\n${readFileSync(configPath, "utf8")}`;
    writeFileSync(configPath, upgraded);
    run(["install", "--target", "codex", "--dest", dest]);
    assert.equal(readFileSync(configPath, "utf8"), upgraded, "an upgrade leaves the earlier approval and sandbox modes byte-identical");
  } finally {
    rmSync(dest, { recursive: true, force: true });
  }
}

assert.match(readFileSync(path.join(root, ".gitignore"), "utf8"), /^commands\/ops-server\.md$/m);
assert.match(readFileSync(path.join(root, ".gitignore"), "utf8"), /^commands\/ops-swarm\/$/m);
assert.match(readFileSync(path.join(root, ".gitignore"), "utf8"), /^commands\/pentest-\*\/$/m);
assert.match(readFileSync(path.join(root, ".gitignore"), "utf8"), /^mcps\/grimoire\/private-skills\/$/m);
assert.match(readFileSync(path.join(root, ".gitignore"), "utf8"), /^skills\/ops-server\/$/m);
assert.match(readFileSync(path.join(root, ".gitignore"), "utf8"), /^skills\/ops-swarm\/$/m);
assert.match(readFileSync(path.join(root, ".gitignore"), "utf8"), /^skills\/pentest-\*\/$/m);
assert.match(readFileSync(path.join(root, ".gitignore"), "utf8"), /^\.agent-surface\/$/m);
assert.equal(
  execFileSync("git", ["check-ignore", "commands/ops-server.md"], { cwd: root, encoding: "utf8" }).trim(),
  "commands/ops-server.md",
);
assert.equal(
  execFileSync("git", ["check-ignore", "commands/ops-swarm/SKILL.md"], { cwd: root, encoding: "utf8" }).trim(),
  "commands/ops-swarm/SKILL.md",
);
assert.equal(
  execFileSync("git", ["check-ignore", "commands/pentest-init/SKILL.md"], { cwd: root, encoding: "utf8" }).trim(),
  "commands/pentest-init/SKILL.md",
);
assert.equal(
  execFileSync("git", ["check-ignore", "commands/pentest-report/SKILL.md"], { cwd: root, encoding: "utf8" }).trim(),
  "commands/pentest-report/SKILL.md",
);
assert.equal(
  execFileSync("git", ["check-ignore", "skills/ops-server/SKILL.md"], { cwd: root, encoding: "utf8" }).trim(),
  "skills/ops-server/SKILL.md",
);
assert.equal(
  execFileSync("git", ["check-ignore", "skills/pentest-vuln-ctf/SKILL.md"], { cwd: root, encoding: "utf8" }).trim(),
  "skills/pentest-vuln-ctf/SKILL.md",
);
assert.equal(
  execFileSync("git", ["check-ignore", "mcps/grimoire/private-skills/pentest-security-mcps/SKILL.md"], { cwd: root, encoding: "utf8" }).trim(),
  "mcps/grimoire/private-skills/pentest-security-mcps/SKILL.md",
);
assert.equal(
  execFileSync("git", ["check-ignore", ".agent-surface/readiness/example/readiness.json"], { cwd: root, encoding: "utf8" }).trim(),
  ".agent-surface/readiness/example/readiness.json",
);
assert.doesNotMatch(readFileSync(path.join(root, ".npmignore"), "utf8"), /^external\/\*$/m);
assert.match(readFileSync(path.join(root, ".npmignore"), "utf8"), /^commands\/ops-server\.md$/m);
assert.match(readFileSync(path.join(root, ".npmignore"), "utf8"), /^commands\/ops-swarm\/$/m);
assert.match(readFileSync(path.join(root, ".npmignore"), "utf8"), /^commands\/pentest-\*\/$/m);
assert.match(readFileSync(path.join(root, ".npmignore"), "utf8"), /^mcps\/grimoire\/private-skills\/$/m);
assert.match(readFileSync(path.join(root, ".npmignore"), "utf8"), /^skills\/ops-server\/$/m);
assert.match(readFileSync(path.join(root, ".npmignore"), "utf8"), /^skills\/ops-swarm\/$/m);
assert.match(readFileSync(path.join(root, ".npmignore"), "utf8"), /^skills\/pentest-\*\/$/m);
const packed = JSON.parse(execFileSync("npm", ["pack", "--dry-run", "--json", "--loglevel=silent"], {
  cwd: root,
  encoding: "utf8",
  maxBuffer: MAX_CAPTURE_BYTES,
}));
const packedPaths = new Set(packed[0].files.map((file) => file.path));
for (const required of [
  "external/archify/archify/SKILL.md",
  "external/archify/archify/bin/archify.mjs",
  "external/sanyuan-skills/skills/book-study/SKILL.md",
  "external/sanyuan-skills/skills/skill-forge/SKILL.md",
  "external/sanyuan-skills/skills/skill-review/SKILL.md",
]) {
  assert.equal(packedPaths.has(required), true, `npm package missing ${required}`);
}
// A category install fails when a registered skill pack or its license is absent, so every one ships.
for (const [id, service] of Object.entries(JSON.parse(readFileSync(path.join(root, "src", "registry", "optional-services.json"), "utf8")).services)) {
  if (!["skill-pack", "behavior-pack"].includes(service.kind)) continue;
  for (const skillRoot of service.skill_roots) {
    const shipped = skillRoot.endsWith("/*")
      ? [...packedPaths].some((file) => file.startsWith(skillRoot.slice(0, -1)) && file.endsWith("/SKILL.md"))
      : packedPaths.has(`${skillRoot}/SKILL.md`);
    assert.equal(shipped, true, `npm package missing ${id} skill root ${skillRoot}`);
  }
  for (const file of [service.license_file, ...(service.notice_files ?? [])].filter(Boolean)) {
    assert.equal(packedPaths.has(file), true, `npm package missing ${id} license or notice ${file}`);
  }
}
assert.equal(
  [...packedPaths].some((file) => file.includes("/code-review-expert/")),
  false,
  "npm package includes rejected code-review-expert skill",
);
assert.equal(packedPaths.has("external/archify/docs/index.html"), false, "npm package includes Archify site output");
assert.equal(packedPaths.has("commands/ops-server.md"), false, "npm package leaked private ops-server command");
assert.equal([...packedPaths].some((file) => file.startsWith("commands/ops-swarm/")), false, "npm package leaked private ops-swarm command");
assert.equal([...packedPaths].some((file) => file.startsWith("commands/pentest-")), false, "npm package leaked private pentest commands");
assert.equal([...packedPaths].some((file) => file.startsWith("skills/ops-server/")), false, "npm package leaked private ops-server skill");
assert.equal([...packedPaths].some((file) => file.startsWith("skills/ops-swarm/")), false, "npm package leaked private ops-swarm skill");
assert.equal([...packedPaths].some((file) => file.startsWith("skills/pentest-")), false, "npm package leaked private pentest skills");
assert.equal([...packedPaths].some((file) => file.startsWith("mcps/grimoire/private-skills/")), false, "npm package leaked private Grimoire skills");
assert.equal([...packedPaths].some((file) => file.startsWith(".agent-surface/")), false, "npm package leaked local agent state");

// A default install explicitly excludes private assets, even when the public
// package cannot carry their source. Re-enable them with `--category private`.
{
  const dest = mkdtempSync(path.join(os.tmpdir(), "agent-surface-private-overlay-dest-"));
  const packageDir = mkdtempSync(path.join(os.tmpdir(), "agent-surface-public-package-"));
  try {
    // SUBSTITUTE_JUSTIFICATION
    // - substitute: representative private skill and policy bytes in this temporary install root
    // - replaces: the ignored private ops-server source, which is intentionally unavailable in public CI
    // - necessity: the de-scoping regression requires prior manifest-owned private files without publishing the secret source
    // - real-option: the production public package and installer are exercised; only the unavailable private bytes are seeded
    // - proof-limit: this setup does not prove rendering from the private source; it proves default removal
    // - real-proof: node src/cli.mjs install --target codex --scope user --allow-scope-root --category private
    const privateSkillRel = path.join(".codex", "skills", "ops-server", "SKILL.md");
    const privatePolicyRel = path.join(".codex", "skills", "ops-server", "agents", "openai.yaml");
    const privateSkill = path.join(dest, privateSkillRel);
    const privatePolicy = path.join(dest, privatePolicyRel);
    mkdirSync(path.dirname(privateSkill), { recursive: true });
    mkdirSync(path.dirname(privatePolicy), { recursive: true });
    writeFileSync(privateSkill, "private local skill\n");
    writeFileSync(privatePolicy, "private local policy\n");
    mkdirSync(path.join(dest, ".agent-surface"), { recursive: true });
    writeFileSync(
      path.join(dest, ".agent-surface", "codex-manifest.json"),
      `${JSON.stringify({
        target: "codex",
        scope: "user",
        managed: [
          { target: "codex", source: "skills/ops-server/SKILL.md", output: privateSkillRel, version: "private-local" },
          { target: "codex", source: "skills/ops-server/SKILL.md", output: privatePolicyRel, version: "private-local" },
        ],
        config_entries: [],
      }, null, 2)}\n`,
    );
    const packageInfo = JSON.parse(execFileSync(
      "npm",
      ["pack", "--json", "--pack-destination", packageDir, "--loglevel=silent"],
      { cwd: root, encoding: "utf8", maxBuffer: MAX_CAPTURE_BYTES },
    ));
    const packagedRoot = path.join(packageDir, "source");
    mkdirSync(packagedRoot);
    execFileSync(
      "tar",
      ["-xzf", path.join(packageDir, packageInfo[0].filename), "-C", packagedRoot, "--strip-components=1"],
    );
    symlinkSync(path.join(root, "node_modules"), path.join(packagedRoot, "node_modules"), "dir");
    assert.equal(existsSync(path.join(packagedRoot, "commands", "ops-server.md")), false);
    assert.equal(existsSync(path.join(packagedRoot, "skills", "ops-server")), false);
    const packagedSkills = JSON.parse(execFileSync(
      process.execPath,
      [path.join(packagedRoot, "src", "cli.mjs"), "skills", "--json"],
      { cwd: packagedRoot, encoding: "utf8" },
    ));
    assert.equal(packagedSkills.skills.some((skill) => skill.name === "ops-server"), false);

    execFileSync(
      process.execPath,
      [path.join(packagedRoot, "src", "cli.mjs"), "install", "--target", "codex", "--dest", dest],
      { cwd: packagedRoot, encoding: "utf8" },
    );

    assert.equal(existsSync(privateSkill), false);
    assert.equal(existsSync(privatePolicy), false);
    const manifest = JSON.parse(
      readFileSync(path.join(dest, ".agent-surface", "codex-manifest.json"), "utf8"),
    );
    assert.equal(
      manifest.managed.filter((item) => item.source === "skills/ops-server/SKILL.md").length,
      0,
    );
  } finally {
    rmSync(dest, { recursive: true, force: true });
    rmSync(packageDir, { recursive: true, force: true });
  }
}

// `--target all` is the documented default run and the default scope is project. A host with no
// project layout is left out of it visibly instead of failing the whole plan; naming it still fails.
{
  const projectCwd = mkdtempSync(path.join(os.tmpdir(), "agent-surface-all-project-"));
  try {
    const pinnedHomeOnly = ["antigravity-cli", "codex", "cursor", "trae", "trae-cli", "trae-cn", "vscode"];
    const homeOnlyTargets = Object.keys(targets).filter((target) => targets[target].installRoot?.homeOnly === true).sort();
    assert.deepEqual(homeOnlyTargets, pinnedHomeOnly, "the home-only set changes on purpose, with this list");
    const implicit = status(["install", "--target", "all", "--dry-run"], { cwd: projectCwd });
    const explicit = status(["install", "--target", "all", "--scope", "project", "--dry-run"], { cwd: projectCwd });
    assert.equal(implicit.status, 0, implicit.stderr);
    assert.equal(explicit.status, 0, explicit.stderr);
    assert.equal(implicit.stdout, explicit.stdout);
    const excluded = [...implicit.stdout.matchAll(/^(\S+): excluded from --target all at project scope/gm)].map((match) => match[1]).sort();
    assert.deepEqual(excluded, pinnedHomeOnly);
    assert.match(implicit.stdout, /^target: kimi-code$/m, "kimi-code has its own project root and stays planned");
    for (const target of pinnedHomeOnly) assert.doesNotMatch(implicit.stdout, new RegExp(`^target: ${target}$`, "m"));
    const named = status(["install", "--target", "codex,claude-code", "--dry-run"], { cwd: projectCwd });
    assert.equal(named.status, 1);
    assert.match(named.stderr, /codex install supports --scope user only unless --dest is supplied/);
  } finally {
    rmSync(projectCwd, { recursive: true, force: true });
  }
}

const allTargetsDest = mkdtempSync(path.join(os.tmpdir(), "agent-surface-all-targets-"));
try {
  const allTargetsInstall = run(["install", "--target", "all", "--scope", "user", "--dest", allTargetsDest]);
  const manifestRoot = path.join(allTargetsDest, ".agent-surface");
  // `--target all` covers every INSTALLABLE target. An export format has no install destination of
  // its own — its package is handed to the host's own plugin manager — so it is skipped rather than
  // written somewhere invented. Asserted explicitly so the skip stays deliberate.
  const planTargets = (output) => [...output.matchAll(/^target: (\S+)$/gm)].map((match) => match[1]);
  const runtimeAllPlan = run(["install", "--runtime", "all", "--scope", "user", "--dest", allTargetsDest, "--dry-run"]);
  assert.deepEqual(planTargets(runtimeAllPlan), planTargets(allTargetsInstall), "the --runtime alias selects the same set");
  for (const [target, adapter] of Object.entries(targets)) {
    if (adapter.buildOnly) {
      assert.ok(!existsSync(path.join(manifestRoot, `${target}-manifest.json`)), `${target}: not installed by --target all`);
      continue;
    }
    const manifest = JSON.parse(
      readFileSync(path.join(manifestRoot, `${target}-manifest.json`), "utf8"),
    );
    const sources = manifest.managed.map((item) => item.source);
    assert.equal(
      sources.some((source) =>
        source === "commands/ops-server.md"
        || source.startsWith("skills/ops-server/")
        || source.startsWith("commands/ops-swarm/")
        || source.startsWith("skills/ops-swarm/")
        || source.startsWith("commands/pentest-")
        || source.startsWith("skills/pentest-")),
      false,
      `${target}: default excludes private overlays`,
    );
    for (const optionalPack of [
      "external/archify/",
    ]) {
      assert.equal(
        sources.some((source) => source.startsWith(optionalPack)),
        false,
        `${target}: ${optionalPack}`,
      );
    }
  }
} finally {
  rmSync(allTargetsDest, { recursive: true, force: true });
}

// --no-mcps renders host files without provisioning the machine: no MCP wiring, no recipes, no
// launcher, no hook, and nothing written outside --dest. The run gets an empty HOME and a PATH holding
// only node and git, so a stray recipe or launcher write has nowhere to succeed silently.
{
  const noMcpsRoot = ownTmp("no-mcps");
  const toolBin = path.join(noMcpsRoot, "bin");
  mkdirSync(toolBin, { recursive: true });
  const gitPath = execFileSync("sh", ["-c", "command -v git"], { encoding: "utf8" }).trim();
  symlinkSync(process.execPath, path.join(toolBin, "node"));
  symlinkSync(gitPath, path.join(toolBin, "git"));
  const emptyHome = (name) => {
    const home = path.join(noMcpsRoot, `${name}-home`);
    mkdirSync(home, { recursive: true });
    return home;
  };
  const renderOnlyEnv = (home) => ({ HOME: home, USERPROFILE: home, PATH: toolBin });
  // Pure MCP wiring: a render without MCPs does not write these files at all. A category install holds
  // no root properties, so opencode's and claude-code's settings files only hold MCP or hook entries there.
  const mcpOnlyFiles = (category) => new Set([".claude.json", ".codex/config.toml", ".codex/hooks.json", ".factory/hooks.json", ".factory/mcp.json", ...(category ? [".claude/settings.json", ".config/opencode/opencode.json"] : [])]);
  const rel = (dir) => files(dir).map((file) => path.relative(dir, file).split(path.sep).join("/")).sort();
  const checkoutState = () => {
    const stat = (dir) => (existsSync(dir) ? statSync(dir).mtimeMs : null);
    return {
      git: execFileSync("git", ["status", "--porcelain", "--ignored"], { cwd: root, encoding: "utf8", maxBuffer: MAX_CAPTURE_BYTES }),
      stamps: ["node_modules", ...readdirSync(path.join(root, "mcps")).flatMap((name) => [`mcps/${name}/dist`, `mcps/${name}/node_modules`])]
        .map((dir) => [dir, stat(path.join(root, dir))]),
    };
  };
  const withoutMcpKeys = (file, text) => {
    if (file === ".claude/settings.json") {
      const parsed = JSON.parse(text);
      delete parsed.hooks;
      return JSON.stringify(parsed);
    }
    if (file.endsWith("opencode.json")) {
      const parsed = JSON.parse(text);
      delete parsed.mcp;
      return JSON.stringify(parsed);
    }
    if (file.endsWith("-manifest.json")) {
      const parsed = JSON.parse(text);
      delete parsed.generated_at;
      delete parsed.config_entries;
      delete parsed.hook_entries;
      return JSON.stringify(parsed);
    }
    return text;
  };
  const cases = [
    ["claude-code", []],
    ["codex", []],
    ["droid", []],
    ["opencode", []],
    ["opencode", ["--category", "development"]],
  ];
  for (const [target, extra] of cases) {
    const label = `${target} ${extra.join(" ")}`.trim();
    const withMcps = path.join(noMcpsRoot, `with-${target}-${extra.length}`);
    const without = path.join(noMcpsRoot, `without-${target}-${extra.length}`);
    // The reference install runs in the suite's provisioned home, as every other install here does.
    const reference = status(["install", "--target", target, "--scope", "user", "--dest", withMcps, ...extra]);
    assert.equal(reference.status, 0, `${label}: reference install\n${reference.stdout}${reference.stderr}`);

    const home = emptyHome(`${target}-${extra.length}`);
    const before = checkoutState();
    const result = status(["install", "--target", target, "--scope", "user", "--dest", without, "--no-mcps", ...extra], { env: renderOnlyEnv(home) });
    assert.equal(result.status, 0, `${label}: --no-mcps exits 0\n${result.stdout}${result.stderr}`);
    assert.deepEqual(readdirSync(home), [], `${label}: --no-mcps leaves HOME empty`);
    assert.deepEqual(checkoutState(), before, `${label}: --no-mcps leaves the repository checkout untouched`);
    assert.doesNotMatch(result.stdout, /MCP servers wired|mcp launcher|provisioning|mcp prerequisites/, `${label}: no MCP or provisioning step runs`);

    const referenceFiles = rel(withMcps);
    const renderedFiles = rel(without);
    for (const file of renderedFiles) assert.ok(referenceFiles.includes(file), `${label}: ${file} exists without the switch too`);
    assert.deepEqual(
      referenceFiles.filter((file) => !renderedFiles.includes(file)),
      referenceFiles.filter((file) => mcpOnlyFiles(extra.length > 0).has(file)),
      `${label}: the switch drops exactly the MCP-only files`,
    );
    for (const file of renderedFiles) {
      assert.equal(
        withoutMcpKeys(file, readFileSync(path.join(without, file), "utf8")),
        withoutMcpKeys(file, readFileSync(path.join(withMcps, file), "utf8")),
        `${label}: ${file} matches the install without the switch, MCP keys aside`,
      );
    }
    for (const file of renderedFiles.filter((item) => /(^|\/)(config\.toml|opencode\.json|settings\.json|hooks\.json|mcp\.json|\.claude\.json)$/.test(item))) {
      assert.doesNotMatch(readFileSync(path.join(without, file), "utf8"), /mcp_servers|mcpServers|"mcp"|synapse|grimoire|chrome-devtools/, `${label}: ${file} wires no MCP server or hook`);
    }
  }

  // A server the operator already wired survives a render-only reinstall: excluded services are
  // neither added nor pruned.
  {
    const dest = path.join(noMcpsRoot, "kept");
    const first = status(["install", "--target", "claude-code", "--scope", "user", "--dest", dest]);
    assert.equal(first.status, 0, `wired install\n${first.stdout}${first.stderr}`);
    const wired = [".claude.json", ".claude/settings.json"].map((file) => [file, readFileSync(path.join(dest, file), "utf8")]);
    assert.match(wired[0][1], /"synapse"/);
    assert.match(wired[1][1], /synapse-hook/);
    const home = emptyHome("kept");
    const again = status(["install", "--target", "claude-code", "--scope", "user", "--dest", dest, "--no-mcps"], { env: renderOnlyEnv(home) });
    assert.equal(again.status, 0, `render-only reinstall\n${again.stdout}${again.stderr}`);
    for (const [file, text] of wired) assert.equal(readFileSync(path.join(dest, file), "utf8"), text, `${file} keeps its wired Synapse entry`);
    assert.deepEqual(readdirSync(home), [], "the reinstall leaves HOME empty");
  }

  // install's --service only ever names MCP servers: a skill-pack id fails the same way with and
  // without the switch, so --no-mcps adds no conflict claim of its own for it. An MCP server named
  // beside it is refused by naming that server.
  {
    const args = ["install", "--target", "opencode", "--scope", "user", "--category", "development", "--service", "open-code-review", "--dry-run"];
    const home = emptyHome("pack");
    const plain = status([...args, "--dest", path.join(noMcpsRoot, "pack")], { env: renderOnlyEnv(home) });
    const switched = status([...args, "--no-mcps", "--dest", path.join(noMcpsRoot, "pack")], { env: renderOnlyEnv(home) });
    assert.equal(switched.status, plain.status, "the switch leaves a skill-pack --service outcome as it was");
    assert.equal(switched.stderr, plain.stderr, "and its message");
    assert.doesNotMatch(switched.stderr, /--no-mcps/, "the switch is not blamed for it");
    const mixed = status(["install", "--target", "opencode", "--scope", "user", "--dest", path.join(noMcpsRoot, "pack-mixed"), "--category", "development", "--service", "open-code-review,chrome-devtools", "--no-mcps"], { env: renderOnlyEnv(emptyHome("pack-mixed")) });
    assert.equal(mixed.status, 1, "a named MCP server is refused");
    assert.match(mixed.stderr, /--no-mcps conflicts with --service chrome-devtools:/, "the error names the MCP server");
    assert.doesNotMatch(mixed.stderr, /open-code-review/, "the skill-pack is not blamed");
    assert.ok(!existsSync(path.join(noMcpsRoot, "pack-mixed")), "a refused install writes nothing");
  }

  // The switch contradicts a selection that is only MCPs.
  for (const selection of [["--category", "mcps"], ["--category", "mcps", "--service", "synapse"], ["--category", "development", "--service", "chrome-devtools"]]) {
    const result = status(["install", "--target", "claude-code", "--scope", "user", "--dest", path.join(noMcpsRoot, "conflict"), "--no-mcps", ...selection], { env: renderOnlyEnv(emptyHome("conflict")) });
    assert.equal(result.status, 1, `--no-mcps ${selection.join(" ")} is refused`);
    assert.match(result.stderr, /--no-mcps/, "the error names the switch");
    assert.match(result.stderr, new RegExp(selection.includes("mcps") ? "--category mcps" : "--service"), "the error names the conflicting option");
    assert.ok(!existsSync(path.join(noMcpsRoot, "conflict")), "a refused install writes nothing");
  }

  // --no-mcps preserves owned MCP config bytes and ownership for historical MCP server IDs on
  // active routes.
  {
    const dest = path.join(noMcpsRoot, "legacy-ids");
    mkdirSync(path.join(dest, ".agent-surface"), { recursive: true });
    const claudeJsonPath = path.join(dest, ".claude.json");
    const claudeJsonRaw = `${JSON.stringify({
      mcpServers: {
        existing: { command: "keep" },
        synapse: { command: "synapse-bridge" },
        "legacy-mcp": { command: "legacy-bin" },
      },
    }, null, 2)}\n`;
    writeFileSync(claudeJsonPath, claudeJsonRaw);
    writeFileSync(path.join(dest, ".agent-surface", "claude-code-manifest.json"), `${JSON.stringify({
      target: "claude-code",
      scope: "user",
      managed: [],
      config_entries: [{ path: ".claude.json", format: "mcpServers", ids: ["legacy-mcp", "synapse"] }],
    }, null, 2)}\n`);

    const home = emptyHome("legacy-ids");
    const res = status(["install", "--target", "all", "--scope", "user", "--dest", dest, "--no-mcps"], { env: renderOnlyEnv(home) });
    assert.equal(res.status, 0, `--no-mcps --target all exits 0\n${res.stdout}${res.stderr}`);
    assert.deepEqual(readdirSync(home), [], "--no-mcps --target all leaves HOME empty");
    assert.equal(readFileSync(claudeJsonPath, "utf8"), claudeJsonRaw, "live route keeps both registered and legacy MCP entries under --no-mcps");
    const nextClaudeManifest = JSON.parse(readFileSync(path.join(dest, ".agent-surface", "claude-code-manifest.json"), "utf8"));
    assert.deepEqual(
      nextClaudeManifest.config_entries.find((e) => e.path === ".claude.json")?.ids,
      ["legacy-mcp", "synapse"],
      "live route retains legacy MCP ownership under --no-mcps",
    );
  }
}

// SUBSTITUTE_JUSTIFICATION
// - substitute: the manifest and files a past `--category modding` install left in a disposable root
// - replaces: a real earlier agent-surface release installing the removed stellaris skills
// - necessity: the category and its sources no longer exist, so the earlier install cannot be run again
// - real-option: the real installer, manifest reader and filesystem run unchanged; the seeded entries copy the shape
//   a current development install records, with the skill name and category swapped
// - proof-limit: does not show any host's own state, only the files and manifest the installer owns
// - real-proof: BLOCKED until a release exists whose tree still carries the category, to install from and then upgrade
// The removed modding category's outputs stay recorded in the manifests of hosts it was installed on. The
// next general install prunes them by manifest, on every host, and leaves what the operator put beside them.
{
  const removedSkill = "stellaris-design";
  const unknownCategory = status(["install", "--target", "qwen-code", "--dest", ownTmp("modding-gone"), "--category", "modding", "--dry-run"]);
  assert.notEqual(unknownCategory.status, 0, "the removed category is no longer selectable");
  assert.match(unknownCategory.stderr, /unsupported install category: modding/);
  const installable = Object.entries(targets).filter(([, adapter]) => !adapter.buildOnly).map(([id]) => id);
  const checked = [];
  for (const target of installable) {
    const dest = ownTmp(`modding-prune-${target}`);
    rmSync(dest, { recursive: true, force: true });
    const seed = status(["install", "--target", target, "--dest", dest, "--category", "development"]);
    if (seed.status !== 0) continue;
    const manifestPath = path.join(dest, ".agent-surface", `${target}-manifest.json`);
    const manifest = JSON.parse(readFileSync(manifestPath, "utf8"));
    const template = manifest.managed.filter((item) => item.output.split(/[\\/]/).includes("dev-feature") && item.output.endsWith("SKILL.md"));
    if (template.length !== 1) continue;
    const old = { ...template[0], source: `skills/${removedSkill}/SKILL.md`, output: template[0].output.replace("dev-feature", removedSkill), asset_category: "modding" };
    const oldPath = path.join(dest, old.output);
    mkdirSync(path.dirname(oldPath), { recursive: true });
    writeFileSync(oldPath, `---\nname: ${removedSkill}\ndescription: installed before the category was removed\n---\nbody\n`);
    const operatorFile = path.join(path.dirname(oldPath), "operator-notes.md");
    const operatorSkill = path.join(path.dirname(path.dirname(oldPath)), "operator-own-skill", "SKILL.md");
    writeFileSync(operatorFile, "operator notes\n");
    mkdirSync(path.dirname(operatorSkill), { recursive: true });
    writeFileSync(operatorSkill, "operator skill\n");
    manifest.managed.push(old);
    writeFileSync(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`);

    run(["install", "--target", target, "--dest", dest]);
    assert.equal(existsSync(oldPath), false, `${target}: the general install prunes the removed modding skill`);
    assert.equal(readFileSync(operatorFile, "utf8"), "operator notes\n", `${target}: a file the operator added beside it stays`);
    assert.equal(readFileSync(operatorSkill, "utf8"), "operator skill\n", `${target}: an operator-owned skill stays`);
    const after = JSON.parse(readFileSync(manifestPath, "utf8"));
    assert.equal(after.managed.some((item) => item.asset_category === "modding" || item.output === old.output), false, `${target}: the manifest drops the modding claim`);
    checked.push(target);
    rmSync(dest, { recursive: true, force: true });
  }
  assert.ok(checked.length >= 10, `the prune is proven on many hosts: ${checked.join(", ")}`);
}

// Claude Code general installs merge attribution: { commit: "", pr: "" } into .claude/settings.json
// without clobbering or being clobbered by the Synapse PostToolUse hook, user keys/comments, or
// `--category mcps` installs that leave root settings alone.
{
  const hookCommand = synapseHookCommand();
  const synapseEntry = { matcher: "*", hooks: [{ type: "command", command: hookCommand }] };
  const userPostToolUse = { matcher: "Edit", hooks: [{ type: "command", command: "format-on-edit" }] };

  // 1. Fresh user-scope general install writes attribution + Synapse hook; rerun is a byte-identical no-op.
  const freshDest = ownTmp("claude-attribution-fresh");
  rmSync(freshDest, { recursive: true, force: true });
  run(["install", "--target", "claude-code", "--scope", "user", "--dest", freshDest]);
  const freshPath = path.join(freshDest, ".claude", "settings.json");
  const freshText = readFileSync(freshPath, "utf8");
  assert.deepEqual(JSON.parse(freshText), {
    attribution: { commit: "", pr: "" },
    hooks: { PostToolUse: [synapseEntry] },
  });
  const rerunOut = run(["install", "--target", "claude-code", "--scope", "user", "--dest", freshDest]);
  assert.match(rerunOut, /^ {2}config merges: 0$/m);
  assert.equal(readFileSync(freshPath, "utf8"), freshText, "rerun leaves .claude/settings.json byte-identical");
  rmSync(freshDest, { recursive: true, force: true });

  // 2. Existing settings with comments, permissions, user hooks, and partial attribution preserves siblings and hook.
  const existingDest = ownTmp("claude-attribution-existing");
  rmSync(existingDest, { recursive: true, force: true });
  mkdirSync(path.join(existingDest, ".claude"), { recursive: true });
  const existingPath = path.join(existingDest, ".claude", "settings.json");
  writeFileSync(existingPath, [
    "{",
    "  // keep settings comment",
    '  "permissions": { "allow": ["Bash(ls)"] },',
    '  "attribution": { "commit": "old", "pr": "old", "custom": "keep" },',
    '  "hooks": {',
    '    "PostToolUse": [',
    '      { "matcher": "Edit", "hooks": [{ "type": "command", "command": "format-on-edit" }] }',
    "    ]",
    "  }",
    "}",
    "",
  ].join("\n"));
  run(["install", "--target", "claude-code", "--scope", "user", "--dest", existingDest]);
  const mergedText = readFileSync(existingPath, "utf8");
  assert.match(mergedText, /\/\/ keep settings comment/);
  const mergedJson = parseJsonc(mergedText, "existing claude settings");
  assert.deepEqual(mergedJson.permissions, { allow: ["Bash(ls)"] });
  assert.deepEqual(mergedJson.attribution, { commit: "", pr: "", custom: "keep" });
  assert.deepEqual(mergedJson.hooks, { PostToolUse: [userPostToolUse, synapseEntry] });
  rmSync(existingDest, { recursive: true, force: true });

  // 3. `--category mcps --service synapse` leaves attribution absent/untouched.
  const mcpsDest = ownTmp("claude-attribution-mcps-only");
  rmSync(mcpsDest, { recursive: true, force: true });
  run(["install", "--target", "claude-code", "--dest", mcpsDest, "--category", "mcps", "--service", "synapse"]);
  const mcpsJson = JSON.parse(readFileSync(path.join(mcpsDest, ".claude", "settings.json"), "utf8"));
  assert.equal(Object.hasOwn(mcpsJson, "attribution"), false);
  assert.deepEqual(mcpsJson.hooks, { PostToolUse: [synapseEntry] });

  // 4. Pruning Synapse alongside a `.claude/settings.json` configMerge holding attribution keeps attribution.
  const pruneSettingsPath = path.join(mcpsDest, ".claude", "settings.json");
  const withAttributionAndHook = `${JSON.stringify({ attribution: { commit: "", pr: "" }, hooks: { PostToolUse: [synapseEntry] } }, null, 2)}\n`;
  writeFileSync(pruneSettingsPath, withAttributionAndHook);
  const pruned = await planSynapseHook({
    target: "claude-code",
    installRoot: mcpsDest,
    configMerges: [
      { output: pruneSettingsPath, action: "skip", content: withAttributionAndHook, entries: [], removeMcpServers: [] },
      { entries: [], removeMcpServers: ["synapse"] },
    ],
  });
  assert.equal(pruned.change, "remove");
  assert.deepEqual(JSON.parse(pruned.content), { attribution: { commit: "", pr: "" } });
  rmSync(mcpsDest, { recursive: true, force: true });

  // 5. Project-scope general install writes .claude/settings.json with attribution disabled.
  const projDest = ownTmp("claude-attribution-project");
  rmSync(projDest, { recursive: true, force: true });
  run(["install", "--target", "claude-code", "--scope", "project", "--dest", projDest]);
  const projJson = JSON.parse(readFileSync(path.join(projDest, ".claude", "settings.json"), "utf8"));
  assert.deepEqual(projJson.attribution, { commit: "", pr: "" });
  assert.deepEqual(projJson.hooks, { PostToolUse: [synapseEntry] });
  rmSync(projDest, { recursive: true, force: true });

  // 6. Malformed `"attribution": "bad"` blocks cleanly without adding a duplicate hook error.
  const badDest = ownTmp("claude-attribution-malformed");
  rmSync(badDest, { recursive: true, force: true });
  mkdirSync(path.join(badDest, ".claude"), { recursive: true });
  writeFileSync(path.join(badDest, ".claude", "settings.json"), '{\n  "attribution": "bad"\n}\n');
  const blocked = status(["install", "--target", "claude-code", "--scope", "user", "--dest", badDest]);
  assert.equal(blocked.status, 1, "malformed attribution blocks install");
  assert.match(blocked.stdout + blocked.stderr, /\.claude\/settings\.json: attribution must be an object/);
  assert.doesNotMatch(blocked.stdout + blocked.stderr, /synapse hook:/);
  rmSync(badDest, { recursive: true, force: true });
}

// Moving a project install between device homes replaces the previously managed Synapse hook
// in place on Claude Code, Codex, and Droid while preserving user-authored hooks.
{
  const proj = ownTmp("f004-device-migration");
  const home1 = path.join(proj, "home1");
  const home2 = path.join(proj, "home2");
  rmSync(proj, { recursive: true, force: true });
  writeFirstPartyLaunchers(home1);
  writeFirstPartyLaunchers(home2);

  const runInHome = (home, extra = []) => status(
    ["install", "--target", "claude-code,codex,droid", "--dest", proj, ...extra],
    { env: { ...process.env, HOME: home, USERPROFILE: home, XDG_CONFIG_HOME: path.join(home, ".config") } },
  );

  // Seed user hooks in all three hosts plus Droid's settings/hooks route before installing under home1.
  mkdirSync(path.join(proj, ".claude"), { recursive: true });
  mkdirSync(path.join(proj, ".codex"), { recursive: true });
  mkdirSync(path.join(proj, ".factory"), { recursive: true });
  writeFileSync(path.join(proj, ".claude", "settings.json"), JSON.stringify({
    hooks: { PostToolUse: [{ matcher: "Edit", hooks: [{ type: "command", command: "user-claude-hook" }] }] },
  }, null, 2));
  writeFileSync(path.join(proj, ".codex", "hooks.json"), JSON.stringify({
    hooks: { PostToolUse: [{ matcher: "Bash", hooks: [{ type: "command", command: "user-codex-hook" }] }] },
  }, null, 2));
  writeFileSync(path.join(proj, ".factory", "hooks.json"), JSON.stringify({
    PostToolUse: [{ matcher: "Write", hooks: [{ type: "command", command: "user-droid-hook" }] }],
  }, null, 2));

  const first = runInHome(home1);
  assert.equal(first.status, 0, first.stdout + first.stderr);
  rmSync(home1, { recursive: true, force: true });

  const second = runInHome(home2);
  assert.equal(second.status, 0, second.stdout + second.stderr);

  const home2Cmd = synapseHookCommand(home2);
  const home1Launcher = synapseHookLauncher(home1);
  const checkHooks = (file, readList, userCmd) => {
    const groups = readList(JSON.parse(readFileSync(path.join(proj, file), "utf8")));
    const cmds = groups.flatMap((g) => (g.hooks ?? []).map((h) => h.command));
    assert.ok(cmds.includes(userCmd), `${file} preserves user hook`);
    assert.equal(cmds.filter((c) => c === home2Cmd).length, 1, `${file} has exactly one home2 Synapse hook: ${JSON.stringify(cmds)}`);
    assert.equal(cmds.some((c) => c.includes(home1Launcher)), false, `${file} removed retired home1 Synapse hook: ${JSON.stringify(cmds)}`);
  };
  checkHooks(".claude/settings.json", (d) => d.hooks.PostToolUse, "user-claude-hook");
  checkHooks(".codex/hooks.json", (d) => d.hooks.PostToolUse, "user-codex-hook");
  checkHooks(".factory/hooks.json", (d) => d.PostToolUse, "user-droid-hook");
  rmSync(proj, { recursive: true, force: true });

  // Pre-`hook_entries` manifest upgrade + device migration across all three hook hosts:
  // simulate a pre-`hook_entries` manifest installed in `home1`, then migrate to `home2` and
  // repeat; the retired `home1` hook must be replaced in place while user hooks (and
  // user-wrapped launcher commands) stay untouched.
  const legacyProj = ownTmp("f004-legacy-manifest-migration");
  const legacyHome1 = path.join(legacyProj, "home1");
  const legacyHome2 = path.join(legacyProj, "home2");
  rmSync(legacyProj, { recursive: true, force: true });
  writeFirstPartyLaunchers(legacyHome1);
  writeFirstPartyLaunchers(legacyHome2);
  const runLegacyHome = (home, extra = []) => status(
    ["install", "--target", "claude-code,codex,droid", "--dest", legacyProj, ...extra],
    { env: { ...process.env, HOME: home, USERPROFILE: home, XDG_CONFIG_HOME: path.join(home, ".config") } },
  );
  mkdirSync(path.join(legacyProj, ".claude"), { recursive: true });
  mkdirSync(path.join(legacyProj, ".codex"), { recursive: true });
  mkdirSync(path.join(legacyProj, ".factory"), { recursive: true });
  const wrappedUserHook = `nice ${synapseHookLauncher(legacyHome1)}`;
  writeFileSync(path.join(legacyProj, ".claude", "settings.json"), JSON.stringify({
    hooks: { PostToolUse: [{ matcher: "Edit", hooks: [{ type: "command", command: "user-claude-hook" }, { type: "command", command: wrappedUserHook }] }] },
  }, null, 2));
  writeFileSync(path.join(legacyProj, ".codex", "hooks.json"), JSON.stringify({
    hooks: { PostToolUse: [{ matcher: "Bash", hooks: [{ type: "command", command: "user-codex-hook" }] }] },
  }, null, 2));
  writeFileSync(path.join(legacyProj, ".factory", "hooks.json"), JSON.stringify({
    PostToolUse: [{ matcher: "Write", hooks: [{ type: "command", command: "user-droid-hook" }] }],
  }, null, 2));

  assert.equal(runLegacyHome(legacyHome1).status, 0);
  for (const target of ["claude-code", "codex", "droid"]) {
    const manifestFile = path.join(legacyProj, ".agent-surface", `${target}-manifest.json`);
    const data = JSON.parse(readFileSync(manifestFile, "utf8"));
    delete data.hook_entries;
    writeFileSync(manifestFile, `${JSON.stringify(data, null, 2)}\n`);
  }
  rmSync(legacyHome1, { recursive: true, force: true });

  const upgraded = runLegacyHome(legacyHome2);
  assert.equal(upgraded.status, 0, upgraded.stdout + upgraded.stderr);
  const repeated = runLegacyHome(legacyHome2);
  assert.equal(repeated.status, 0, repeated.stdout + repeated.stderr);

  const legacyHome2Cmd = synapseHookCommand(legacyHome2);
  const legacyHome1Launcher = synapseHookLauncher(legacyHome1);
  const checkLegacyHooks = (file, readList, userCmds) => {
    const groups = readList(JSON.parse(readFileSync(path.join(legacyProj, file), "utf8")));
    const cmds = groups.flatMap((g) => (g.hooks ?? []).map((h) => h.command));
    for (const userCmd of userCmds) assert.ok(cmds.includes(userCmd), `${file} preserves user hook ${userCmd}`);
    assert.equal(cmds.filter((c) => c === legacyHome2Cmd).length, 1, `${file} has exactly one home2 Synapse hook: ${JSON.stringify(cmds)}`);
    const unmanagedCmds = cmds.filter((c) => !userCmds.includes(c));
    assert.equal(unmanagedCmds.some((c) => c.includes(legacyHome1Launcher)), false, `${file} removed retired home1 Synapse hook: ${JSON.stringify(cmds)}`);
  };
  checkLegacyHooks(".claude/settings.json", (d) => d.hooks.PostToolUse, ["user-claude-hook", wrappedUserHook]);
  checkLegacyHooks(".codex/hooks.json", (d) => d.hooks.PostToolUse, ["user-codex-hook"]);
  checkLegacyHooks(".factory/hooks.json", (d) => d.PostToolUse, ["user-droid-hook"]);
  for (const target of ["claude-code", "codex", "droid"]) {
    const manifestData = JSON.parse(readFileSync(path.join(legacyProj, ".agent-surface", `${target}-manifest.json`), "utf8"));
    assert.ok(Array.isArray(manifestData.hook_entries) && manifestData.hook_entries.length === 1, `${target} records hook_entries after migration`);
  }
  rmSync(legacyProj, { recursive: true, force: true });

  // If a pre-`hook_entries` legacy device migration is interrupted after the MCP config is
  // atomically replaced and before the hook file is updated, the pending manifest must already
  // record the recovered legacy launcher so retrying (and repeating) still leaves exactly one hook
  // on Claude Code, Codex, and Droid.
  for (const [target, mcpRel, hookRel, readList, seedHookJson, userCmd] of [
    [
      "claude-code",
      ".mcp.json",
      path.join(".claude", "settings.json"),
      (d) => d.hooks.PostToolUse,
      { hooks: { PostToolUse: [{ matcher: "Edit", hooks: [{ type: "command", command: "user-claude-hook" }] }] } },
      "user-claude-hook",
    ],
    [
      "codex",
      path.join(".codex", "config.toml"),
      path.join(".codex", "hooks.json"),
      (d) => d.hooks.PostToolUse,
      { hooks: { PostToolUse: [{ matcher: "Bash", hooks: [{ type: "command", command: "user-codex-hook" }] }] } },
      "user-codex-hook",
    ],
    [
      "droid",
      path.join(".factory", "mcp.json"),
      path.join(".factory", "hooks.json"),
      (d) => d.PostToolUse,
      { PostToolUse: [{ matcher: "Write", hooks: [{ type: "command", command: "user-droid-hook" }] }] },
      "user-droid-hook",
    ],
  ]) {
    const f010Root = ownTmp(`f010-interrupted-${target}`);
    const h1 = path.join(f010Root, "home1");
    const h2 = path.join(f010Root, "home2");
    const projDir = path.join(f010Root, "project");
    const preloadPath = path.join(f010Root, "fail-hook-rename.mjs");
    rmSync(f010Root, { recursive: true, force: true });
    writeFirstPartyLaunchers(h1);
    writeFirstPartyLaunchers(h2);
    const hookAbs = path.join(projDir, hookRel);
    mkdirSync(path.dirname(hookAbs), { recursive: true });
    writeFileSync(hookAbs, `${JSON.stringify(seedHookJson, null, 2)}\n`);
    writeFileSync(
      preloadPath,
      [
        "import fs from 'node:fs';",
        "import fsp from 'node:fs/promises';",
        "import { syncBuiltinESMExports } from 'node:module';",
        "const target = process.env.AS_FAIL_RENAME_TARGET;",
        "const orig = fsp.rename;",
        "const wrapped = async (from, to) => {",
        "  if (String(to) === target) { const e = new Error('simulated crash before hook replace'); e.code = 'EIO'; throw e; }",
        "  return orig(from, to);",
        "};",
        "fsp.rename = wrapped;",
        "fs.promises.rename = wrapped;",
        "syncBuiltinESMExports();",
        "",
      ].join("\n"),
    );

    const cliEnv = (home, extra = {}) => ({
      ...process.env,
      HOME: home,
      USERPROFILE: home,
      XDG_CONFIG_HOME: path.join(home, ".config"),
      ...extra,
    });
    const runTarget = (home, extraNodeArgs = [], extraEnv = {}) => spawnSync(
      process.execPath,
      [...extraNodeArgs, path.join(root, "src", "cli.mjs"), "install", "--target", target, "--dest", projDir],
      { cwd: root, encoding: "utf8", maxBuffer: MAX_CAPTURE_BYTES, env: cliEnv(home, extraEnv) },
    );

    const initRes = runTarget(h1);
    assert.equal(initRes.status, 0, `${target} initial install: ${initRes.stdout}${initRes.stderr}`);
    const manifestFile = path.join(projDir, ".agent-surface", `${target}-manifest.json`);
    const legacyManifest = JSON.parse(readFileSync(manifestFile, "utf8"));
    delete legacyManifest.hook_entries;
    writeFileSync(manifestFile, `${JSON.stringify(legacyManifest, null, 2)}\n`);
    rmSync(h1, { recursive: true, force: true });

    const interrupted = runTarget(h2, ["--import", pathToFileURL(preloadPath).href], { AS_FAIL_RENAME_TARGET: hookAbs });
    assert.notEqual(interrupted.status, 0, `${target} simulated interruption must exit non-zero`);
    assert.match(interrupted.stdout + interrupted.stderr, /install interrupted:/);
    // Confirm the interruption actually happened after MCP config replacement and before hook replacement.
    const mcpAfterCrash = readFileSync(path.join(projDir, mcpRel), "utf8");
    assert.equal(mcpAfterCrash.includes(h2), true, `${target}: MCP config already points to home2 after interruption`);
    assert.equal(mcpAfterCrash.includes(h1), false, `${target}: MCP config no longer mentions home1 after interruption`);
    const hookAfterCrash = readFileSync(hookAbs, "utf8");
    assert.equal(hookAfterCrash.includes(synapseHookLauncher(h1)), true, `${target}: hook file still has home1 hook before retry`);
    const pendingData = JSON.parse(readFileSync(manifestFile, "utf8"));
    assert.equal(
      (pendingData.hook_entries ?? []).some((entry) => entry.launcher === synapseHookLauncher(h1)),
      true,
      `${target}: pending manifest must persist recovered home1 launcher before MCP config overwrite`,
    );

    const retry1 = runTarget(h2);
    assert.equal(retry1.status, 0, `${target} retry 1: ${retry1.stdout}${retry1.stderr}`);
    const retry2 = runTarget(h2);
    assert.equal(retry2.status, 0, `${target} retry 2: ${retry2.stdout}${retry2.stderr}`);

    const groups = readList(JSON.parse(readFileSync(hookAbs, "utf8")));
    const cmds = groups.flatMap((g) => (g.hooks ?? []).map((h) => h.command));
    assert.ok(cmds.includes(userCmd), `${target}: user hook preserved after interrupted migration`);
    assert.equal(cmds.filter((c) => c === synapseHookCommand(h2)).length, 1, `${target}: exactly one home2 Synapse hook: ${JSON.stringify(cmds)}`);
    assert.equal(cmds.some((c) => c.includes(synapseHookLauncher(h1))), false, `${target}: retired home1 hook removed on retry: ${JSON.stringify(cmds)}`);
    const finalManifest = JSON.parse(readFileSync(manifestFile, "utf8"));
    assert.deepEqual(
      (finalManifest.hook_entries ?? []).map((entry) => entry.launcher),
      [synapseHookLauncher(h2)],
      `${target}: final manifest keeps only home2 launcher after retry`,
    );
    rmSync(f010Root, { recursive: true, force: true });
  }
}

// --no-mcps ignores unrelated .env directories and skips empty MCP-only configs even if malformed.
{
  const sandbox = ownTmp("f005-no-mcps-isolation");
  const proj = path.join(sandbox, "dest");
  const badXdg = path.join(sandbox, "xdg");
  rmSync(sandbox, { recursive: true, force: true });
  mkdirSync(path.join(proj, ".env"), { recursive: true });
  mkdirSync(path.join(badXdg, "agent-surface", ".env"), { recursive: true });
  mkdirSync(path.join(proj, ".codex"), { recursive: true });
  const badToml = "[mcp_servers\nbroken = true\n";
  writeFileSync(path.join(proj, ".codex", "config.toml"), badToml);

  const res = status(["install", "--target", "codex", "--scope", "user", "--dest", proj, "--no-mcps"], {
    env: { ...process.env, HOME: path.join(sandbox, "empty-home"), USERPROFILE: path.join(sandbox, "empty-home"), XDG_CONFIG_HOME: badXdg },
  });
  assert.equal(res.status, 0, `--no-mcps must ignore unrelated .env dirs and empty MCP configs:\n${res.stdout}${res.stderr}`);
  assert.equal(readFileSync(path.join(proj, ".codex", "config.toml"), "utf8"), badToml);
  assert.ok(existsSync(path.join(proj, ".codex", "AGENTS.md")));

  const projScope = path.join(sandbox, "proj-scope");
  mkdirSync(path.join(projScope, ".env"), { recursive: true });
  mkdirSync(path.join(projScope, ".codex"), { recursive: true });
  writeFileSync(path.join(projScope, ".codex", "config.toml"), badToml);
  const resProj = status(["install", "--target", "codex", "--scope", "project", "--dest", projScope, "--no-mcps"], {
    env: { ...process.env, HOME: path.join(sandbox, "empty-home"), USERPROFILE: path.join(sandbox, "empty-home"), XDG_CONFIG_HOME: badXdg },
  });
  assert.equal(resProj.status, 0, `--no-mcps project scope must ignore project .env dirs and empty MCP configs:\n${resProj.stdout}${resProj.stderr}`);
  assert.equal(readFileSync(path.join(projScope, ".codex", "config.toml"), "utf8"), badToml);
  assert.ok(existsSync(path.join(projScope, "AGENTS.md")));
  rmSync(sandbox, { recursive: true, force: true });
}

// D1, D2, D5, D10, F015, F019, F020 regressions:
// 1. D5 + F019 + F020: empty/null YAML mappings preserve inline comments & siblings; `includeServices: false`
//    TOML merges preserve empty `[mcp_servers]` tables and comments.
{
  const yamlNoop = mergeYamlMcpConfig("extensions: # keep-noop\n", "goose-extensions", [], []);
  assert.match(yamlNoop, /^extensions:\s*# keep-noop/m);
  const yamlMerged = mergeYamlMcpConfig(
    "# top\nextensions: # keep-inline\nother: 1\n",
    "goose-extensions",
    [["synapse", { mcp: { server: { type: "stdio", command: "/bin/synapse", args: [] } } }]],
    [],
  );
  assert.match(yamlMerged, /# keep-inline/);
  assert.equal(parseYaml(yamlMerged).other, 1);
  assert.equal(parseYaml(yamlMerged).extensions.synapse.cmd, "/bin/synapse");

  const poolsideNull = mergeYamlMcpConfig(
    "mcp_servers: null # keep-null\nother: true\n",
    "poolside-mcp",
    [["synapse", { mcp: { server: { type: "stdio", command: "/bin/synapse", args: [] } } }]],
    [],
  );
  assert.match(poolsideNull, /# keep-null/);
  assert.equal(parseYaml(poolsideNull).other, true);
  assert.equal(parseYaml(poolsideNull).mcp_servers.synapse.command, "/bin/synapse");

  const tomlUntouched = mergeCodexMcpToml(
    "[mcp_servers]\n# keep-comment\n",
    [],
    [],
    { merge_all_available_skills: true },
    { includeServices: false },
  );
  const parsedToml = TOML.parse(tomlUntouched);
  assert.equal(parsedToml.merge_all_available_skills, true);
  assert.equal(Object.hasOwn(parsedToml, "mcp_servers"), true, "F020: empty [mcp_servers] table must remain present");
  assert.deepEqual({ ...parsedToml.mcp_servers }, {});
  assert.match(tomlUntouched, /# keep-comment/);
}
// 2. D10: trailing value flags fail with missing value, option values matching switch names must
//    never activate switches (`--credentials-file --allow-scope-root`), and zero-MCP targets (`--target dsh`)
//    must not read or prompt on unwired `.env` files.
{
  const trailingDest = status(["install", "--target", "claude-code", "--dest"]);
  assert.notEqual(trailingDest.status, 0);
  assert.match(trailingDest.stderr, /missing value for --dest/);
  const credValueNotSwitch = status(["install", "--target", "claude-code", "--credentials-file", "--allow-scope-root"]);
  assert.notEqual(credValueNotSwitch.status, 0);
  assert.match(credValueNotSwitch.stderr, /live install requires explicit --dest or --allow-scope-root/);
  const credValueNotDest = status(["install", "--target", "claude-code", "--credentials-file", "--dest", "/tmp/x"]);
  assert.notEqual(credValueNotDest.status, 0);
  assert.match(credValueNotDest.stderr, /unexpected argument for install: \/tmp\/x/);

  const dshDir = ownTmp("d10-dsh-env-dir");
  mkdirSync(path.join(dshDir, ".env"), { recursive: true });
  const dshPlan = status(["install", "--target", "dsh", "--scope", "project", "--dest", dshDir, "--category", "everything", "--dry-run"]);
  assert.equal(dshPlan.status, 0, `zero-MCP target dsh must not read .env:\n${dshPlan.stdout}${dshPlan.stderr}`);
  assert.doesNotMatch(dshPlan.stdout, /^mcp credentials:/m);
}
// 3. D1, D2, F015, F020: --scope project refuses obsolete user-only Cline routes and external absolute routes,
//    while cross-OS Windows separators in persisted manifests preserve co-owned files and single-target upgrades.
{
  const d1Root = ownTmp("d1-project-escape");
  const victimHome = ownTmp("d1-victim-home");
  const victimConfig = path.join(victimHome, "victim_mcp_settings.json");
  mkdirSync(path.join(d1Root, ".agent-surface"), { recursive: true });
  mkdirSync(victimHome, { recursive: true });
  writeFileSync(victimConfig, JSON.stringify({ mcpServers: { keep: { command: "keep", args: [] }, synapse: { command: "s", args: [] } } }, null, 2) + "\n");
  writeFileSync(path.join(d1Root, ".agent-surface", "cline-manifest.json"), JSON.stringify({
    target: "cline",
    scope: "project",
    managed: [],
    config_entries: [{ path: victimConfig, format: "mcpServers", ids: ["synapse"] }],
  }, null, 2) + "\n");
  const d1AbsRes = status(["install", "--target", "cline", "--scope", "project", "--dest", d1Root, "--dry-run"], {
    env: { ...process.env, HOME: victimHome, USERPROFILE: victimHome },
  });
  assert.notEqual(d1AbsRes.status, 0, "project-scope install must refuse external absolute obsolete config route");
  assert.match(d1AbsRes.stdout + d1AbsRes.stderr, /not declared for cleanup|unsafe MCP config path/);

  // F020: Cline's declared user-only relative route must also be refused in --scope project.
  const d1UserOnlyRoot = ownTmp("d1-project-user-only-route");
  const clineUserOnlyRel = path.join(".cline", "data", "settings", "cline_mcp_settings.json");
  mkdirSync(path.join(d1UserOnlyRoot, ".agent-surface"), { recursive: true });
  mkdirSync(path.dirname(path.join(d1UserOnlyRoot, clineUserOnlyRel)), { recursive: true });
  writeFileSync(
    path.join(d1UserOnlyRoot, clineUserOnlyRel),
    JSON.stringify({ mcpServers: { keep: { command: "keep", args: [] }, synapse: { command: "s", args: [] } } }, null, 2) + "\n",
  );
  writeFileSync(path.join(d1UserOnlyRoot, ".agent-surface", "cline-manifest.json"), JSON.stringify({
    target: "cline",
    scope: "project",
    managed: [],
    config_entries: [{ path: clineUserOnlyRel, format: "mcpServers", ids: ["synapse"] }],
  }, null, 2) + "\n");
  const d1UserOnlyRes = status(["install", "--target", "cline", "--scope", "project", "--dest", d1UserOnlyRoot, "--dry-run"]);
  assert.notEqual(d1UserOnlyRes.status, 0, "F020: project-scope install must refuse Cline user-only obsolete MCP route");
  assert.match(d1UserOnlyRes.stdout + d1UserOnlyRes.stderr, /obsolete MCP config route is not declared for cleanup/);

  // F015 + F020: Windows-separator manifests keep co-owned files on shared-owner release and reinstall cleanly.
  const d2Shared = ownTmp("d2-cross-os-shared");
  run(["install", "--target", "codex,goose", "--scope", "user", "--dest", d2Shared, "--category", "development", "--no-mcps"]);
  const readManagedPosix = (target) => new Set(
    JSON.parse(readFileSync(path.join(d2Shared, ".agent-surface", `${target}-manifest.json`), "utf8"))
      .managed.map((entry) => entry.output.replaceAll("\\", "/")),
  );
  const codexManaged = readManagedPosix("codex");
  const sharedPaths = [...readManagedPosix("goose")].filter((rel) => codexManaged.has(rel));
  assert.ok(sharedPaths.includes(".agents/skills/dev-fix/SKILL.md"), "fixture must produce shared dev-fix skill");
  const beforeShared = new Map(sharedPaths.map((rel) => [rel, readFileSync(path.join(d2Shared, rel), "utf8")]));
  for (const target of ["codex", "goose"]) {
    const manifestFile = path.join(d2Shared, ".agent-surface", `${target}-manifest.json`);
    const manifest = JSON.parse(readFileSync(manifestFile, "utf8"));
    for (const item of manifest.managed) item.output = item.output.replaceAll("/", "\\");
    writeFileSync(manifestFile, `${JSON.stringify(manifest, null, 2)}\n`);
  }
  run(["install", "--target", "goose", "--scope", "user", "--dest", d2Shared, "--no-mcps"]);
  for (const [rel, expectedBytes] of beforeShared) {
    assert.equal(existsSync(path.join(d2Shared, rel)), true, `F015: shared file still owned by codex must not be deleted: ${rel}`);
    assert.equal(readFileSync(path.join(d2Shared, rel), "utf8"), expectedBytes);
  }

  const d2Single = ownTmp("d2-cross-os-single");
  run(["install", "--target", "droid", "--scope", "project", "--dest", d2Single, "--no-mcps"]);
  const droidManifestPath = path.join(d2Single, ".agent-surface", "droid-manifest.json");
  const droidManifest = JSON.parse(readFileSync(droidManifestPath, "utf8"));
  for (const item of droidManifest.managed) item.output = item.output.replaceAll("/", "\\");
  writeFileSync(droidManifestPath, `${JSON.stringify(droidManifest, null, 2)}\n`);
  const d2SingleRes = status(["install", "--target", "droid", "--scope", "project", "--dest", d2Single, "--no-mcps"]);
  assert.equal(d2SingleRes.status, 0, `F015: Windows-separator single-target reinstall must not hit UNOWNED_DESTINATION:\n${d2SingleRes.stdout}${d2SingleRes.stderr}`);
}

restoreSuiteChromeFixture();
disposableHome.restore();
assert.equal(process.env.PATH, savedSuitePath, "F008: install.test.mjs must restore process.env.PATH before returning");
const postSuiteChromeProbe = detectPrerequisite(suiteChromePrereq, { homedir: ownTmp("f008-post-home") });
assert.equal(postSuiteChromeProbe.satisfied, preSuiteChromeProbe.satisfied, "F008: post-suite browser discovery must match pre-suite state");
assert.equal(postSuiteChromeProbe.resolvedPath, preSuiteChromeProbe.resolvedPath, "F008: post-suite browser path must match pre-suite state");
console.log("install: ok");
