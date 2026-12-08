#!/usr/bin/env node
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { checkSkillMetadata } from "../../src/compiler/check.mjs";
import { readRules } from "../../src/compiler/rules.mjs";
import { parseSkill } from "../../src/compiler/skills.mjs";
import { targets } from "../../src/compiler/targets.mjs";
import {
  disposableCheckout,
  expectedCommandCount,
  expectedSkillCount,
  files,
  hasLocalOpsServerCommand,
  MAX_CAPTURE_BYTES,
  ownTempRoot,
  root,
  run, status,
} from "../lib/helpers.mjs";

const ownTmp = ownTempRoot("check");

function countExt(dir, exts) {
  return files(path.join(root, dir)).filter((file) => exts.some((ext) => file.endsWith(ext))).length;
}

rmSync(path.join(root, "dist"), { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });

assert.equal(run(["check"]).trim(), "check: ok");
assert.match(run(["check", "commands"]), /commands check: ok/);
assert.match(run(["check", "skills"]), /skills check: ok/);

// Antigravity CLI loads only the first 24,000 bytes of a skill body, so a canonical skill past it fails
// the check. The limit counts UTF-8 bytes: 12,001 two-byte characters are over it.
// SUBSTITUTE_JUSTIFICATION
// - substitute: an in-memory skill text parsed by the real skill parser
// - replaces: an oversized SKILL.md in the checkout, which the check itself forbids
// - necessity: boundary sizes need exact bodies that no canonical skill can hold
// - real-option: the real parseSkill and checkSkillMetadata run unchanged; only the input is constructed
// - proof-limit: proves the check's arithmetic, not how much Antigravity CLI loads
// - real-proof: Antigravity CLI 1.4.2 `plugin validate --json`, recorded in docs/adapters/antigravity-cli/README.md
{
  const bodyErrors = (body) => {
    const errors = [];
    const skill = parseSkill(path.join(root, "skills", "big", "SKILL.md"), `---\nname: big\ndescription: "Big."\n---\n${body}`);
    checkSkillMetadata([skill], errors);
    return errors;
  };
  assert.deepEqual(bodyErrors("a".repeat(24000)), [], "a body exactly at the limit passes");
  assert.deepEqual(bodyErrors("a".repeat(24001)), [
    `${path.join("skills", "big", "SKILL.md")}: body is 24001 bytes; Antigravity CLI loads only the first 24000, so move detail into references/`,
  ]);
  assert.match(bodyErrors("\u00e9".repeat(12001)).join("\n"), /body is 24002 bytes/);
}
const targetCapabilities = JSON.parse(readFileSync(path.join(root, "src", "registry", "target-capabilities.json"), "utf8"));
const clineCapabilities = targetCapabilities.targets.cline;
assert.ok(clineCapabilities.generated_render_tokens.includes("subagents"));
assert.equal(clineCapabilities.surfaces.subagents.generation, "generated");
assert.match(clineCapabilities.surfaces.subagents.notes, /subagents\/\*\.md source primitive compiles to Cline Configured Agents/);
assert.equal(clineCapabilities.surfaces["runtime-subagents"].generation, "not-applicable");
assert.match(clineCapabilities.surfaces["runtime-subagents"].notes, /separate from Configured Agents/);
assert.deepEqual(targetCapabilities.targets["grok-build"].surfaces.rules.paths, [
  "~/.grok/AGENTS.md",
  "AGENTS.md",
]);
assert.deepEqual(targetCapabilities.targets["grok-build"].surfaces.rules.scope, ["user", "project"]);
assert.deepEqual(targetCapabilities.targets["trae-cli"].surfaces.rules.paths, ["~/.trae/rules/agent-surface-<name>.md", ".trae/rules/agent-surface-<name>.md"]);
assert.deepEqual(targetCapabilities.targets["trae-cli"].surfaces.rules.scope, ["user", "project"]);
assert.deepEqual(targetCapabilities.targets.vscode.surfaces.instructions.paths, [
  "prompts/agent-surface.instructions.md",
]);

// Every case below rewrites a tracked registry file, so it runs in a disposable checkout: neither
// the rewrite nor an interrupted run can reach the shared one.
const sandbox = disposableCheckout({ linkSubmodules: true });

// F001: Retired or Git-ignored skills and companions (even unreadable local overlays like
// 000 files or local .vscode/ editor settings) must be filtered before opening/copying.
{
  const legacySkillDir = path.join(sandbox.root, "skills", "ops-server");
  const legacySkillFile = path.join(legacySkillDir, "SKILL.md");
  const legacyCompanion = path.join(legacySkillDir, "notes.md");
  const devFixVscodeDir = path.join(sandbox.root, "skills", "dev-fix", ".vscode");
  const devFixSettings = path.join(devFixVscodeDir, "settings.json");
  const destDir = mkdtempSync(ownTmp("f001-ops-server-"));
  const devDest = mkdtempSync(ownTmp("f001-dev-"));
  mkdirSync(legacySkillDir, { recursive: true });
  writeFileSync(legacySkillFile, "---\nname: ops-server\ndescription: \"Legacy private server skill.\"\n---\nSecret ops steps.\n");
  writeFileSync(legacyCompanion, "Local notes\n");
  mkdirSync(devFixVscodeDir, { recursive: true });
  writeFileSync(devFixSettings, "{\"editor.tabSize\":3}\n");
  try {
    assert.equal(sandbox.run(["check"]).trim(), "check: ok");
    const listed = JSON.parse(sandbox.run(["skills", "--json"]));
    assert.equal(listed.skills.some((skill) => skill.name === "ops-server"), false, "gitignored skills/ops-server must not appear in skills --json");
    assert.match(sandbox.run(["build", "--target", "codex"]), /^codex: \d+ outputs rendered/m);
    assert.equal(existsSync(path.join(sandbox.root, "dist", "codex", ".agents", "skills", "ops-server", "SKILL.md")), false, "gitignored skills/ops-server must not leak into codex build");
    assert.equal(existsSync(path.join(sandbox.root, "dist", "codex", ".agents", "skills", "dev-fix", ".vscode", "settings.json")), false, "gitignored companion .vscode/settings.json must not leak into codex build");
    sandbox.run(["install", "--target", "codex", "--category", "development", "--no-mcps", "--dest", destDir], { env: { ...process.env, HOME: destDir, USERPROFILE: destDir } });
    assert.equal(existsSync(path.join(destDir, ".agents", "skills", "ops-server", "SKILL.md")), false, "gitignored skills/ops-server must not leak into codex install");
    assert.equal(existsSync(path.join(destDir, ".agents", "skills", "dev-fix", ".vscode", "settings.json")), false, "gitignored companion .vscode/settings.json must not leak into codex install");

    if (process.platform !== "win32") {
      chmodSync(legacyCompanion, 0o000);
      try {
        const listedWithUnreadableCompanion = JSON.parse(sandbox.run(["skills", "--json"]));
        assert.equal(listedWithUnreadableCompanion.skills.some((skill) => skill.name === "ops-server"), false);
        sandbox.run(["install", "--target", "codex", "--category", "development", "--no-mcps", "--dest", devDest], { env: { ...process.env, HOME: devDest, USERPROFILE: devDest } });
      } finally {
        chmodSync(legacyCompanion, 0o600);
      }

      chmodSync(legacySkillFile, 0o000);
      try {
        const listedWithUnreadableBody = JSON.parse(sandbox.run(["skills", "--json"]));
        assert.equal(listedWithUnreadableBody.skills.some((skill) => skill.name === "ops-server"), false);
        assert.equal(sandbox.run(["check"]).trim(), "check: ok");
        sandbox.run(["install", "--target", "codex", "--category", "development", "--no-mcps", "--dest", devDest], { env: { ...process.env, HOME: devDest, USERPROFILE: devDest } });
      } finally {
        chmodSync(legacySkillFile, 0o600);
      }
    }
  } finally {
    rmSync(legacySkillDir, { recursive: true, force: true });
    rmSync(devFixVscodeDir, { recursive: true, force: true });
    rmSync(destDir, { recursive: true, force: true });
    rmSync(devDest, { recursive: true, force: true });
  }
}

// renders validation: registry must not claim a surface token that no producer emits
const targetsRegistryPath = path.join(sandbox.root, "src", "registry", "targets.json");
const targetsRegistryOriginal = readFileSync(targetsRegistryPath, "utf8");
try {
  const mutatedTargets = JSON.parse(targetsRegistryOriginal);
  mutatedTargets.in_scope.codex.renders.push("bogus-token");
  writeFileSync(targetsRegistryPath, `${JSON.stringify(mutatedTargets, null, 2)}\n`);
  const bogusRenders = sandbox.status(["check"]);
  assert.equal(bogusRenders.status, 1);
  assert.match(bogusRenders.stderr, /renders token not emitted by producer: bogus-token/);
} finally {
  writeFileSync(targetsRegistryPath, targetsRegistryOriginal);
}
assert.equal(sandbox.run(["check"]).trim(), "check: ok");

// SUBSTITUTE_JUSTIFICATION
// - substitute: one malformed legacy-owned registry value in the disposable checkout
// - replaces: a historical ownership typo that would otherwise require corrupting a real release registry
// - necessity: schema rejection requires a deterministic invalid value, which the disposable checkout keeps out of the shared one
// - real-option: the production check command and real registry loader are used; only the invalid input is controlled
// - proof-limit: proves structural validation, not the later filesystem cleanup operation
// - real-proof: tests/suites/install.test.mjs exercises real retired-target cleanup on a disposable filesystem
const legacyOwnedPath = path.join(sandbox.root, "src", "registry", "legacy-owned.json");
const legacyOwnedOriginal = readFileSync(legacyOwnedPath, "utf8");
try {
  const malformedLegacyOwned = JSON.parse(legacyOwnedOriginal);
  malformedLegacyOwned.files[0].output = 17;
  writeFileSync(legacyOwnedPath, `${JSON.stringify(malformedLegacyOwned, null, 2)}\n`);
  const malformedLegacy = sandbox.status(["check"]);
  assert.equal(malformedLegacy.status, 1);
  assert.match(`${malformedLegacy.stdout}${malformedLegacy.stderr}`, /src\/registry\/legacy-owned\.json/);
} finally {
  writeFileSync(legacyOwnedPath, legacyOwnedOriginal);
}
assert.equal(sandbox.run(["check"]).trim(), "check: ok");

const optionalServicesPath = path.join(sandbox.root, "src", "registry", "optional-services.json");
const optionalServicesOriginal = readFileSync(optionalServicesPath, "utf8");
try {
  const mutatedServices = JSON.parse(optionalServicesOriginal);
  mutatedServices.services["hack-skills"].optional = true;
  writeFileSync(optionalServicesPath, `${JSON.stringify(mutatedServices, null, 2)}\n`);
  const inconsistentService = sandbox.status(["check"]);
  assert.equal(inconsistentService.status, 1);
  assert.match(`${inconsistentService.stdout}${inconsistentService.stderr}`, /src\/registry\/optional-services\.json/);
  assert.match(`${inconsistentService.stdout}${inconsistentService.stderr}`, /optional/);
} finally {
  writeFileSync(optionalServicesPath, optionalServicesOriginal);
}
assert.equal(sandbox.run(["check"]).trim(), "check: ok");

// Required external pack without a committed submodule gitlink must fail check.
try {
  const mutatedServices = JSON.parse(optionalServicesOriginal);
  mutatedServices.services["hack-skills"].path = "external/unregistered-required-pin";
  writeFileSync(optionalServicesPath, `${JSON.stringify(mutatedServices, null, 2)}\n`);
  const unpinnedRequired = sandbox.status(["check"]);
  assert.equal(unpinnedRequired.status, 1);
  assert.match(
    `${unpinnedRequired.stdout}${unpinnedRequired.stderr}`,
    /required external service hack-skills \(external\/unregistered-required-pin\) is not a registered submodule/,
  );
} finally {
  writeFileSync(optionalServicesPath, optionalServicesOriginal);
}
assert.equal(sandbox.run(["check"]).trim(), "check: ok");

// Demoting first-party synapse must re-impose external pin requirements.
try {
  const mutatedServices = JSON.parse(optionalServicesOriginal);
  delete mutatedServices.services.synapse.first_party;
  writeFileSync(optionalServicesPath, `${JSON.stringify(mutatedServices, null, 2)}\n`);
  const demotedFirstParty = sandbox.status(["check"]);
  assert.equal(demotedFirstParty.status, 1);
  assert.match(`${demotedFirstParty.stdout}${demotedFirstParty.stderr}`, /src\/registry\/optional-services\.json/);
} finally {
  writeFileSync(optionalServicesPath, optionalServicesOriginal);
}
assert.equal(sandbox.run(["check"]).trim(), "check: ok");

// served_by: served packs must not declare skill_roots; served_by must name a first-party MCP.
try {
  const mutated = JSON.parse(optionalServicesOriginal);
  mutated.services["hack-skills"].skill_roots = ["external/hack-skills/skills/*"];
  writeFileSync(optionalServicesPath, `${JSON.stringify(mutated, null, 2)}\n`);
  const r = sandbox.status(["check"]);
  assert.equal(r.status, 1, "served pack regaining skill_roots must fail check");
  assert.match(`${r.stdout}${r.stderr}`, /served pack hack-skills must not declare skill_roots/);
} finally {
  writeFileSync(optionalServicesPath, optionalServicesOriginal);
}
try {
  const mutated = JSON.parse(optionalServicesOriginal);
  mutated.services["hack-skills"].served_by = ["codex-redteam-mode"];
  writeFileSync(optionalServicesPath, `${JSON.stringify(mutated, null, 2)}\n`);
  const r = sandbox.status(["check"]);
  assert.equal(r.status, 1, "served_by must reference a first-party mcp service");
  assert.match(`${r.stdout}${r.stderr}`, /server "codex-redteam-mode" must be a first-party mcp service/);
} finally {
  writeFileSync(optionalServicesPath, optionalServicesOriginal);
}
assert.equal(sandbox.run(["check"]).trim(), "check: ok");
sandbox.remove();

const inventory = run(["inventory"]);
const expectedInventory = {
  rules: countExt("rules", [".md"]),
  commands: countExt("commands", [".md"]),
  subagents: countExt("subagents", [".md"]),
  external: readdirSync(path.join(root, "external"), { withFileTypes: true }).filter((e) => e.isDirectory()).length,
  schemas: countExt(path.join("src", "schemas"), [".json"]),
};
for (const [key, count] of Object.entries(expectedInventory)) {
  assert.match(inventory, new RegExp(`^${key}: ${count}$`, "m"));
}
assert.equal(expectedInventory.commands, expectedCommandCount);
assert.match(inventory, new RegExp(`^skills: ${expectedSkillCount}$`, "m"));

const skillRegistry = JSON.parse(run(["skills", "--json"]));
assert.equal(skillRegistry.count, expectedSkillCount);
assert.equal(skillRegistry.skills.find((skill) => skill.name === "ops-server"), undefined);
const qaReviewSkill = skillRegistry.skills.find((skill) => skill.name === "qa-review");
assert.equal(qaReviewSkill.phase, "review");
assert.match(qaReviewSkill.description, /maintainer who will inherit/i.test(qaReviewSkill.description) ? /./ : /diff|PR|changed files/);
const devFeatureSkill = skillRegistry.skills.find((skill) => skill.name === "dev-feature");
assert.equal(devFeatureSkill.phase, "build");
assert.equal(devFeatureSkill.model_invocation, true);
assert.equal(devFeatureSkill.metadata_source, "frontmatter");
assert.deepEqual(devFeatureSkill.lazy_body, {
  type: "file",
  path: "skills/dev-feature/SKILL.md",
  frontmatter_stripped: true,
});
assert.equal(Object.hasOwn(devFeatureSkill, "body"), false);
assert.equal(devFeatureSkill.targets["claude-code"], path.join(".claude", "skills", "dev-feature", "SKILL.md"));
assert.equal(devFeatureSkill.targets.cline, path.join(".cline", "skills", "dev-feature", "SKILL.md"));

for (const name of ["dev-feature", "dev-fix", "dev-pr-iterate", "lint-kernel", "ops-docs", "ops-swarm", "qa-review", "qa-trace", "verify-test"]) {
  assert.equal(skillRegistry.skills.find((skill) => skill.name === name)?.model_invocation, true, `${name} is canonical model-invocable skill`);
}
for (const retiredOrDemoted of ["ops-flow", "ops-ask", "dev-chore", "arch-contract", "workflow-boss", "dev-spec", "verify-readiness", "qa-sec", "verify-spec"]) {
  assert.equal(skillRegistry.skills.find((skill) => skill.name === retiredOrDemoted), undefined, `${retiredOrDemoted} is not in canonical skills/`);
}

const registry = JSON.parse(run(["commands", "--json"]));
assert.equal(registry.count, expectedCommandCount);
const expectedCommands = [
  "dev-converge",
  "dev-plan",
  "dev-spec",
  "ops-clean",
  "ops-nuke",
  "ops-prune",
  "ship-commit",
  "ship-deploy",
  "ship-release",
  "verify-readiness",
  "workflow-orchestrator",
  ...(hasLocalOpsServerCommand ? ["ops-server"] : []),
];
assert.deepEqual(registry.commands.map((command) => command.name).sort(), expectedCommands.sort());
assert.equal(registry.commands.every((command) => command.model_invocation === false), true);
if (hasLocalOpsServerCommand) {
  const opsServer = registry.commands.find((command) => command.name === "ops-server");
  assert.equal(opsServer?.model_invocation, false);
  assert.equal(opsServer?.lazy_body.path, "commands/ops-server.md");
  const commandSurfaceTargets = Object.entries(targets).filter(([, adapter]) => Boolean(adapter.renderCommand)).map(([id]) => id);
  assert.deepEqual(Object.keys(opsServer.targets).sort(), commandSurfaceTargets.sort());
} else {
  assert.equal(registry.commands.some((command) => command.name === "ops-server"), false);
}
assert.equal(registry.commands.find((command) => command.name === "verify-readiness")?.phase, "verify");
assert.equal(registry.commands.find((command) => command.name === "dev-spec")?.phase, "decide");

const shipCommands = JSON.parse(run(["commands", "--phase", "ship", "--json"]));
assert.equal(shipCommands.commands.every((command) => command.phase === "ship"), true);
assert.equal(shipCommands.commands.every((command) => command.model_invocation === false), true);

// A packaged copy can live under a consumer Git checkout whose node_modules/ is
// ignored. The enclosing repository must not make agent-surface drop its own
// committed manual commands.
const consumerRoot = mkdtempSync(path.join(tmpdir(), "agent-surface-consumer-"));
try {
  execFileSync("git", ["init", "-q"], { cwd: consumerRoot });
  writeFileSync(path.join(consumerRoot, ".gitignore"), "node_modules/\n");
  const packed = JSON.parse(execFileSync(
    "npm",
    ["pack", "--json", "--pack-destination", consumerRoot],
    { cwd: root, encoding: "utf8", maxBuffer: MAX_CAPTURE_BYTES },
  ));
  const modulesRoot = path.join(consumerRoot, "node_modules");
  mkdirSync(modulesRoot);
  execFileSync("tar", ["-xzf", path.join(consumerRoot, packed[0].filename), "-C", modulesRoot]);
  const packagedRoot = path.join(modulesRoot, "agent-surface");
  renameSync(path.join(modulesRoot, "package"), packagedRoot);
  symlinkSync(path.join(root, "node_modules"), path.join(packagedRoot, "node_modules"), "dir");
  const packagedCheck = await import(pathToFileURL(
    path.join(packagedRoot, "src", "compiler", "check.mjs"),
  ));
  const packagedCommands = await packagedCheck.exportableCommands();
  assert.deepEqual(
    packagedCommands.map((command) => command.name).sort(),
    [
      "dev-converge",
      "dev-plan",
      "dev-spec",
      "ops-clean",
      "ops-nuke",
      "ops-prune",
      "ship-commit",
      "ship-deploy",
      "ship-release",
      "verify-readiness",
      "workflow-orchestrator",
    ],
  );
} finally {
  rmSync(consumerRoot, { recursive: true, force: true });
}

const escapeVictim = ownTmp("build-escape-victim");
rmSync(escapeVictim, { recursive: true, force: true });
mkdirSync(escapeVictim, { recursive: true });
writeFileSync(path.join(escapeVictim, "keep.txt"), "keep\n");
// The target resolves from dist/ to this victim on every machine; the build must refuse it by name.
const unsafeBuild = status(["build", "--target", path.relative(path.join(root, "dist"), escapeVictim)]);
assert.notEqual(unsafeBuild.status, 0);
assert.match(`${unsafeBuild.stdout}${unsafeBuild.stderr}`, /unsafe build target/);
assert.equal(existsSync(path.join(escapeVictim, "keep.txt")), true);
rmSync(escapeVictim, { recursive: true, force: true });

// Every rule applies to every request; `check rules` validates rule refs and prints factual size metrics.
const rulesCheck = run(["check", "rules"]);
const attachedRules = rulesCheck.match(/^ {2}attached: (.*)$/m)?.[1].split(", ") ?? [];
assert.deepEqual(attachedRules.sort(), (await readRules()).map((rule) => rule.file).sort());
assert.match(rulesCheck, /^ {2}lines: \d+$/m);
assert.match(rulesCheck, /^ {2}bytes: \d+$/m);
assert.match(rulesCheck, /^ {2}approx_tokens: \d+$/m);
assert.doesNotMatch(rulesCheck, /^ {2}(target_tokens|hard_tokens):/m);
assert.doesNotMatch(rulesCheck, /^errors:$/m);
assert.match(rulesCheck, /^rules check: ok$/m);

console.log("check: ok");
