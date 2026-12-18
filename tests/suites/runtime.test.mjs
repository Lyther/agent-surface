#!/usr/bin/env node
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { detectPrerequisite } from "../../src/compiler/provision.mjs";
import { root, writeFirstPartyLaunchers } from "../lib/helpers.mjs";

// The route fixtures' launchers must satisfy the production detector under each platform's naming
// rule: Windows rejects an extensionless file, so a fixture written for it needs the .cmd names.
{
  const services = JSON.parse(readFileSync(path.join(root, "src", "registry", "optional-services.json"), "utf8")).services;
  const launcherIds = ["synapse-bridge", "synapse-hook", "grimoire-server", "grimoire-index"];
  const prerequisites = Object.values(services).flatMap((service) => service.provisioning?.prerequisites ?? [])
    .filter((prereq) => launcherIds.includes(prereq.id));
  assert.equal(prerequisites.length, launcherIds.length);
  for (const platform of ["win32", process.platform]) {
    const home = mkdtempSync(path.join(tmpdir(), "agent-surface-launcher-fixture-"));
    try {
      writeFirstPartyLaunchers(home, platform);
      for (const prereq of prerequisites) {
        const detected = detectPrerequisite(prereq, { platform, homedir: home, env: { PATHEXT: ".COM;.EXE;.BAT;.CMD" } });
        assert.equal(detected.satisfied, true, `${prereq.id} is detected on ${platform}`);
      }
    } finally {
      rmSync(home, { recursive: true, force: true });
    }
  }
}

console.log("runtime: ok");
