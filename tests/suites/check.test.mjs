#!/usr/bin/env node
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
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
import { checkSkillMetadata, checkStoredNotices, validateGeneratedTarget } from "../../src/compiler/check.mjs";
import { STORED_NOTICES } from "../../src/compiler/notices.mjs";
import { gitIgnoredPaths } from "../../src/compiler/proc.mjs";
import { grokBuildLayout, kiloConfigPath, traeRuleFolder, vsCodeUserRoot } from "../../src/compiler/roots.mjs";
import { readRules } from "../../src/compiler/source-primitives.mjs";
import { parseSkill } from "../../src/compiler/skills.mjs";
import { antigravityCliStaticOutputs, producerEmitsFor, targets } from "../../src/compiler/targets.mjs";
import {
  disposableCheckout,
  expectedCommandCount,
  expectedSkillCount,
  files,
  hasLocalOpsServerSkill,
  hasLocalOpsSwarmSkill,
  hasLocalPentestInitCommand,
  hasLocalPentestReportCommand,
  hasLocalPentestVulnCtfSkill,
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
// - real-proof: Antigravity CLI 1.4.2 `plugin validate --json`, recorded in docs/targets.md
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
  assert.deepEqual(
    bodyErrors("## Procedure\n\nRun checks.\n\n## Deliverable\n\nReturn the diff summary.\n"),
    [],
    "valid skill without a literal ## Output heading passes metadata validation",
  );
  assert.deepEqual(
    bodyErrors("## Output\n\n````markdown\n```\n````\n"),
    [],
    "valid four-backtick fence containing a single literal three-backtick line passes metadata validation",
  );

  // D12 + F025 + F016: kiloConfigPath accepts string or context; antigravity-cli README omits volatile skill counts;
  // validateGeneratedTarget normalizes Windows backslash provenance separators.
  assert.equal(kiloConfigPath("user"), path.join(".config", "kilo", "kilo.jsonc"));
  assert.equal(kiloConfigPath({ scope: "user" }), path.join(".config", "kilo", "kilo.jsonc"));
  assert.equal(kiloConfigPath({ scope: "project" }), "kilo.jsonc");
  const agyOutputs = await antigravityCliStaticOutputs({
    skills: [{ name: "dev-fix" }, { name: "ops-server" }, { name: "ops-swarm" }],
  }, { mode: "build" });
  const agyReadme = agyOutputs.find((o) => o.relativeOutput.endsWith("README.md"));
  assert.doesNotMatch(agyReadme.content, /^Packaged skills:/m);
  const dshWindowsOutputs = [
    { source: "external\\archify\\archify\\SKILL.md", relativeOutput: path.join(".dsh", "skills", "archify", "SKILL.md"), content: "---\nname: archify\n---\n" },
    { source: "skills\\dev-feature\\SKILL.md", relativeOutput: path.join(".dsh", "skills", "dev-feature", "SKILL.md"), content: "---\nname: dev-feature\n---\n" },
  ];
  assert.deepEqual(validateGeneratedTarget("dsh", dshWindowsOutputs), []);
  const dshBlockedCommand = validateGeneratedTarget("dsh", [
    ...dshWindowsOutputs,
    { source: "commands\\probe.md", relativeOutput: path.join(".dsh", "skills", "probe", "SKILL.md"), content: "---\nname: probe\n---\n" },
  ]);
  assert.ok(dshBlockedCommand.some((err) => err.includes("unstable command")), "F016: Windows commands\\ provenance must fail DSH check");

  // F033: malformed non-array stored-notice collection and non-object items must fail checkStoredNotices.
  const malformedNoticeErrors = [];
  checkStoredNotices(malformedNoticeErrors, { dsh: STORED_NOTICES.dsh[0] });
  assert.ok(
    malformedNoticeErrors.some((err) => /stored notices for dsh must be an array/.test(err)),
    `F033: non-array stored notice collection must fail validation, got: ${JSON.stringify(malformedNoticeErrors)}`,
  );
  const badItemErrors = [];
  checkStoredNotices(badItemErrors, { dsh: [null] });
  assert.ok(
    badItemErrors.some((err) => /stored notice for dsh must be an object/.test(err)),
    `F033: non-object stored notice entry must fail validation, got: ${JSON.stringify(badItemErrors)}`,
  );

  // F029: gitIgnoredPaths must fail closed when git check-ignore fails inside a confirmed Git repo.
  // SUBSTITUTE_JUSTIFICATION
  // - substitute: an injected `spawn` returning ENOBUFS or exit 128 on `git check-ignore`
  // - replaces: corrupting the real checkout's `.git` metadata or exhausting real OS buffers
  // - necessity: unit-level fault injection proves fail-closed error propagation on non-0/1 outcomes
  // - real-option: the large-batch CLI regression below runs the real git binary over >1 MiB of ignored paths
  // - proof-limit: proves error handling in gitIgnoredPaths, not git's own exit code table
  // - real-proof: the multi-skill >1 MiB ignored-companion CLI test in this suite runs real git + build + install
  assert.throws(
    () => gitIgnoredPaths(["skills/dev-fix/SKILL.md"], {
      spawn: () => ({ status: null, error: Object.assign(new Error("spawnSync git ENOBUFS"), { code: "ENOBUFS" }), stdout: "" }),
    }),
    /git check-ignore failed.*ENOBUFS/,
  );
  assert.throws(
    () => gitIgnoredPaths(["skills/dev-fix/SKILL.md"], {
      spawn: () => ({ status: 128, stderr: "fatal: bad repo\n", stdout: "" }),
    }),
    /git check-ignore failed.*fatal: bad repo/,
  );
}
assert.deepEqual(
  [...producerEmitsFor(targets.cline)].sort(),
  ["external", "ignores", "mcps", "rules", "skills", "subagents"],
);
assert.equal(grokBuildLayout.instruction({ scope: "user" }), path.join(".grok", "AGENTS.md"));
assert.equal(grokBuildLayout.instruction({ scope: "project" }), "AGENTS.md");
assert.equal(traeRuleFolder(), path.join(".trae", "rules"));
assert.equal(
  (await targets.vscode.staticOutputs([], { scope: "user" }))[0].relativeOutput,
  path.join(vsCodeUserRoot("Code", { scope: "user" }), "prompts", "agent-surface.instructions.md"),
);

// Every case below rewrites a tracked registry file, so it runs in a disposable checkout: neither
// the rewrite nor an interrupted run can reach the shared one.
const sandbox = disposableCheckout({ linkSubmodules: true });

// Undeclared Git-ignored skills and companions (even unreadable local overlays like
// 000 files or local .vscode/ editor settings) must be filtered before opening/copying.
{
  const gitignorePath = path.join(sandbox.root, ".gitignore");
  const gitignoreOriginal = readFileSync(gitignorePath, "utf8");
  const legacySkillDir = path.join(sandbox.root, "skills", "ops-legacy-ignored");
  const legacySkillFile = path.join(legacySkillDir, "SKILL.md");
  const legacyCompanion = path.join(legacySkillDir, "notes.md");
  const devFixVscodeDir = path.join(sandbox.root, "skills", "dev-fix", ".vscode");
  const devFixSettings = path.join(devFixVscodeDir, "settings.json");
  const destDir = mkdtempSync(ownTmp("f001-legacy-ignored-"));
  const devDest = mkdtempSync(ownTmp("f001-dev-"));
  writeFileSync(gitignorePath, `${gitignoreOriginal}\nskills/ops-legacy-ignored/\n`);
  mkdirSync(legacySkillDir, { recursive: true });
  writeFileSync(legacySkillFile, "---\nname: ops-legacy-ignored\ndescription: \"Legacy ignored skill.\"\n---\nSecret ops steps.\n");
  writeFileSync(legacyCompanion, "Local notes\n");
  mkdirSync(devFixVscodeDir, { recursive: true });
  writeFileSync(devFixSettings, "{\"editor.tabSize\":3}\n");
  try {
    assert.equal(sandbox.run(["check"]).trim(), "check: ok");
    const listed = JSON.parse(sandbox.run(["skills", "--json"]));
    assert.equal(listed.skills.some((skill) => skill.name === "ops-legacy-ignored"), false, "gitignored undeclared skill must not appear in skills --json");
    assert.match(sandbox.run(["build", "--target", "codex"]), /^codex: \d+ outputs rendered/m);
    assert.equal(existsSync(path.join(sandbox.root, "dist", "codex", ".agents", "skills", "ops-legacy-ignored", "SKILL.md")), false, "gitignored undeclared skill must not leak into codex build");
    assert.equal(existsSync(path.join(sandbox.root, "dist", "codex", ".agents", "skills", "dev-fix", ".vscode", "settings.json")), false, "gitignored companion .vscode/settings.json must not leak into codex build");
    sandbox.run(["install", "--target", "codex", "--category", "development", "--no-mcps", "--dest", destDir], { env: { ...process.env, HOME: destDir, USERPROFILE: destDir } });
    assert.equal(existsSync(path.join(destDir, ".agents", "skills", "ops-legacy-ignored", "SKILL.md")), false, "gitignored undeclared skill must not leak into codex install");
    assert.equal(existsSync(path.join(destDir, ".agents", "skills", "dev-fix", ".vscode", "settings.json")), false, "gitignored companion .vscode/settings.json must not leak into codex install");

    if (process.platform !== "win32") {
      chmodSync(legacyCompanion, 0o000);
      try {
        const listedWithUnreadableCompanion = JSON.parse(sandbox.run(["skills", "--json"]));
        assert.equal(listedWithUnreadableCompanion.skills.some((skill) => skill.name === "ops-legacy-ignored"), false);
        sandbox.run(["install", "--target", "codex", "--category", "development", "--no-mcps", "--dest", devDest], { env: { ...process.env, HOME: devDest, USERPROFILE: devDest } });
      } finally {
        chmodSync(legacyCompanion, 0o600);
      }

      chmodSync(legacySkillFile, 0o000);
      try {
        const listedWithUnreadableBody = JSON.parse(sandbox.run(["skills", "--json"]));
        assert.equal(listedWithUnreadableBody.skills.some((skill) => skill.name === "ops-legacy-ignored"), false);
        assert.equal(sandbox.run(["check"]).trim(), "check: ok");
        sandbox.run(["install", "--target", "codex", "--category", "development", "--no-mcps", "--dest", devDest], { env: { ...process.env, HOME: devDest, USERPROFILE: devDest } });
      } finally {
        chmodSync(legacySkillFile, 0o600);
      }
    }
  } finally {
    writeFileSync(gitignorePath, gitignoreOriginal);
    rmSync(legacySkillDir, { recursive: true, force: true });
    rmSync(devFixVscodeDir, { recursive: true, force: true });
    rmSync(destDir, { recursive: true, force: true });
    rmSync(devDest, { recursive: true, force: true });
  }
}

// F029: batched git check-ignore across multiple skills whose combined ignored-path output
// exceeds Node's 1 MiB default spawnSync buffer must still exclude every ignored companion
// while retaining explicitly unignored companions in both build and install.
{
  const targetSkills = ["dev-fix", "dev-spec", "dev-feature", "dev-refactor"];
  const createdDirs = [];
  const largeIgnoreDest = mkdtempSync(ownTmp("f029-large-ignore-"));
  const padding = "data-".repeat(23);
  try {
    for (const skillName of targetSkills) {
      const genDir = path.join(sandbox.root, "skills", skillName, "references", "generated-examples");
      mkdirSync(genDir, { recursive: true });
      createdDirs.push(genDir);
      writeFileSync(path.join(genDir, ".gitignore"), "*.json\n!kept.json\n");
      writeFileSync(path.join(genDir, "kept.json"), "{}\n");
      for (let i = 0; i < 1400; i += 1) {
        const name = `snapshot-${String(i).padStart(5, "0")}-example-${padding}en.json`;
        writeFileSync(path.join(genDir, name), "{}\n");
      }
    }
    sandbox.run(["build", "--target", "codex"]);
    sandbox.run(
      ["install", "--target", "codex", "--category", "development", "--no-mcps", "--dest", largeIgnoreDest],
      { env: { ...process.env, HOME: largeIgnoreDest, USERPROFILE: largeIgnoreDest } },
    );
    for (const [label, base] of [
      ["build", path.join(sandbox.root, "dist", "codex", ".agents", "skills")],
      ["install", path.join(largeIgnoreDest, ".agents", "skills")],
    ]) {
      const emitted = files(base).map((file) => path.relative(base, file).split(path.sep).join("/"));
      const leaked = emitted.filter((rel) => /\/references\/generated-examples\/snapshot-.*\.json$/.test(rel));
      const kept = emitted.filter((rel) => /\/references\/generated-examples\/kept\.json$/.test(rel));
      assert.equal(leaked.length, 0, `F029 (${label}): leaked ${leaked.length} ignored companion files`);
      assert.equal(kept.length, targetSkills.length, `F029 (${label}): expected ${targetSkills.length} kept.json companions, got ${kept.length}`);
    }
  } finally {
    for (const genDir of createdDirs) rmSync(genDir, { recursive: true, force: true });
    rmSync(path.join(sandbox.root, "dist"), { recursive: true, force: true });
    rmSync(largeIgnoreDest, { recursive: true, force: true });
  }
}

// Declared private L2 overlays (`skills/ops-server`, `skills/ops-swarm`, `skills/pentest-vuln-ctf`)
// and private L3 command overlays (`commands/pentest-init`, `commands/pentest-report`) carry only
// their explicit allowlisted companions, never open/copy undeclared local files (even 0o000, scripts,
// or .vscode), stay excluded from general/development installs, and install cleanly under `--category private`.
{
  const opsServerDir = path.join(sandbox.root, "skills", "ops-server");
  const opsSwarmDir = path.join(sandbox.root, "skills", "ops-swarm");
  const pentestSkillDir = path.join(sandbox.root, "skills", "pentest-vuln-ctf");
  const pentestInitDir = path.join(sandbox.root, "commands", "pentest-init");
  const pentestReportDir = path.join(sandbox.root, "commands", "pentest-report");
  const opsServerNotes = path.join(opsServerDir, "notes.md");
  const generalDest = mkdtempSync(ownTmp("f002-general-"));
  const devDest = mkdtempSync(ownTmp("f002-dev-"));
  const privateDest = mkdtempSync(ownTmp("f002-private-"));
  mkdirSync(opsServerDir, { recursive: true });
  mkdirSync(path.join(opsSwarmDir, "references"), { recursive: true });
  mkdirSync(path.join(opsSwarmDir, ".vscode"), { recursive: true });
  mkdirSync(path.join(pentestSkillDir, "references"), { recursive: true });
  mkdirSync(path.join(pentestInitDir, "scripts"), { recursive: true });
  mkdirSync(path.join(pentestReportDir, "references"), { recursive: true });
  writeFileSync(
    path.join(opsServerDir, "SKILL.md"),
    "---\nname: ops-server\ndescription: \"Private server overlay.\"\n---\n## Objective\nOperate private servers.\n\n## Output\nReport command results.\n",
  );
  writeFileSync(opsServerNotes, "Undeclared private notes\n");
  writeFileSync(
    path.join(opsSwarmDir, "SKILL.md"),
    "---\nname: ops-swarm\ndescription: \"Private swarm overlay.\"\n---\n## Objective\nSee `references/report-template.md`, `references/runtime-catalog.md`, and `references/runtime-launch.md`.\n\n## Output\nReport swarm findings.\n",
  );
  writeFileSync(path.join(opsSwarmDir, "references", "report-template.md"), "# Report Template\n");
  writeFileSync(path.join(opsSwarmDir, "references", "runtime-catalog.md"), "# Runtime Catalog\n");
  writeFileSync(path.join(opsSwarmDir, "references", "runtime-launch.md"), "# Runtime Launch\n");
  writeFileSync(path.join(opsSwarmDir, "references", "local-draft.md"), "# Undeclared Draft\n");
  writeFileSync(path.join(opsSwarmDir, ".vscode", "settings.json"), "{\"editor.tabSize\":2}\n");
  writeFileSync(
    path.join(pentestSkillDir, "SKILL.md"),
    "---\nname: pentest-vuln-ctf\ndescription: \"Private security execution overlay.\"\n---\n## Objective\nSee `references/historical-experiences.md`, `references/ttps-cloud.md`, `references/ttps-linux.md`, `references/ttps-macos-ics.md`, `references/ttps-recon-ti.md`, and `references/ttps-windows.md`.\n",
  );
  for (const ref of [
    "historical-experiences.md",
    "ttps-cloud.md",
    "ttps-linux.md",
    "ttps-macos-ics.md",
    "ttps-recon-ti.md",
    "ttps-windows.md",
  ]) {
    writeFileSync(path.join(pentestSkillDir, "references", ref), `# ${ref}\n`);
  }
  writeFileSync(path.join(pentestSkillDir, "references", "scratch.md"), "# Undeclared Scratch\n");
  writeFileSync(
    path.join(pentestInitDir, "SKILL.md"),
    "---\nname: pentest-init\nphase: observe\ndescription: \"Private engagement bootstrap overlay.\"\n---\n## Objective\nInitialize workspace and hand off to `pentest-vuln-ctf` and `/pentest-report`.\n",
  );
  writeFileSync(path.join(pentestInitDir, "scripts", "sync-materials.mjs"), "console.log('undeclared script');\n");
  writeFileSync(
    path.join(pentestReportDir, "SKILL.md"),
    "---\nname: pentest-report\nphase: ship\ndescription: \"Private security reporting overlay.\"\n---\n## Objective\nFollow `references/report-profiles.md`.\n",
  );
  writeFileSync(path.join(pentestReportDir, "references", "report-profiles.md"), "# Report Profiles\n");
  writeFileSync(path.join(pentestReportDir, "references", "draft.md"), "# Undeclared Draft\n");
  try {
    if (process.platform !== "win32") chmodSync(opsServerNotes, 0o000);
    assert.equal(sandbox.run(["check"]).trim(), "check: ok");
    const listed = JSON.parse(sandbox.run(["skills", "--json"]));
    assert.equal(listed.skills.find((skill) => skill.name === "ops-server")?.model_invocation, true);
    assert.equal(listed.skills.find((skill) => skill.name === "ops-swarm")?.model_invocation, true);
    assert.equal(listed.skills.find((skill) => skill.name === "pentest-vuln-ctf")?.model_invocation, true);
    const listedCommands = JSON.parse(sandbox.run(["commands", "--json"]));
    assert.equal(listedCommands.commands.find((command) => command.name === "pentest-init")?.model_invocation, false);
    assert.equal(listedCommands.commands.find((command) => command.name === "pentest-report")?.model_invocation, false);

    sandbox.run(["install", "--target", "codex", "--no-mcps", "--dest", generalDest], { env: { ...process.env, HOME: generalDest, USERPROFILE: generalDest } });
    for (const priv of ["ops-server", "ops-swarm", "pentest-vuln-ctf", "pentest-init", "pentest-report"]) {
      assert.equal(existsSync(path.join(generalDest, ".agents", "skills", priv)), false, `general install excluded ${priv}`);
    }

    sandbox.run(["install", "--target", "codex", "--category", "development", "--no-mcps", "--dest", devDest], { env: { ...process.env, HOME: devDest, USERPROFILE: devDest } });
    for (const priv of ["ops-server", "ops-swarm", "pentest-vuln-ctf", "pentest-init", "pentest-report"]) {
      assert.equal(existsSync(path.join(devDest, ".agents", "skills", priv)), false, `development install excluded ${priv}`);
    }

    sandbox.run(["install", "--target", "codex,dsh", "--category", "private", "--no-mcps", "--dest", privateDest], { env: { ...process.env, HOME: privateDest, USERPROFILE: privateDest } });
    assert.equal(existsSync(path.join(privateDest, ".agents", "skills", "ops-server", "SKILL.md")), true);
    assert.equal(existsSync(path.join(privateDest, ".agents", "skills", "ops-server", "notes.md")), false);
    assert.equal(existsSync(path.join(privateDest, ".dsh", "skills", "ops-server", "SKILL.md")), true);
    assert.equal(existsSync(path.join(privateDest, ".dsh", "skills", "ops-swarm", "SKILL.md")), true);
    assert.equal(existsSync(path.join(privateDest, ".dsh", "skills", "pentest-vuln-ctf", "SKILL.md")), true);
    assert.equal(existsSync(path.join(privateDest, ".dsh", "skills", "pentest-init")), false);
    assert.equal(existsSync(path.join(privateDest, ".dsh", "skills", "pentest-report")), false);
    assert.equal(existsSync(path.join(privateDest, ".agents", "skills", "ops-swarm", "references", "report-template.md")), true);
    assert.equal(existsSync(path.join(privateDest, ".agents", "skills", "ops-swarm", "references", "runtime-catalog.md")), true);
    assert.equal(existsSync(path.join(privateDest, ".agents", "skills", "ops-swarm", "references", "runtime-launch.md")), true);
    assert.equal(existsSync(path.join(privateDest, ".agents", "skills", "ops-swarm", "references", "local-draft.md")), false);
    assert.equal(existsSync(path.join(privateDest, ".agents", "skills", "ops-swarm", ".vscode", "settings.json")), false);
    assert.equal(existsSync(path.join(privateDest, ".agents", "skills", "pentest-vuln-ctf", "SKILL.md")), true);
    assert.equal(existsSync(path.join(privateDest, ".agents", "skills", "pentest-vuln-ctf", "references", "historical-experiences.md")), true);
    assert.equal(existsSync(path.join(privateDest, ".agents", "skills", "pentest-vuln-ctf", "references", "ttps-linux.md")), true);
    assert.equal(existsSync(path.join(privateDest, ".agents", "skills", "pentest-vuln-ctf", "references", "scratch.md")), false);
    assert.match(
      readFileSync(path.join(privateDest, ".agents", "skills", "pentest-vuln-ctf", "agents", "openai.yaml"), "utf8"),
      /^  allow_implicit_invocation: true$/m,
    );
    assert.equal(existsSync(path.join(privateDest, ".agents", "skills", "pentest-init", "SKILL.md")), true);
    assert.equal(existsSync(path.join(privateDest, ".agents", "skills", "pentest-init", "scripts", "sync-materials.mjs")), false);
    assert.match(
      readFileSync(path.join(privateDest, ".agents", "skills", "pentest-init", "agents", "openai.yaml"), "utf8"),
      /^  allow_implicit_invocation: false$/m,
    );
    assert.equal(existsSync(path.join(privateDest, ".agents", "skills", "pentest-report", "SKILL.md")), true);
    assert.equal(existsSync(path.join(privateDest, ".agents", "skills", "pentest-report", "references", "report-profiles.md")), true);
    assert.equal(existsSync(path.join(privateDest, ".agents", "skills", "pentest-report", "references", "draft.md")), false);
    assert.match(
      readFileSync(path.join(privateDest, ".agents", "skills", "pentest-report", "agents", "openai.yaml"), "utf8"),
      /^  allow_implicit_invocation: false$/m,
    );
  } finally {
    if (process.platform !== "win32" && existsSync(opsServerNotes)) chmodSync(opsServerNotes, 0o600);
    rmSync(opsServerDir, { recursive: true, force: true });
    rmSync(opsSwarmDir, { recursive: true, force: true });
    rmSync(pentestSkillDir, { recursive: true, force: true });
    rmSync(pentestInitDir, { recursive: true, force: true });
    rmSync(pentestReportDir, { recursive: true, force: true });
    rmSync(generalDest, { recursive: true, force: true });
    rmSync(devDest, { recursive: true, force: true });
    rmSync(privateDest, { recursive: true, force: true });
  }
  // Clean checkout with none of the private overlays still passes check and build.
  assert.equal(sandbox.run(["check"]).trim(), "check: ok");
}

// docs/targets.md parity: every implemented target must be documented, and unimplemented rows fail check.
const targetsDocPath = path.join(sandbox.root, "docs", "targets.md");
const targetsDocOriginal = readFileSync(targetsDocPath, "utf8");
try {
  const missingCodexDoc = targetsDocOriginal.replace(/^\| `codex`[^\n]*\n/m, "");
  assert.notEqual(missingCodexDoc, targetsDocOriginal);
  writeFileSync(targetsDocPath, missingCodexDoc);
  const missingTargetRes = sandbox.status(["check"]);
  assert.equal(missingTargetRes.status, 1);
  assert.match(missingTargetRes.stderr, /docs\/targets\.md missing target: codex/);

  const bogusTargetDoc = targetsDocOriginal.replace(
    /^\| `codex`/m,
    "| `bogus-host` | a | b | c | d |\n| `codex`",
  );
  writeFileSync(targetsDocPath, bogusTargetDoc);
  const bogusTargetRes = sandbox.status(["check"]);
  assert.equal(bogusTargetRes.status, 1);
  assert.match(bogusTargetRes.stderr, /docs\/targets\.md lists unimplemented target: bogus-host/);
} finally {
  writeFileSync(targetsDocPath, targetsDocOriginal);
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
  mutated.services["hack-skills"].served_by = ["rev-skills"];
  writeFileSync(optionalServicesPath, `${JSON.stringify(mutated, null, 2)}\n`);
  const r = sandbox.status(["check"]);
  assert.equal(r.status, 1, "served_by must reference a first-party mcp service");
  assert.match(`${r.stdout}${r.stderr}`, /server "rev-skills" must be a first-party mcp service/);
} finally {
  writeFileSync(optionalServicesPath, optionalServicesOriginal);
}
assert.equal(sandbox.run(["check"]).trim(), "check: ok");

// Companion link & presence validation: singular `reference/` or a deleted companion must fail check and check:skills.
const devSpecPath = path.join(sandbox.root, "skills", "dev-spec", "SKILL.md");
const devSpecOriginal = readFileSync(devSpecPath, "utf8");
try {
  writeFileSync(devSpecPath, devSpecOriginal.replace("references/combo-handoff-protocol.md", "reference/combo-handoff-protocol.md"));
  const singularRes = sandbox.status(["check", "skills"]);
  assert.equal(singularRes.status, 1, "singular reference/ path in a skill body must fail check:skills");
  assert.match(`${singularRes.stdout}${singularRes.stderr}`, /singular companion path "reference\/combo-handoff-protocol\.md"/);
} finally {
  writeFileSync(devSpecPath, devSpecOriginal);
}

const devSpecRefPath = path.join(sandbox.root, "skills", "dev-spec", "references", "combo-handoff-protocol.md");
const devSpecRefOriginal = readFileSync(devSpecRefPath, "utf8");
try {
  rmSync(devSpecRefPath);
  const missingCheck = sandbox.status(["check"]);
  assert.equal(missingCheck.status, 1, "deleting a referenced companion must fail check");
  assert.match(`${missingCheck.stdout}${missingCheck.stderr}`, /missing from carried resources/);
  const missingSkills = sandbox.status(["check", "skills"]);
  assert.equal(missingSkills.status, 1, "deleting a referenced companion must fail check:skills");
  assert.match(`${missingSkills.stdout}${missingSkills.stderr}`, /missing from carried resources/);
} finally {
  writeFileSync(devSpecRefPath, devSpecRefOriginal);
}
assert.equal(sandbox.run(["check"]).trim(), "check: ok");

// Grimoire-only L4 skill invoked via slash syntax (e.g. `/verify-readiness`) must fail check.
{
  const shipCommitPath = path.join(sandbox.root, "commands", "ship-commit.md");
  const shipCommitOriginal = readFileSync(shipCommitPath, "utf8");
  try {
    writeFileSync(shipCommitPath, `${shipCommitOriginal}\nRun \`/verify-readiness\` before tagging.\n`);
    const slashCheck = sandbox.status(["check"]);
    assert.equal(slashCheck.status, 1, "slash invocation of Grimoire-only skill must fail check");
    assert.match(`${slashCheck.stdout}${slashCheck.stderr}`, /Grimoire-only skill verify-readiness must be retrieved via Grimoire, not invoked as \/verify-readiness/);
    const slashCmds = sandbox.status(["check", "commands"]);
    assert.equal(slashCmds.status, 1, "slash invocation of Grimoire-only skill must fail check:commands");
  } finally {
    writeFileSync(shipCommitPath, shipCommitOriginal);
  }
}
// F022: aggregate `check` retains and surfaces rule-wording warnings while keeping exit 0.
{
  const coreRulePath = path.join(sandbox.root, "rules", "core.md");
  const coreRuleOriginal = readFileSync(coreRulePath, "utf8");
  try {
    writeFileSync(coreRulePath, `${coreRuleOriginal}\nZERO TOLERANCE\n`);
    const warnCheck = sandbox.status(["check"]);
    assert.equal(warnCheck.status, 0, "rule warning alone must not fail check");
    assert.match(`${warnCheck.stdout}${warnCheck.stderr}`, /WARN: rules\/core\.md: absolute wording/);
  } finally {
    writeFileSync(coreRulePath, coreRuleOriginal);
  }
}
assert.equal(sandbox.run(["check"]).trim(), "check: ok");
sandbox.remove();

const inventory = run(["inventory"]);
const expectedMcpCount = Object.values(JSON.parse(readFileSync(path.join(root, "src", "registry", "optional-services.json"), "utf8")).services)
  .filter((service) => service.kind === "mcp").length;
const expectedInventory = {
  rules: countExt("rules", [".md"]),
  commands: expectedCommandCount,
  subagents: countExt("subagents", [".md"]),
  mcps: expectedMcpCount,
  external: readdirSync(path.join(root, "external"), { withFileTypes: true }).filter((e) => e.isDirectory()).length,
  schemas: countExt(path.join("src", "schemas"), [".json"]),
};
for (const [key, count] of Object.entries(expectedInventory)) {
  assert.match(inventory, new RegExp(`^${key}: ${count}$`, "m"));
}
assert.match(inventory, new RegExp(`^skills: ${expectedSkillCount}$`, "m"));

const skillRegistry = JSON.parse(run(["skills", "--json"]));
assert.equal(skillRegistry.count, expectedSkillCount);
if (hasLocalOpsServerSkill) {
  const opsServerSkill = skillRegistry.skills.find((skill) => skill.name === "ops-server");
  assert.equal(opsServerSkill?.model_invocation, true);
  assert.equal(opsServerSkill?.lazy_body.path, "skills/ops-server/SKILL.md");
} else {
  assert.equal(skillRegistry.skills.find((skill) => skill.name === "ops-server"), undefined);
}
if (hasLocalOpsSwarmSkill) {
  const opsSwarmSkill = skillRegistry.skills.find((skill) => skill.name === "ops-swarm");
  assert.equal(opsSwarmSkill?.model_invocation, true);
  assert.equal(opsSwarmSkill?.lazy_body.path, "skills/ops-swarm/SKILL.md");
} else {
  assert.equal(skillRegistry.skills.find((skill) => skill.name === "ops-swarm"), undefined);
}
if (hasLocalPentestVulnCtfSkill) {
  const pentestSkill = skillRegistry.skills.find((skill) => skill.name === "pentest-vuln-ctf");
  assert.equal(pentestSkill?.model_invocation, true);
  assert.equal(pentestSkill?.lazy_body.path, "skills/pentest-vuln-ctf/SKILL.md");
} else {
  assert.equal(skillRegistry.skills.find((skill) => skill.name === "pentest-vuln-ctf"), undefined);
}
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

for (const name of ["dev-feature", "dev-fix", "dev-refactor", "dev-spec", "lint-kernel", "qa-review", "qa-trace", "verify-test"]) {
  assert.equal(skillRegistry.skills.find((skill) => skill.name === name)?.model_invocation, true, `${name} is canonical model-invocable skill`);
}
for (const retiredOrDemoted of [
  "ops-flow", "ops-ask", "dev-chore", "dev-plan", "dev-pr-iterate", "ops-docs",
  "arch-contract", "workflow-boss", "workflow-orchestrator", "verify-readiness",
  "ops-pentest-report", "ship-deploy", "qa-sec", "verify-spec",
]) {
  assert.equal(skillRegistry.skills.find((skill) => skill.name === retiredOrDemoted), undefined, `${retiredOrDemoted} is not in canonical skills/`);
}

const registry = JSON.parse(run(["commands", "--json"]));
assert.equal(registry.count, expectedCommandCount);
const expectedPublicCommands = [
  "arch-contract",
  "arch-diagram",
  "arch-roadmap",
  "boot-concept",
  "boot-new",
  "boot-report",
  "ops-clean",
  "ops-deps",
  "ops-docs",
  "ops-instruction-prune",
  "ops-nuke",
  "ship-commit",
  "ship-release",
];
const expectedLocalCommands = [
  ...expectedPublicCommands,
  ...(hasLocalPentestInitCommand ? ["pentest-init"] : []),
  ...(hasLocalPentestReportCommand ? ["pentest-report"] : []),
].sort();
assert.deepEqual(registry.commands.map((command) => command.name).sort(), expectedLocalCommands);
assert.equal(registry.commands.every((command) => command.model_invocation === false), true);
assert.equal(registry.commands.some((command) => command.name === "ops-server"), false);
assert.equal(registry.commands.some((command) => command.name === "ops-swarm"), false);
assert.equal(registry.commands.find((command) => command.name === "ops-clean")?.phase, "improve");
assert.equal(registry.commands.find((command) => command.name === "boot-report")?.phase, "observe");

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
    expectedPublicCommands,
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

// Security workspace Makefile blueprints must fail closed when git ls-files errors,
// pass on a clean Git repo with untracked ignored files, and fail when ignored files are tracked.
const securityBlueprint = readFileSync(
  path.join(root, "commands", "boot-new", "references", "security.md"),
  "utf8",
);
const securityMakeBlocks = [...securityBlueprint.matchAll(/```make\n([\s\S]*?)```/g)].map((m) => m[1]);
assert.equal(securityMakeBlocks.length, 2, "security.md must define both engagement and CTF Makefile blocks");
if (process.platform !== "win32") {
  const probeRoot = mkdtempSync(path.join(tmpdir(), "agent-surface-sec-make-"));
  try {
    const probeEnv = { ...process.env, GIT_CEILING_DIRECTORIES: probeRoot };
    for (const [index, makefile] of securityMakeBlocks.entries()) {
      const label = `security.md Makefile #${index + 1}`;
      // 1. Non-Git directory: git ls-files fails; make check must fail closed (non-zero).
      const nonGitDir = path.join(probeRoot, `nongit-${index}`);
      mkdirSync(nonGitDir);
      writeFileSync(path.join(nonGitDir, "Makefile"), makefile);
      const nonGitResult = spawnSync("make", ["check"], { cwd: nonGitDir, env: probeEnv, encoding: "utf8" });
      assert.notEqual(
        nonGitResult.status,
        0,
        `${label}: make check must fail closed outside a Git repository (stdout=${JSON.stringify(nonGitResult.stdout)}, stderr=${JSON.stringify(nonGitResult.stderr)})`,
      );

      // 2. Clean Git repo with untracked ignored artifacts: make check must pass.
      const repoDir = path.join(probeRoot, `repo-${index}`);
      mkdirSync(path.join(repoDir, "loot"), { recursive: true });
      execFileSync("git", ["init", "-q"], { cwd: repoDir, env: probeEnv });
      writeFileSync(path.join(repoDir, ".gitignore"), "loot/*\n*.qcow2\n");
      writeFileSync(path.join(repoDir, "Makefile"), makefile);
      writeFileSync(path.join(repoDir, "loot", "secret.txt"), "redacted\n");
      writeFileSync(path.join(repoDir, "vm.qcow2"), "image\n");
      const cleanResult = spawnSync("make", ["check"], { cwd: repoDir, env: probeEnv, encoding: "utf8" });
      assert.equal(
        cleanResult.status,
        0,
        `${label}: make check must pass when ignored files are untracked (stderr=${cleanResult.stderr})`,
      );

      // 3. Force-tracked ignored artifacts: make check must fail closed.
      execFileSync("git", ["add", "-f", "loot/secret.txt", "vm.qcow2"], { cwd: repoDir, env: probeEnv });
      const dirtyResult = spawnSync("make", ["check"], { cwd: repoDir, env: probeEnv, encoding: "utf8" });
      assert.notEqual(
        dirtyResult.status,
        0,
        `${label}: make check must fail when ignored files are tracked in Git`,
      );
    }
  } finally {
    rmSync(probeRoot, { recursive: true, force: true });
  }
}

console.log("check: ok");
