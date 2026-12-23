// End-to-end acceptance: the real served packs, built with the real grimoire-index entry point and
// served by the real grimoire-server over stdio. Every process gets GRIMOIRE_DIR pointed at a
// temp directory, so ~/.grimoire is never read or written.
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { indexerArgv, servedPacksFromRegistry } from "../src/served-packs.js";

const HERE = dirname(fileURLToPath(import.meta.url)); // dist-test/test
const REPO_ROOT = join(HERE, "..", "..", "..", "..");
const INDEXER_JS = join(HERE, "..", "src", "indexer.js"); // dist-test/src/indexer.js
const SERVER_JS = join(HERE, "..", "src", "server.js"); // dist-test/src/server.js

const ADCS = "hack-skills:active-directory-certificate-services";
const allServed = servedPacksFromRegistry(REPO_ROOT);
// indexerArgv leaves out an optional pack that is not checked out; the query needs only the hack-skills pack.
const { args, missingRequired } = indexerArgv(allServed);
const hackSkills = allServed.find((p) => p.serviceId === "hack-skills");
const runnable = missingRequired.length === 0 && hackSkills !== undefined && existsSync(join(hackSkills.absPath, hackSkills.skillsRel));

test("acceptance: real packs built with grimoire-index serve search → get (body & supporting file) over stdio", { skip: runnable ? false : "a required pack submodule is not checked out" }, async () => {
  const dir = mkdtempSync(join(tmpdir(), "grimoire-acceptance-"));
  try {
    execFileSync(process.execPath, [INDEXER_JS, ...args, "--out", dir], { stdio: "pipe" });
    assert.ok(existsSync(join(dir, "index.sqlite")), "grimoire-index published index.sqlite");

    const transport = new StdioClientTransport({
      command: process.execPath,
      args: [SERVER_JS],
      env: { ...process.env, GRIMOIRE_DIR: dir } as Record<string, string>,
    });
    const client = new Client({ name: "acceptance", version: "0" });
    try {
      await client.connect(transport);
      const { tools } = await client.listTools();
      assert.deepEqual(tools.map((t) => t.name).sort(), ["grimoire_get", "grimoire_search"], "2 tools over real stdio");

      const s = await client.callTool({ name: "grimoire_search", arguments: { query: "active directory certificate services ESC13", k: 5 } });
      const sc = s.structuredContent as { status: string; hits: { id: string }[] };
      assert.equal(sc.status, "ok");
      assert.equal(sc.hits[0]!.id, ADCS, "the known query ranks its expected skill first");

      const g = await client.callTool({ name: "grimoire_get", arguments: { id: ADCS } });
      const gc = g.structuredContent as { status: string; skill: { body: string; bodyBytes: number; files: { path: string; size: number }[] } };
      assert.equal(gc.status, "ok");
      assert.match(gc.skill.body, /Active Directory Certificate Services|AD CS|ESC1/i, "get returns the skill's body");
      assert.equal(gc.skill.bodyBytes, Buffer.byteLength(gc.skill.body, "utf8"));
      assert.ok(gc.skill.files.length > 0, "the skill lists supporting files");

      const file = gc.skill.files[0]!;
      const f = await client.callTool({ name: "grimoire_get", arguments: { id: ADCS, path: file.path } });
      const fc = f.structuredContent as { status: string; file: { path: string; content: string; size: number } };
      assert.equal(fc.status, "ok");
      assert.equal(fc.file.path, file.path, "grimoire_get(path) returns one of the listed files");
      assert.ok(fc.file.content.length > 0);
      assert.equal(fc.file.size, Buffer.byteLength(fc.file.content, "utf8"));
    } finally {
      await client.close();
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
