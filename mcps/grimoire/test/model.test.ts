import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { test } from "node:test";
import { SCHEMA_SQL, deriveCategory, rowToFull, rowToHit, segmentCjkForFts, type SkillRow } from "../src/model.js";

test("SCHEMA_SQL loads and the contentless FTS tables pass integrity-check", () => {
  const db = new DatabaseSync(":memory:");
  db.exec(SCHEMA_SQL);
  const res = db.prepare(
    "INSERT INTO skills(id,pack,name,description,body,files_index,category) VALUES(?,?,?,?,?,?,?)",
  ).run("p:detecting-x", "p", "detecting-x", "find beacons", "body about cobalt strike", "references/iocs.md", "detecting");
  const rowid = Number(res.lastInsertRowid);
  db.prepare("INSERT INTO skills_fts(rowid,name,description,tags,body) VALUES(?,?,?,?,?)").run(rowid, "detecting-x", "find beacons", "c2, beacon", "body about cobalt strike");
  db.prepare("INSERT INTO skills_files_fts(rowid,files_index) VALUES(?,?)").run(rowid, "references/iocs.md");
  const hit = db.prepare(
    "SELECT s.id, -bm25(skills_fts,20.0,8.0,3.0,0.25) AS score FROM skills_fts JOIN skills s ON s.rowid=skills_fts.rowid WHERE skills_fts MATCH ?",
  ).get('"cobalt"') as { id: string; score: number } | undefined;
  const fileHit = db.prepare(
    "SELECT s.id, -bm25(skills_files_fts) AS score FROM skills_files_fts JOIN skills s ON s.rowid=skills_files_fts.rowid WHERE skills_files_fts MATCH ?",
  ).get('"iocs"') as { id: string; score: number } | undefined;
  db.exec("INSERT INTO skills_fts(skills_fts) VALUES('integrity-check')");
  db.exec("INSERT INTO skills_files_fts(skills_files_fts) VALUES('integrity-check')");
  db.close();
  assert.ok(hit, "skills_fts should match");
  assert.equal(hit!.id, "p:detecting-x");
  assert.equal(typeof hit!.score, "number");
  assert.ok(fileHit, "skills_files_fts should match");
  assert.equal(fileHit!.id, "p:detecting-x");
  assert.equal(typeof fileHit!.score, "number");
});

test("deriveCategory maps the leading token; unknown -> other; always derived", () => {
  assert.deepEqual(deriveCategory("detecting-cobalt-strike-beacons"), { category: "detecting", categorySource: "derived" });
  assert.deepEqual(deriveCategory("reverse-engineering-malware"), { category: "reverse", categorySource: "derived" });
  assert.deepEqual(deriveCategory("re-ghidra"), { category: "reverse", categorySource: "derived" });
  assert.deepEqual(deriveCategory("workflow-boss"), { category: "workflow", categorySource: "derived" });
  assert.deepEqual(deriveCategory("solve-challenge"), { category: "ctf", categorySource: "derived" });
  assert.deepEqual(deriveCategory("zzz-unmapped-thing"), { category: "other", categorySource: "derived" });
});

test("rowToHit keeps full untruncated description; rowToFull carries bodyBytes and file manifest", () => {
  const long = "x".repeat(320);
  const body = "Body with UTF-8: 中文🚀";
  const row: SkillRow = {
    id: "p:n", pack: "p", name: "n", description: long, body, type: "tool",
    category: "other", category_source: "derived",
  };
  const hit = rowToHit(row);
  assert.deepEqual(hit, { id: "p:n", description: long, type: "tool" });
  const full = rowToFull(row, [{ path: "references/a.md", size: 3 }]);
  assert.equal(full.body, body);
  assert.equal(full.bodyBytes, Buffer.byteLength(body, "utf8"));
  assert.equal(full.categorySource, "derived");
  assert.equal(full.type, "tool");
  assert.equal(full.files[0]!.path, "references/a.md");
});

test("segmentCjkForFts leaves pure ASCII untouched and spaces Han runs cleanly", () => {
  assert.equal(segmentCjkForFts("detect cobalt strike beacon"), "detect cobalt strike beacon");
  assert.equal(segmentCjkForFts("通过Ghidra反编译").replace(/\s+/g, " ").trim(), "通 过 Ghidra 反 编 译");
});
