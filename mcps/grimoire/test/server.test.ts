import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { SEARCH_GET_HINT } from "../src/contract.js";
import { buildIndex } from "../src/indexer.js";
import { createServer } from "../src/server.js";
import { Store } from "../src/store.js";
import { setupIndex } from "./helpers.js";

const COBALT = "fixture:detecting-cobalt-strike-beacons";

async function connect(dir?: string): Promise<{ client: Client; cleanup: () => Promise<void> }> {
  let store: Store;
  let cleanStore: () => void;
  if (dir) {
    store = new Store({ dir });
    cleanStore = () => { store.close(); };
  } else {
    ({ store, cleanup: cleanStore } = setupIndex());
  }
  const server = createServer(store);
  const [clientT, serverT] = InMemoryTransport.createLinkedPair();
  await server.connect(serverT);
  const client = new Client({ name: "test", version: "0.0.0" });
  await client.connect(clientT);
  return {
    client,
    cleanup: async () => { await client.close(); await server.close(); cleanStore(); },
  };
}

test("tools/list exposes the 2 read-only tools", async () => {
  const { client, cleanup } = await connect();
  try {
    const { tools } = await client.listTools();
    const names = tools.map((t) => t.name).sort();
    assert.deepEqual(names, ["grimoire_get", "grimoire_search"]);
    for (const t of tools) {
      assert.equal(t.annotations?.readOnlyHint, true, `${t.name} is read-only`);
      assert.equal(t.inputSchema.additionalProperties, false, `${t.name} advertises strict additionalProperties: false`);
    }
  } finally { await cleanup(); }
});

test("search/browse → get (canonical, bare name, single/batch path, offset) return pure JSON content[0] + separate hint block", async () => {
  const { client, cleanup } = await connect();
  try {
    const s = await client.callTool({ name: "grimoire_search", arguments: { query: "cobalt strike beacon pcap" } });
    const sc = s.structuredContent as { status: string; hits: { id: string; description: string }[] };
    assert.equal(sc.status, "ok");
    assert.equal(sc.hits[0]!.id, COBALT);
    const blocks = s.content as { type: string; text: string }[];
    assert.deepEqual(JSON.parse(blocks[0]!.text), sc, "content[0].text is pure parseable JSON matching structuredContent");
    assert.equal(blocks[1]?.text, SEARCH_GET_HINT, "non-empty search puts SEARCH_GET_HINT in second content block");

    const browsed = await client.callTool({ name: "grimoire_search", arguments: {} });
    const bsc = browsed.structuredContent as { status: string; hits: { id: string }[] };
    assert.equal(bsc.status, "ok");
    assert.equal(bsc.hits.length, 3);
    assert.equal((browsed.content as { text: string }[])[1]?.text, SEARCH_GET_HINT);

    const empty = await client.callTool({ name: "grimoire_search", arguments: { query: "sourdough marzipan" } });
    const emptyBlocks = empty.content as { type: string; text: string }[];
    assert.equal(emptyBlocks.length, 1);
    assert.deepEqual(JSON.parse(emptyBlocks[0]!.text), empty.structuredContent);
    assert.equal(emptyBlocks.some((b) => b.text.includes(SEARCH_GET_HINT)), false, "zero-hit search omits follow-up hint");

    const g = await client.callTool({ name: "grimoire_get", arguments: { id: COBALT } });
    const gc = g.structuredContent as { status: string; skill: { id: string; body: string; bodyBytes: number; files: { path: string }[] } };
    assert.equal(gc.status, "ok");
    assert.match(gc.skill.body, /Cobalt Strike/);
    assert.equal(gc.skill.bodyBytes, Buffer.byteLength(gc.skill.body, "utf8"));
    assert.deepEqual(JSON.parse((g.content as { text: string }[])[0]!.text), gc);

    const bare = await client.callTool({ name: "grimoire_get", arguments: { id: "detecting-cobalt-strike-beacons" } });
    const bareContent = bare.structuredContent as { status: string; skill: { id: string } };
    assert.equal(bareContent.status, "ok");
    assert.equal(bareContent.skill.id, COBALT);

    const f = await client.callTool({ name: "grimoire_get", arguments: { id: COBALT, path: gc.skill.files[0]!.path } });
    const fc = f.structuredContent as { status: string; file: { content: string } };
    assert.equal(fc.status, "ok");
    assert.match(fc.file.content, /<ioc type="ip">/);
    assert.deepEqual(JSON.parse((f.content as { text: string }[])[0]!.text), fc);

    const batch = await client.callTool({ name: "grimoire_get", arguments: { id: COBALT, paths: [gc.skill.files[0]!.path] } });
    const bc = batch.structuredContent as { status: string; files: { path: string; content: string; size: number }[] };
    assert.equal(bc.status, "ok");
    assert.equal(bc.files.length, 1);
    assert.match(bc.files[0]!.content, /<ioc type="ip">/);

    const slice = await client.callTool({ name: "grimoire_get", arguments: { id: COBALT, offset: 0 } });
    const sliceContent = slice.structuredContent as { status: string; id: string; offset: number; size: number; content: string };
    assert.equal(sliceContent.status, "ok");
    assert.equal(sliceContent.id, COBALT);
    assert.equal(sliceContent.offset, 0);
    assert.equal(sliceContent.content, gc.skill.body);

    const manifestPage = await client.callTool({ name: "grimoire_get", arguments: { id: COBALT, filesOffset: 0 } });
    const manifestContent = manifestPage.structuredContent as { status: string; id: string; totalFiles: number; filesOffset: number; files: { path: string }[] };
    assert.equal(manifestContent.status, "ok");
    assert.equal(manifestContent.totalFiles, 1);
    assert.equal(manifestContent.files[0]!.path, gc.skill.files[0]!.path);

    const both = await client.callTool({
      name: "grimoire_get",
      arguments: { id: COBALT, path: gc.skill.files[0]!.path, paths: [gc.skill.files[0]!.path] },
    });
    assert.equal((both.structuredContent as { status: string }).status, "INVALID_INPUT");
  } finally { await cleanup(); }
});

test("pack and category filters work on grimoire_search over MCP", async () => {
  const dir = mkdtempSync(join(tmpdir(), "grimoire-pack-filter-"));
  const p1 = join(dir, "p1");
  const p2 = join(dir, "p2");
  const out = join(dir, "idx");
  mkdirSync(join(p1, "skills", "dev-one"), { recursive: true });
  mkdirSync(join(p2, "skills", "dev-two"), { recursive: true });
  writeFileSync(join(p1, "skills", "dev-one", "SKILL.md"), "---\nname: dev-one\ndescription: Migration token handler.\n---\nToken alpha.\n");
  writeFileSync(join(p2, "skills", "dev-two", "SKILL.md"), "---\nname: dev-two\ndescription: Migration token reviewer.\n---\nToken beta.\n");
  buildIndex({
    packs: [
      { serviceId: "alpha-pack", path: p1 },
      { serviceId: "beta-pack", path: p2 },
    ],
    outDir: out,
  });
  const { client, cleanup } = await connect(out);
  try {
    const s = await client.callTool({ name: "grimoire_search", arguments: { query: "migration token", pack: "beta-pack" } });
    const sc = s.structuredContent as { status: string; hits: { id: string }[] };
    assert.deepEqual(sc.hits.map((h) => h.id), ["beta-pack:dev-two"]);

    const l = await client.callTool({ name: "grimoire_search", arguments: { pack: "alpha-pack", category: "dev" } });
    const lc = l.structuredContent as { status: string; hits: { id: string }[] };
    assert.deepEqual(lc.hits.map((i) => i.id), ["alpha-pack:dev-one"]);
  } finally {
    await cleanup();
    rmSync(dir, { recursive: true, force: true });
  }
});

test("catalog type filters browse, search, exact names and companion hits independently of category", async () => {
  const dir = mkdtempSync(join(tmpdir(), "grimoire-types-"));
  const out = join(dir, "idx");
  try {
    for (const [name, type] of [
      ["dev-guide", undefined], ["dev-editors", "tool"], ["dev-design", "tool"], ["dev-docs", "mcp"],
    ] as const) {
      const location = join(dir, "skills", name);
      mkdirSync(location, { recursive: true });
      const meta = type ? `metadata:\n  grimoire-type: ${type}\n` : "";
      writeFileSync(join(location, "SKILL.md"), `---\nname: ${name}\ndescription: Shared\n${meta}---\nBody\n`);
      writeFileSync(join(location, "list.md"), "# Typesetting\n");
    }
    const built = buildIndex({ packs: [{ serviceId: "alpha", path: dir }], outDir: out });
    assert.deepEqual(built.typeCounts, { skill: 1, mcp: 1, tool: 2 });
    const { client, cleanup } = await connect(out);
    try {
      const search = async (args: Record<string, unknown>) => {
        const reply = await client.callTool({ name: "grimoire_search", arguments: args });
        assert.equal(reply.isError, undefined);
        return reply.structuredContent;
      };
      const hit = (name: string, type: string) => ({ id: `alpha:${name}`, description: "Shared", type });
      const skill = hit("dev-guide", "skill");
      const mcp = hit("dev-docs", "mcp");
      const design = hit("dev-design", "tool");
      const editors = hit("dev-editors", "tool");
      assert.deepEqual(await search({}), { status: "ok", hits: [design, mcp, editors, skill] });
      assert.deepEqual(await search({ type: "skill" }), { status: "ok", hits: [skill] });
      assert.deepEqual(await search({ query: "shared", type: "mcp", k: 1 }), { status: "ok", hits: [mcp] });
      assert.deepEqual(await search({ query: "typesetting", pack: "alpha", type: "tool" }),
        { status: "ok", hits: [design, editors] });
      assert.deepEqual(await search({ query: "dev-guide", type: "tool" }), { status: "ok", hits: [] });
      assert.deepEqual(await search({ query: "dev-docs", type: "mcp", pack: "absent" }), { status: "ok", hits: [] });
      const filters = { category: "dev", type: "tool", pack: "alpha", k: 1 };
      const first = await search(filters);
      assert.ok(first && typeof first === "object" && "hits" in first && "nextCursor" in first);
      assert.deepEqual(first.hits, [design]);
      assert.equal(typeof first.nextCursor, "string");
      assert.deepEqual(await search({ ...filters, cursor: first.nextCursor }), { status: "ok", hits: [editors] });
      const full = await client.callTool({ name: "grimoire_get", arguments: { id: mcp.id } });
      const data = full.structuredContent;
      assert.ok(data && typeof data === "object" && "skill" in data);
      const entry = data.skill;
      assert.ok(entry && typeof entry === "object" && "type" in entry && "category" in entry);
      assert.equal(entry.type, "mcp");
      assert.equal(entry.category, "dev");
    } finally { await cleanup(); }
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test("schema-invalid args fail with an isError validation result before the handler runs", async () => {
  const { client, cleanup } = await connect();
  try {
    const emptyQuery = await client.callTool({ name: "grimoire_search", arguments: { query: "" } });
    assert.equal(emptyQuery.isError, true, "empty query string → isError");
    assert.match((emptyQuery.content as { text: string }[])[0]!.text, /-32602|[Vv]alidation/);
    const badK = await client.callTool({ name: "grimoire_search", arguments: { k: 99 } });
    assert.equal(badK.isError, true, "k above K_MAX → isError");
    const bad = await client.callTool({ name: "grimoire_get", arguments: { id: "Bad:Id" } });
    assert.equal(bad.isError, true, "id grammar enforced by schema → isError");

    // Strict schemas reject unknown/misspelled fields through the registered MCP server.
    for (const [name, args] of [
      ["grimoire_search", { q: "cobalt" }],
      ["grimoire_search", { type: "unknown" }],
      ["grimoire_get", { id: COBALT, offSet: 0 }],
      ["grimoire_get", { id: COBALT, fileOffset: 0 }],
      ["grimoire_get", { id: COBALT, pack: "none" }],
    ] as const) {
      const rejected = await client.callTool({ name, arguments: { ...args } });
      assert.equal(rejected.isError, true, `${name}(${JSON.stringify(args)}) must fail strict validation`);
    }

    // Malformed cursors return INVALID_INPUT instead of silent empty ok.
    for (const cursor of ["invalid-cursor", "not-a-cursor"]) {
      const badCur = await client.callTool({ name: "grimoire_search", arguments: { cursor } });
      assert.equal(badCur.isError, undefined);
      assert.equal((badCur.structuredContent as { status: string }).status, "INVALID_INPUT", `cursor ${cursor}`);
    }
  } finally { await cleanup(); }
});

test("server-generated continuation cursors > 256 chars round-trip cleanly through MCP", async () => {
  const dir = mkdtempSync(join(tmpdir(), "grimoire-f012-cursor-"));
  const packDir = join(dir, "pack");
  const out = join(dir, "idx");
  const longPack = "p".repeat(128);
  const nameA = `${"a".repeat(60)}-s01`;
  const nameB = `${"a".repeat(60)}-s02`;
  for (const name of [nameA, nameB]) {
    mkdirSync(join(packDir, "skills", name), { recursive: true });
    writeFileSync(join(packDir, "skills", name, "SKILL.md"), `---\nname: ${name}\ndescription: Long id cursor round-trip.\n---\nBody ${name}.\n`);
  }
  buildIndex({ packs: [{ serviceId: longPack, path: packDir }], outDir: out });
  const { client, cleanup } = await connect(out);
  try {
    const p1 = await client.callTool({ name: "grimoire_search", arguments: { k: 1 } });
    assert.equal(p1.isError, undefined);
    const sc1 = p1.structuredContent as { status: string; hits: { id: string }[]; nextCursor?: string };
    assert.equal(sc1.status, "ok");
    assert.deepEqual(sc1.hits.map((h) => h.id), [`${longPack}:${nameA}`]);
    assert.ok(sc1.nextCursor && sc1.nextCursor.length > 256, `expected >256-char cursor, got ${sc1.nextCursor?.length}`);

    const p2 = await client.callTool({ name: "grimoire_search", arguments: { k: 1, cursor: sc1.nextCursor } });
    assert.equal(p2.isError, undefined);
    const sc2 = p2.structuredContent as { status: string; hits: { id: string }[]; nextCursor?: string };
    assert.equal(sc2.status, "ok");
    assert.deepEqual(sc2.hits.map((h) => h.id), [`${longPack}:${nameB}`]);
    assert.equal(sc2.nextCursor, undefined);
  } finally {
    await cleanup();
    rmSync(dir, { recursive: true, force: true });
  }
});
