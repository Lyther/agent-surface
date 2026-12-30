#!/usr/bin/env node
// Per-OS install routes, planned through the real CLI on the OS that runs the suite. On macOS and Linux
// (`npm test`) it confirms the unchanged ~/.config routes and the per-editor routes; the Windows CI job
// runs it natively, where it covers the AppData routes and the per-editor routes under %APPDATA%.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";

import { clineCursorExtensionMcpPath, clineDevinExtensionMcpPath, clineVsCodeExtensionMcpPath, gooseMcpPath, traeMcpPath, zedInstructionPath, zedMcpPath } from "../../src/compiler/roots.mjs";
import { status } from "../lib/helpers.mjs";

const scratch = mkdtempSync(path.join(os.tmpdir(), "agent-surface-os-routes-"));
const home = path.join(scratch, "home");
mkdirSync(home);
const env = { ...process.env, HOME: home, USERPROFILE: home };
delete env.GRIMOIRE_DIR;
const windows = process.platform === "win32";

function escapeRegExp(text) {
  return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function plan(target, dest) {
  const result = status(["install", "--target", target, "--scope", "user", "--dest", dest, "--dry-run"], { env });
  return { code: result.status, out: `${result.stdout}${result.stderr}` };
}

try {
  const zedInstructions = zedInstructionPath({ scope: "user" });
  const zedSettings = zedMcpPath({ scope: "user" });
  const gooseConfig = gooseMcpPath({ scope: "user" });
  assert.equal(zedInstructions, windows ? path.join("AppData", "Roaming", "Zed", "AGENTS.md") : path.join(".config", "zed", "AGENTS.md"));
  assert.equal(gooseConfig, windows ? path.join("AppData", "Roaming", "Block", "goose", "config", "config.yaml") : path.join(".config", "goose", "config.yaml"));
  {
    const zed = plan("zed", path.join(scratch, "zed-fresh"));
    assert.equal(zed.code, 0, zed.out);
    assert.match(zed.out, new RegExp(`^ {2}${escapeRegExp(zedInstructions)} <- `, "m"));
    assert.match(zed.out, new RegExp(`^ {2}${escapeRegExp(zedSettings)} MCP \\+= `, "m"));
    const goose = plan("goose", path.join(scratch, "goose-fresh"));
    assert.equal(goose.code, 0, goose.out);
    assert.match(goose.out, new RegExp(`^ {2}${escapeRegExp(gooseConfig)} MCP \\+= `, "m"));
  }

  // Cline's per-editor MCP route on a scope-derived install: the editor's extensions directory is under
  // the profile home and Cline's storage under the editor's user data (%APPDATA% on Windows), so only
  // the editor that has Cline gets a route.
  // SUBSTITUTE_JUSTIFICATION
  // - substitute: an empty Cline extension folder under a scratch profile's .vscode and .devin
  // - replaces: Cline installed in VS Code and in Devin Desktop
  // - necessity: installing editors and Cline on a CI runner would launch editors and download it
  // - real-option: the real CLI plans against a real scratch profile with its own APPDATA
  // - proof-limit: proves which per-editor route is planned on this OS, not that either editor loads it
  // - real-proof: none yet on Windows
  {
    const clineHome = path.join(scratch, "cline-home");
    const appData = path.join(scratch, "cline-appdata");
    mkdirSync(path.join(clineHome, ".vscode", "extensions", "saoudrizwan.claude-dev-3.86.2"), { recursive: true });
    mkdirSync(path.join(clineHome, ".devin", "extensions", "saoudrizwan.claude-dev-3.86.2"), { recursive: true });
    const result = status(["install", "--target", "cline", "--scope", "user", "--category", "mcps", "--dry-run"], {
      env: { ...env, HOME: clineHome, USERPROFILE: clineHome, APPDATA: appData },
    });
    const out = `${result.stdout}${result.stderr}`;
    assert.equal(result.status, 0, out);
    assert.match(out, new RegExp(`^ {2}${escapeRegExp(clineVsCodeExtensionMcpPath({ scope: "user", appData }))} MCP \\+= `, "m"));
    assert.match(out, new RegExp(`^ {2}${escapeRegExp(clineCursorExtensionMcpPath({ scope: "user", appData }))}: no saoudrizwan\\.claude-dev extension folder under `, "m"));
    assert.match(out, new RegExp(`^ {2}${escapeRegExp(clineDevinExtensionMcpPath({ scope: "user", appData }))} MCP \\+= `, "m"));
  }

  // Trae's IDE editions: the user MCP route sits beside each edition's per-OS User settings (under
  // %APPDATA% on Windows) and is written only once that IDE has created its User directory.
  // SUBSTITUTE_JUSTIFICATION
  // - substitute: an empty Trae/User directory in a scratch profile; Trae CN's is left absent
  // - replaces: the international IDE installed and started once
  // - necessity: installing and launching the IDE on a CI runner is out of scope for a planning check
  // - real-option: the real CLI plans against a real scratch profile with its own APPDATA
  // - proof-limit: proves which user MCP route is planned or skipped on this OS, not that Trae loads it
  // - real-proof: the operator's macOS profile (Trae 3.5.25) plans the international route
  {
    const traeHome = path.join(scratch, "trae-home");
    mkdirSync(traeHome);
    const appData = path.join(scratch, "trae-appdata");
    const route = (product) => traeMcpPath(product)({ scope: "user", appData });
    const userDirectory = (product) => (path.isAbsolute(route(product)) ? path.dirname(route(product)) : path.join(traeHome, path.dirname(route(product))));
    mkdirSync(userDirectory("Trae"), { recursive: true });
    const result = status(["install", "--target", "trae,trae-cn", "--scope", "user", "--category", "mcps", "--dry-run"], {
      env: { ...env, HOME: traeHome, USERPROFILE: traeHome, APPDATA: appData },
    });
    const out = `${result.stdout}${result.stderr}`;
    assert.equal(result.status, 0, out);
    assert.match(out, new RegExp(`^ {2}${escapeRegExp(route("Trae"))} MCP \\+= `, "m"));
    assert.match(out, new RegExp(`^ {2}${escapeRegExp(route("Trae CN"))}: .* does not exist yet; start the IDE once, then rerun$`, "m"));
  }

  // Cline's pre-SDK extension reads user rules under the OS Documents folder, and the
  // CLI and SDK bundle under ~/Documents/Cline. With the OS folder elsewhere in the home, a user
  // install writes rules there too, and rules go only to a folder the SDK also scans; skills
  // (including explicit-only manual commands) stay under ~/.cline/skills. Linux asks the real
  // xdg-user-dir, which reads the scratch profile's user-dirs.dirs; Windows CI points the runner's
  // real per-user Documents shell folder into the scratch profile and restores it afterwards.
  {
    const manualSkill = path.join(".cline", "skills", "ops-nuke", "SKILL.md");
    const rule = (root) => path.join(root, "Cline", "Rules", "agent-surface.md");
    const clinePlan = (clineHome, extraEnv = {}) => {
      const clineEnv = { ...env, HOME: clineHome, USERPROFILE: clineHome, XDG_CONFIG_HOME: path.join(clineHome, ".config"), ...extraEnv };
      for (const name of ["OneDrive", "OneDriveConsumer", "OneDriveCommercial"]) if (!(name in extraEnv)) delete clineEnv[name];
      const result = status(["install", "--target", "cline", "--scope", "user", "--category", "development", "--no-mcps", "--dry-run"], { env: clineEnv });
      const out = `${result.stdout}${result.stderr}`;
      assert.equal(result.status, 0, out);
      return (relativeOutput) => new RegExp(`^ {2}${escapeRegExp(relativeOutput)} <- `, "m").test(out);
    };
    if (process.platform === "linux" && spawnSync("xdg-user-dir", ["DOCUMENTS"]).status === 0) {
      const xdgHome = path.join(scratch, "cline-xdg");
      mkdirSync(path.join(xdgHome, ".config"), { recursive: true });
      writeFileSync(path.join(xdgHome, ".config", "user-dirs.dirs"), "XDG_DOCUMENTS_DIR=\"$HOME/Dokumente\"\n");
      const planned = clinePlan(xdgHome);
      for (const output of [manualSkill, rule("Documents"), rule("Dokumente")]) assert.ok(planned(output), `${output} is planned`);
      // With no DOCUMENTS entry xdg-user-dir names the home itself, so the extension reads ~/Cline,
      // whose Rules folder the SDK also scans.
      const bareHome = path.join(scratch, "cline-xdg-bare");
      mkdirSync(path.join(bareHome, ".config"), { recursive: true });
      const bare = clinePlan(bareHome);
      for (const output of [manualSkill, rule("")]) assert.ok(bare(output), `${output} is planned`);
      assert.ok(!bare(rule("Documents")), "rules the SDK reads from ~/Cline/Rules are not written twice");
    } else if (process.platform === "linux") {
      console.log("os-routes: xdg-user-dir is not installed — skipping the Cline Documents redirect case");
    }
    if (windows && process.env.GITHUB_ACTIONS === "true") {
      const key = "HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Explorer\\User Shell Folders";
      const original = /^\s*Personal\s+(REG_\w+)\s+(.+?)\s*$/m.exec(spawnSync("reg", ["query", key, "/v", "Personal"], { encoding: "utf8" }).stdout ?? "");
      const pointDocumentsAt = (dir) => {
        mkdirSync(dir, { recursive: true });
        assert.equal(spawnSync("reg", ["add", key, "/v", "Personal", "/t", "REG_EXPAND_SZ", "/d", dir, "/f"]).status, 0, "the Documents shell folder is redirected");
      };
      try {
        const oneDriveHome = path.join(scratch, "cline-onedrive");
        const oneDriveDocuments = path.join("OneDrive", "Documents");
        pointDocumentsAt(path.join(oneDriveHome, oneDriveDocuments));
        const synced = clinePlan(oneDriveHome, { OneDrive: path.join(oneDriveHome, "OneDrive") });
        for (const output of [manualSkill, rule(oneDriveDocuments)]) assert.ok(synced(output), `${output} is planned`);
        assert.ok(!synced(rule("Documents")), "rules the SDK reads from OneDrive's Documents are not written twice");
        const movedHome = path.join(scratch, "cline-moved-documents");
        // A non-ASCII folder name proves the path survives the PowerShell query's output encoding.
        const movedName = "Docs-文档-Ä";
        pointDocumentsAt(path.join(movedHome, movedName));
        const moved = clinePlan(movedHome);
        for (const output of [manualSkill, rule("Documents"), rule(movedName)]) assert.ok(moved(output), `${output} is planned`);
      } finally {
        const restore = original
          ? ["add", key, "/v", "Personal", "/t", original[1], "/d", original[2], "/f"]
          : ["delete", key, "/v", "Personal", "/f"];
        spawnSync("reg", restore);
      }
    } else if (windows) {
      console.log("os-routes: outside CI — skipping the Cline Documents redirect case, which edits the user's Documents shell folder");
    }
  }
} finally {
  rmSync(scratch, { recursive: true, force: true });
}

console.log(`os-routes: ok (${process.platform})`);
