#!/usr/bin/env node
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { root } from "../lib/helpers.mjs";

const opsNukeCommand = readFileSync(path.join(root, "commands", "ops-nuke.md"), "utf8");

// ops-nuke: isolated orphan-worktree respawn with explicit user authorization and untouched rollback tree.
assert.match(opsNukeCommand, /isolated orphan worktree/i);
assert.match(opsNukeCommand, /original branch and worktree .* remain untouched/i);
assert.match(opsNukeCommand, /### 4\. Explicit User Authentication/);
assert.match(opsNukeCommand, /request the user's explicit approval/i);
assert.match(opsNukeCommand, /Leave the original worktree untouched \(never run `stash push`, `reset`, `clean`, or `checkout` on it\)/i);

console.log("policy: ok");
