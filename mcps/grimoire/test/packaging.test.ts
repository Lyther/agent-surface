// Packaging + real-process runtime guards.
// Every package.json#bin target must exist after build, so install.mjs wrappers
// (derived from package.json#bin) can never point at a missing module.
// SUBSTITUTE_JUSTIFICATION
// - substitute: FIXTURE_PACK content indexed for the spawned-server protocol test
// - replaces: third-party pack content only; the built server, stdio transport, SQLite index, and tool calls are real
// - necessity: search -> get -> get(path) requires one stable record with a known supporting-file path
// - real-option: eval.test.ts indexes all checked-out served packs but cannot guarantee a permanent hit/file path
// - proof-limit: proves the packaged stdio entry and tool chain, not real-pack quality or user-profile installation
// - real-proof: npm run install:grimoire, then spawned stdio search/get against the resulting multi-pack index
// The actual grimoire-server binary must serve over a spawned stdio process, not
// only the in-process InMemoryTransport used by server.test.ts.
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import assert from "node:assert/strict";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { buildIndex } from "../src/indexer.js";
import { FIXTURE_PACK } from "./helpers.js";

const HERE = dirname(fileURLToPath(import.meta.url)); // dist-test/test
const BUILD_ROOT = join(HERE, ".."); // dist-test
const PKG_ROOT = join(BUILD_ROOT, ".."); // mcps/grimoire
const SERVER_JS = join(BUILD_ROOT, "src", "server.js"); // dist-test/src/server.js

test("tests compile into isolated dist-test (never overwriting live dist)", () => {
  assert.equal(basename(BUILD_ROOT), "dist-test");
});

test("every package.json#bin target exists after build (no installer wrapper drift)", () => {
  const bin = (JSON.parse(readFileSync(join(PKG_ROOT, "package.json"), "utf8")).bin ?? {}) as Record<string, string>;
  assert.ok(Object.keys(bin).length >= 2, "declares grimoire-server + grimoire-index");
  for (const [name, rel] of Object.entries(bin)) {
    assert.ok(rel.startsWith("dist/"), `bin ${name} must target dist/: ${rel}`);
    assert.ok(existsSync(join(BUILD_ROOT, rel.slice("dist/".length))), `bin ${name} -> ${rel} must exist in build output`);
  }
});

test("real stdio: the spawned grimoire-server serves search→get (skill & supporting file)", async () => {
  const dir = mkdtempSync(join(tmpdir(), "grimoire-stdio-"));
  buildIndex({ packs: [{ serviceId: "fixture", path: FIXTURE_PACK }], outDir: dir });
  const transport = new StdioClientTransport({
    command: process.execPath,
    args: [SERVER_JS],
    env: { ...process.env, GRIMOIRE_DIR: dir } as Record<string, string>,
  });
  const client = new Client({ name: "stdio-test", version: "0" });
  try {
    await client.connect(transport);
    const instructions = client.getInstructions() ?? "";
    assert.match(instructions, /fixture/, "initialize reflects the actual index");
    assert.match(instructions, /INDEX_STALE/);
    assert.match(instructions, /nextOffset/);
    const { tools } = await client.listTools();
    assert.equal(tools.length, 2, "2 tools over real stdio");
    assert.deepEqual(tools.map((t) => t.name).sort(), ["grimoire_get", "grimoire_search"]);
    const s = await client.callTool({ name: "grimoire_search", arguments: { query: "cobalt strike beacon" } });
    const sc = s.structuredContent as { status: string; hits: { id: string }[] };
    assert.equal(sc.status, "ok");
    assert.equal(sc.hits[0]!.id, "fixture:detecting-cobalt-strike-beacons");
    const g = await client.callTool({ name: "grimoire_get", arguments: { id: sc.hits[0]!.id } });
    const gc = g.structuredContent as { status: string; skill: { files: { path: string }[] } };
    assert.equal(gc.status, "ok");
    const f = await client.callTool({ name: "grimoire_get", arguments: { id: sc.hits[0]!.id, path: gc.skill.files[0]!.path } });
    assert.equal((f.structuredContent as { status: string }).status, "ok");
  } finally {
    await client.close();
    rmSync(dir, { recursive: true, force: true });
  }
});
