#!/usr/bin/env node
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readCommands } from "../../src/compiler/commands.mjs";
import { readSkills } from "../../src/compiler/skills.mjs";
import { targetOutputs, targetProducers, targets } from "../../src/compiler/targets.mjs";
import {
  hasLocalOpsServerSkill,
  hasLocalPentestInitCommand,
  hasLocalPentestReportCommand,
  hasLocalPentestVulnCtfSkill,
  root,
} from "../lib/helpers.mjs";

const publishableCommandPaths = new Set(
  execFileSync("git", ["ls-files", "--cached", "--others", "--exclude-standard", "--", "commands/*.md", "commands/*/SKILL.md"], {
    cwd: root,
    encoding: "utf8",
  }).split(/\r?\n/).filter(Boolean),
);
const allCommands = await readCommands();
const publishableCommands = allCommands.filter((command) => publishableCommandPaths.has(command.relativePath));
const publishableSkillPaths = new Set(
  execFileSync("git", ["ls-files", "--cached", "--others", "--exclude-standard", "--", "skills/*/SKILL.md"], {
    cwd: root,
    encoding: "utf8",
  }).split(/\r?\n/).filter(Boolean),
);
const allSkills = await readSkills();
const publishableSkills = allSkills.filter((skill) => publishableSkillPaths.has(skill.relativePath));
const catalog = { commands: publishableCommands, skills: publishableSkills };
const localCatalog = { commands: allCommands, skills: allSkills };
const canonicalDevFeature = publishableSkills.find((skill) => skill.name === "dev-feature").text;
for (const [target, adapter] of Object.entries(targets)) {
  if (adapter.renderSkill) {
    assert.ok(
      targetProducers(adapter).some((producer) => producer.id === "external-skills"),
      `${target}: native skill root also receives configured external skill packs`,
    );
  }
  const outputs = await targetOutputs(adapter, catalog, {
    target,
    scope: "user",
    mode: "build",
    agentName: "agent",
    categoryFilter: null,
    optionalServices: null,
  });
  const safeOutput = outputs.find((output) =>
    output.source === "skills/dev-feature/SKILL.md" && output.relativeOutput.endsWith("SKILL.md"));
  assert.ok(safeOutput, `${target}: canonical dev-feature skill emitted`);
  assert.equal(safeOutput.content, canonicalDevFeature, `${target}: canonical skill remains unchanged`);
  assert.equal(
    outputs.some((output) => output.source === "commands/ops-nuke.md"),
    target !== "dsh",
    `${target}: manual command distribution matches the native surface`,
  );
  assert.equal(
    outputs.some((output) => output.source.startsWith("commands/pentest-") || output.source.startsWith("skills/pentest-")),
    false,
    `${target}: publishable catalog excludes private pentest overlays`,
  );
  if (hasLocalOpsServerSkill || hasLocalPentestVulnCtfSkill || hasLocalPentestInitCommand || hasLocalPentestReportCommand) {
    const localOutputs = await targetOutputs(adapter, localCatalog, {
      target,
      scope: "user",
      mode: "build",
      agentName: "agent",
      categoryFilter: null,
      optionalServices: null,
    });
    if (hasLocalOpsServerSkill) {
      assert.equal(
        localOutputs.some((output) => output.source === "skills/ops-server/SKILL.md"),
        true,
        `${target}: private local ops-server skill distributes to every skill target`,
      );
    }
    if (hasLocalPentestVulnCtfSkill) {
      assert.equal(
        localOutputs.some((output) => output.source === "skills/pentest-vuln-ctf/SKILL.md"),
        true,
        `${target}: private local pentest-vuln-ctf skill distributes to every skill target`,
      );
    }
    if (hasLocalPentestInitCommand) {
      assert.equal(
        localOutputs.some((output) => output.source === "commands/pentest-init/SKILL.md"),
        target !== "dsh",
        `${target}: private local pentest-init command matches command surface`,
      );
    }
    if (hasLocalPentestReportCommand) {
      assert.equal(
        localOutputs.some((output) => output.source === "commands/pentest-report/SKILL.md"),
        target !== "dsh",
        `${target}: private local pentest-report command matches command surface`,
      );
    }
  }
  for (const optionalPack of ["external/archify/"]) {
    assert.equal(
      outputs.some((output) => output.source.startsWith(optionalPack)),
      true,
      `${target}: optional pack ${optionalPack} is distributed`,
    );
  }
}

console.log("matrix: ok");
