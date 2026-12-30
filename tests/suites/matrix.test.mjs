#!/usr/bin/env node
// Every skill and command on disk, private overlays included, reaches every target.
import assert from "node:assert/strict";
import path from "node:path";
import { readCommands, readSkills } from "../../src/compiler/procedures.mjs";
import { targetOutputs, targets } from "../../src/compiler/targets.mjs";

const catalog = { commands: await readCommands(), skills: await readSkills() };
for (const [target, adapter] of Object.entries(targets)) {
  const outputs = await targetOutputs(adapter, catalog, { target, scope: "user", mode: "build" });
  const skillFiles = new Map(outputs
    .filter((output) => path.basename(output.relativeOutput) === "SKILL.md")
    .map((output) => [output.source, output.content]));
  for (const skill of catalog.skills) {
    assert.equal(skillFiles.get(skill.relativePath), skill.text, `${target}: ${skill.relativePath} ships unchanged`);
  }
  // DSH has no surface for a skill that only runs when it is selected.
  for (const command of catalog.commands) {
    assert.equal(skillFiles.has(command.relativePath), target !== "dsh", `${target}: ${command.relativePath}`);
    if (target === "crush") {
      // Crush only adds user-invocable skills to its command palette.
      assert.match(skillFiles.get(command.relativePath), /^user-invocable: true$/m);
    }
    if (target === "opencode") {
      // V1 registers slash commands, while V2 completes skills as @mentions.
      const skill = skillFiles.get(command.relativePath);
      assert.match(skill, /^disable-model-invocation: true$/m);
      assert.doesNotMatch(skill, /^Use explicit invocation: `\//m);
    }
  }
}

console.log("matrix: ok");
