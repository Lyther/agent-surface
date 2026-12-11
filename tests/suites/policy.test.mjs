#!/usr/bin/env node
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { root } from "../lib/helpers.mjs";

const workflowRuntime = readFileSync(path.join(root, "packs", "agent-surface", "skills", "workflow-runtime", "SKILL.md"), "utf8");
const workflowRuntimeCliRecipes = readFileSync(
  path.join(root, "packs", "agent-surface", "skills", "workflow-runtime", "references", "cli-recipes.md"),
  "utf8",
);
const opsNukeCommand = readFileSync(path.join(root, "commands", "ops-nuke.md"), "utf8");

// ops-nuke: isolated orphan-worktree respawn with explicit user authorization and untouched rollback tree.
assert.match(opsNukeCommand, /isolated orphan worktree/i);
assert.match(opsNukeCommand, /original branch and worktree .* remain untouched/i);
assert.match(opsNukeCommand, /### 4\. Explicit User Authentication/);
assert.match(opsNukeCommand, /request the user's explicit approval/i);
assert.match(opsNukeCommand, /Leave the original worktree untouched \(never run `stash push`, `reset`, `clean`, or `checkout` on it\)/i);

assert.match(workflowRuntime, /^## PHASE GATE - EVALUATE FIRST$/m);
assert.match(workflowRuntime, /Do not call any tool, including shell, file-read, MCP, search, or `echo`/);
assert.match(workflowRuntime, /--phase inspect\|discovery\|materialization\|mcp\|full/);
assert.match(workflowRuntime, /BLOCKED: external_driver_required/);
assert.match(workflowRuntime, /\| Cline \| Agent Skill \| model `use_skill` action \|/);
assert.doesNotMatch(workflowRuntime, /\| Cline \| workflow Markdown \|/);
assert.match(workflowRuntime, /references\/cli-recipes\.md/);
assert.match(workflowRuntimeCliRecipes, /require `share` to be exactly `disabled`/);

console.log("policy: ok");
