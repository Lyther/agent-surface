#!/usr/bin/env node
// A skill is a directory, and its companion files are part of what gets installed. The half of that
// contract this suite covers is the destructive half: what happens when a companion disappears from
// the source. Proving it requires deleting a tracked file between two installs, so everything here
// runs against a disposable copy of the checkout. Mutating the real one would be unsafe in a shared
// tree — a killed process skips any restore, and a concurrent edit would be clobbered by it.
//
// The installer, the registry, and the skill sources are the real ones; only their location differs.
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { chmodSync, cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, symlinkSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { root, withUmask } from "../lib/helpers.mjs";

// Copy the working tree's tracked sources (not HEAD — the point is to exercise the current code),
// minus the external submodules, which are large and read-only here and so are linked instead.
function disposableCheckout() {
  const checkout = mkdtempSync(path.join(os.tmpdir(), "as-skill-pkg-"));
  const files = new Set(
    execFileSync("git", ["ls-files", "--cached", "--others", "--exclude-standard", "-z"], {
      cwd: root,
      encoding: "utf8",
      maxBuffer: 64 * 1024 * 1024,
    })
      .split("\0")
      .filter((file) => file.length > 0 && !file.startsWith("external/")),
  );
  for (const file of files) {
    const source = path.join(root, file);
    if (!existsSync(source)) continue;
    const destination = path.join(checkout, file);
    mkdirSync(path.dirname(destination), { recursive: true });
    cpSync(source, destination);
  }
  for (const linked of ["node_modules", "external"]) {
    const source = path.join(root, linked);
    if (existsSync(source)) symlinkSync(source, path.join(checkout, linked));
  }
  return checkout;
}

const checkout = disposableCheckout();
const dest = path.join(checkout, "installed");
try {
  const cli = path.join(checkout, "src", "cli.mjs");
  assert.ok(existsSync(cli), "the disposable checkout carries the installer it will run");
  const sourceSkill = path.join(checkout, "commands", "ops-docs");
  const companion = path.join(sourceSkill, "references", "sop.md");
  assert.ok(existsSync(companion), "the pilot directory command companion exists in the disposable checkout");

  const install = (target) => {
    const result = spawnSync(process.execPath, [cli, "install", "--target", target, "--dest", dest, "--no-mcps"], { cwd: checkout, encoding: "utf8" });
    assert.equal(result.status, 0, `${target} install failed: ${result.stderr || result.stdout}`);
    return result.stdout;
  };
  const installedSkillDir = (target) => {
    const manifest = JSON.parse(readFileSync(path.join(dest, ".agent-surface", `${target}-manifest.json`), "utf8"));
    const entry = manifest.managed.find((item) => item.output.endsWith(path.join("ops-docs", "SKILL.md")));
    assert.ok(entry, `${target}: the pilot directory command was installed`);
    return path.join(dest, path.dirname(entry.output));
  };

  // Two adapters with different skill roots, so what this proves is the ownership layer's behavior
  // rather than one adapter's arrangement.
  for (const target of ["codex", "copilot"]) {
    install(target);
    const skillDir = installedSkillDir(target);
    assert.ok(existsSync(path.join(skillDir, "references", "sop.md")), `${target}: the companion installed`);
    assert.ok(existsSync(path.join(skillDir, "references", "tech-share.md")), `${target}: so did its siblings`);

    // A file the operator put inside the managed directory. It is not ours, so it must survive.
    const operatorFile = path.join(skillDir, "references", "operator-note.md");
    writeFileSync(operatorFile, "operator note\n");

    rmSync(companion);
    install(target);
    assert.ok(!existsSync(path.join(skillDir, "references", "sop.md")), `${target}: a companion deleted at the source is removed from the install`);
    assert.ok(existsSync(path.join(skillDir, "references", "tech-share.md")), `${target}: its siblings are untouched`);
    assert.ok(existsSync(operatorFile), `${target}: an unmanaged file in the same directory is preserved`);
    assert.ok(existsSync(path.join(skillDir, "SKILL.md")), `${target}: the command itself is untouched`);

    // Restoring it at the source brings it back: removal is reconciliation, not a one-way delete.
    writeFileSync(companion, readFileSync(path.join(root, "commands", "ops-docs", "references", "sop.md")));
    install(target);
    assert.ok(existsSync(path.join(skillDir, "references", "sop.md")), `${target}: restoring the source companion reinstalls it`);
    assert.equal(
      readFileSync(path.join(skillDir, "references", "sop.md"), "utf8"),
      readFileSync(companion, "utf8"),
      `${target}: and it arrives with its source contents`,
    );
  }

  // An executable companion keeps its execute bit through install, and mode changes reconcile.
  // Skipped on win32, which has no POSIX mode bits.
  if (process.platform !== "win32") {
    const script = path.join(sourceSkill, "references", "probe.sh");
    writeFileSync(script, "#!/bin/sh\necho companion-ran\n");
    chmodSync(script, 0o755);

    withUmask(0o022, () => install("codex"));
    const installed = path.join(installedSkillDir("codex"), "references", "probe.sh");
    assert.equal(spawnSync(installed, { encoding: "utf8" }).stdout.trim(), "companion-ran", "an executable companion runs from where install put it");

    // The mode is state to reconcile, not only to set: a source that loses its execute bit must stop
    // being executable in an existing install, as it is in a fresh one.
    chmodSync(script, 0o644);
    install("codex");
    assert.equal(statSync(installed).mode & 0o777, 0o644, "a companion that lost its execute bit loses it in an existing install");

    rmSync(script);
    install("codex");
    assert.ok(!existsSync(installed), "removing it at the source removes the installed copy too");
  }

  assert.equal(readFileSync(path.join(root, "commands", "ops-docs", "references", "sop.md"), "utf8").length > 0, true, "the real checkout was never the thing being mutated");
  assert.ok(!existsSync(path.join(root, "commands", "ops-docs", "references", "probe.sh")), "and the probe script never existed in it");
} finally {
  rmSync(checkout, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
}

console.log("skill-packages: ok");
