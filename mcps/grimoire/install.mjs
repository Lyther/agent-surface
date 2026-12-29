#!/usr/bin/env node
// grimoire — build the server and the read-only index from the pinned skill pack(s), then link the
// bins into ~/.local/bin. Idempotent: re-running rebuilds the index (one temp file, published with one
// rename) and re-links. The index lives under ~/.grimoire.
// If a required pack is absent the install FAILS: an existing index and launcher stay as they are, and
// a clean machine gets neither.
//
// Runs under Node on every platform, which grimoire already requires, so this same script serves
// Windows rather than a translated shell script that would drift.
import { readFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { assertNodeFloor, binEntries, installAndBuild, run } from "../../src/compiler/mcp-build.mjs";
import { pinnedNodePath, writeShims } from "../../src/compiler/mcp-shims.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));
const repo = path.resolve(here, "..", "..");
const manifest = JSON.parse(readFileSync(path.join(here, "package.json"), "utf8"));

assertNodeFloor("grimoire");
installAndBuild(here);

// Build the index from the pinned packs (served_by grimoire in src/registry/optional-services.json).
// A required pack that is absent FAILS rather than silently succeeding without rebuilding. The
// indexer builds one temp file and publishes it with a rename; an interrupted build leaves the
// previous index in place.
run(process.execPath, [
  path.join(here, "dist", "src", "served-packs.js"),
  "--repo", repo,
  "--index",
  "--indexer", path.join(here, "dist", "src", "indexer.js"),
], { label: "grimoire index build" });

// Wrapper targets come from package.json#bin so a launcher path can never drift from the declared
// entry points (grimoire-index -> dist/src/indexer.js, not index.js). Linked last: `install` takes a
// launcher that exists as proof of a finished build, so a failed index build is retried next time.
const binDir = path.join(os.homedir(), ".local", "bin");
for (const written of writeShims({
  binDir,
  nodeBin: pinnedNodePath(), // this installer's Node (its opt link under Homebrew), not whatever PATH resolves later
  entries: binEntries(here, manifest),
  override: "GRIMOIRE_NODE",
})) console.log(`installed ${written}`);

const pathEntries = (process.env.PATH ?? "").split(path.delimiter);
const onPath = process.platform === "win32"
  ? pathEntries.some((entry) => entry.toLowerCase() === binDir.toLowerCase())
  : pathEntries.includes(binDir);
if (!onPath) console.log(`NOTE: add ${binDir} to your PATH`);

console.log("Point your MCP host at the stdio command: grimoire-server");
