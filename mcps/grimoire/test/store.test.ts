import assert from "node:assert/strict";
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { test } from "node:test";
import { LIMITS } from "../src/contract.js";
import { buildIndex } from "../src/indexer.js";
import { SCHEMA_VERSION } from "../src/model.js";
import { Store, ftsQuery } from "../src/store.js";
import { FIXTURE_PACK, setupIndex } from "./helpers.js";

const COBALT = "fixture:detecting-cobalt-strike-beacons";

test("search ranks the relevant skill first, returns full description, and respects k", () => {
  const { store, cleanup } = setupIndex();
  try {
    const r = store.search({ query: "cobalt strike beacon pcap", k: 5 });
    assert.equal(r.status, "ok");
    if (r.status === "ok") {
      assert.ok(r.hits.length >= 1);
      assert.equal(r.hits[0]!.id, COBALT);
      assert.equal(typeof r.hits[0]!.description, "string");
      assert.ok(r.hits[0]!.description.length > 0);
      assert.equal("score" in r.hits[0]!, false);
    }
    const one = store.search({ query: "malware ghidra reverse", k: 1 });
    if (one.status === "ok") assert.ok(one.hits.length <= 1);
  } finally { cleanup(); }
});

test("search: a word no skill contains does not exclude the match", () => {
  const { store, cleanup } = setupIndex();
  try {
    const wordy = store.search({ query: "detect cobalt strike beacon in a kubernetes pcap from yesterday", k: 5 });
    assert.equal(wordy.status, "ok");
    if (wordy.status === "ok") assert.equal(wordy.hits[0]?.id, COBALT);

    const split = store.search({ query: "ghidra mfa", k: 5 });
    assert.equal(split.status, "ok");
    if (split.status !== "ok") return;
    assert.deepEqual(split.hits.map((h) => h.id).sort(), ["fixture:analyzing-malware-with-ghidra", "fixture:implementing-mfa-enforcement"]);

    const ranked = store.search({ query: "ghidra decompiled control flow", k: 5 });
    assert.equal(ranked.status, "ok");
    if (ranked.status !== "ok") return;
    assert.equal(ranked.hits[0]?.id, "fixture:analyzing-malware-with-ghidra");
  } finally { cleanup(); }
});

test("query terms: separators split alternatives, names survive the filler list", () => {
  assert.equal(ftsQuery("tls/ssl"), '"tls" OR "ssl"');
  assert.equal(ftsQuery("xss,csrf; ssrf|xxe"), '"xss" OR "csrf" OR "ssrf" OR "xxe"');
  assert.equal(ftsQuery("tls 1.3"), '"tls" OR "1.3"');
  assert.equal(ftsQuery("cve-2021-44228"), '"cve-2021-44228"');
  assert.equal(ftsQuery("CAN bus fuzzing"), '"CAN" OR "bus" OR "fuzzing"');
  assert.equal(ftsQuery("can bus fuzzing"), '"bus" OR "fuzzing"');
  assert.equal(ftsQuery("IT forensics"), '"IT" OR "forensics"');
  assert.equal(ftsQuery("I need ghidra"), '"ghidra"', "a single capital letter is still filler");
  assert.equal(ftsQuery("the and of"), '"the" OR "and" OR "of"');
  assert.equal(ftsQuery('beacon "pcap'), '"beacon" OR "pcap"');
  assert.equal(ftsQuery('"'), '""');
  assert.equal(ftsQuery("   "), '""');
});

test("search: a separator-joined pair finds each alternative", () => {
  const { store, cleanup } = setupIndex();
  try {
    const r = store.search({ query: "ghidra/mfa", k: 5 });
    assert.equal(r.status, "ok");
    if (r.status !== "ok") return;
    assert.deepEqual(r.hits.map((h) => h.id).sort(), ["fixture:analyzing-malware-with-ghidra", "fixture:implementing-mfa-enforcement"]);
  } finally { cleanup(); }
});

test("search: filler-only and operator-shaped queries stay safe", () => {
  const { store, cleanup } = setupIndex();
  try {
    const filler = store.search({ query: "the and of", k: 5 });
    assert.equal(filler.status, "ok");
    if (filler.status !== "ok") return;
    assert.ok(filler.hits.length > 0, "a filler-only query keeps its words rather than searching nothing");

    const absent = store.search({ query: "sourdough marzipan", k: 5 });
    assert.equal(absent.status, "ok");
    if (absent.status !== "ok") return;
    assert.equal(absent.hits.length, 0);

    for (const q of ["beacon OR NOT mfa", "pcap AND (ghidra", 'beacon "unterminated', "NEAR(beacon pcap)", "*", "^beacon", "-", "cobalt\u0000strike", "\u0000"]) {
      const r = store.search({ query: q, k: 5 });
      assert.equal(r.status, "ok", `"${q}" must not raise an FTS5 syntax error`);
    }

    const op = store.search({ query: "OR", k: 5 });
    assert.equal(op.status, "ok");

    const widest = Array.from({ length: 256 }, (_, i) => String.fromCharCode(97 + (i % 26))).join(" ").slice(0, LIMITS.QUERY_MAX);
    assert.equal(widest.length, 511);
    assert.equal(store.search({ query: widest, k: 5 }).status, "ok", "the widest query the input limit allows must parse");
  } finally { cleanup(); }
});

test("search browse mode: all / by derived category / unknown category / cursor paging / rejects query+browse args", () => {
  const { store, cleanup } = setupIndex();
  try {
    const all = store.search();
    assert.equal(all.status, "ok");
    if (all.status !== "ok") return;
    assert.equal(all.hits.length, 3);
    assert.equal(all.nextCursor, undefined, "3 skills < default k=8 → no cursor");

    const det = store.search({ category: "detecting" });
    if (det.status === "ok") { assert.equal(det.hits.length, 1); assert.equal(det.hits[0]!.id, COBALT); }
    const impl = store.search({ category: "implementing" });
    if (impl.status === "ok") assert.equal(impl.hits[0]!.id, "fixture:implementing-mfa-enforcement");
    const none = store.search({ category: "nonexistent" });
    if (none.status === "ok") assert.equal(none.hits.length, 0);
    for (const inherited of ["constructor", "toString", "__proto__"]) {
      assert.deepEqual(store.search({ category: inherited }), { status: "ok", hits: [] }, inherited);
    }

    const firstId = all.hits[0]!.id;
    const cursor = Buffer.from(firstId, "utf8").toString("base64url");
    const rest = store.search({ cursor });
    if (rest.status === "ok") {
      assert.equal(rest.hits.length, 2);
      assert.ok(!rest.hits.some((i) => i.id === firstId));
    }
    assert.equal(store.search({ cursor: "" }).status, "INVALID_INPUT", "empty cursor is invalid");
    assert.equal(store.search({ cursor: "invalid-cursor" }).status, "INVALID_INPUT", "non-id base64url cursor is invalid");
    assert.equal(store.search({ cursor: "not-a-cursor" }).status, "INVALID_INPUT", "malformed cursor is invalid");
    assert.equal(store.search({ cursor: Buffer.from("not-a-canonical-id", "utf8").toString("base64url") }).status, "INVALID_INPUT", "base64url of non-id is invalid");
    assert.equal(store.search({ cursor: `${cursor}=` }).status, "INVALID_INPUT", "non-canonical padded cursor is invalid");
    assert.equal(store.search({ query: "cobalt", cursor }).status, "INVALID_INPUT", "cursor disallowed with query");
    assert.equal(store.search({ query: "cobalt", category: "detecting" }).status, "INVALID_INPUT", "category disallowed with query");
  } finally { cleanup(); }
});

test("search browse mode enforces 8192-byte response budget and paginates losslessly even at k=50", () => {
  const dir = mkdtempSync(join(tmpdir(), "grimoire-browse-budget-"));
  const pack = join(dir, "pack");
  const out = join(dir, "out");
  const expectedIds: string[] = [];
  for (let i = 0; i < 36; i++) {
    const name = `skill-${String(i).padStart(2, "0")}`;
    const skillDir = join(pack, "skills", name);
    mkdirSync(skillDir, { recursive: true });
    const desc = `Detailed description for ${name} - ${"x".repeat(480)}`;
    writeFileSync(join(skillDir, "SKILL.md"), `---\nname: ${name}\ndescription: ${JSON.stringify(desc)}\n---\nBody ${name}.\n`);
    expectedIds.push(`bulk:${name}`);
  }
  buildIndex({ packs: [{ serviceId: "bulk", path: pack }], outDir: out });
  const store = new Store({ dir: out });
  try {
    for (const k of [8, 50]) {
      const seen: string[] = [];
      let cursor: string | undefined;
      let pages = 0;
      do {
        const res = store.search({ k, ...(cursor ? { cursor } : {}) });
        assert.equal(res.status, "ok");
        if (res.status !== "ok") break;
        const pageBytes = Buffer.byteLength(JSON.stringify(res), "utf8");
        assert.ok(pageBytes <= LIMITS.BROWSE_MAX_BYTES, `k=${k} page ${pages} is ${pageBytes} bytes (> ${LIMITS.BROWSE_MAX_BYTES})`);
        assert.ok(res.hits.length >= 1, "each page makes forward progress");
        for (const h of res.hits) seen.push(h.id);
        cursor = res.nextCursor;
        pages++;
        assert.ok(pages <= 50, "pagination terminates without loops");
      } while (cursor);
    assert.deepEqual(seen, expectedIds, `k=${k}: lossless deterministic pagination`);
      assert.ok(pages > 1, `k=${k}: 36 ~500-byte descriptions span multiple 8 KiB pages`);
    }
  } finally {
    store.close();
    rmSync(dir, { recursive: true, force: true });
  }
});

test("search browse mode computes exact cursor envelope so long valid ids never exceed 8192 bytes", () => {
  const dir = mkdtempSync(join(tmpdir(), "grimoire-f011-bounds-"));
  const pack = join(dir, "pack");
  const out = join(dir, "out");
  const expectedIds: string[] = [];
  for (let i = 0; i < 9; i++) {
    const name = `${"a".repeat(60)}-s${String(i).padStart(2, "0")}`;
    const skillDir = join(pack, "skills", name);
    mkdirSync(skillDir, { recursive: true });
    const desc = "d".repeat(891);
    writeFileSync(join(skillDir, "SKILL.md"), `---\nname: ${name}\ndescription: ${JSON.stringify(desc)}\n---\nBody ${i}.\n`);
    expectedIds.push(`agent-surface-specialists:${name}`);
  }
  buildIndex({ packs: [{ serviceId: "agent-surface-specialists", path: pack }], outDir: out });
  const store = new Store({ dir: out });
  try {
    const recovered: string[] = [];
    const pageSizes: number[] = [];
    let cursor: string | undefined;
    do {
      const res = store.search({ k: 8, ...(cursor ? { cursor } : {}) });
      assert.equal(res.status, "ok");
      if (res.status !== "ok") break;
      const bytes = Buffer.byteLength(JSON.stringify(res), "utf8");
      assert.ok(bytes <= LIMITS.BROWSE_MAX_BYTES, `page exceeded 8192 bytes: ${bytes}`);
      pageSizes.push(res.hits.length);
      for (const hit of res.hits) recovered.push(hit.id);
      cursor = res.nextCursor;
    } while (cursor);
    assert.deepEqual(recovered, expectedIds);
    assert.deepEqual(pageSizes, [7, 2]);
  } finally {
    store.close();
    rmSync(dir, { recursive: true, force: true });
  }
});

test("search boosts unique exact bare skill name to rank 1, and does not force-boost ambiguous bare names", () => {
  const dir = mkdtempSync(join(tmpdir(), "grimoire-exact-boost-"));
  const p1 = join(dir, "p1");
  const p2 = join(dir, "p2");
  const out = join(dir, "out");
  const mk = (packDir: string, name: string, desc: string, body: string): void => {
    const d = join(packDir, "skills", name);
    mkdirSync(d, { recursive: true });
    writeFileSync(join(d, "SKILL.md"), `---\nname: ${name}\ndescription: ${desc}\n---\n${body}\n`);
  };
  mk(p1, "unique-target", "Minimal.", "Brief instructions.");
  mk(p1, "noisy-clone", "unique target unique target unique target", "unique-target unique-target unique-target unique-target");
  mk(p1, "shared-name", "First copy.", "Shared alpha.");
  mk(p2, "shared-name", "Second copy.", "Shared beta.");
  buildIndex({
    packs: [
      { serviceId: "pack-a", path: p1 },
      { serviceId: "pack-b", path: p2 },
    ],
    outDir: out,
  });
  const store = new Store({ dir: out });
  try {
    const exact = store.search({ query: "unique-target", k: 5 });
    assert.equal(exact.status, "ok");
    if (exact.status === "ok") {
      assert.equal(exact.hits[0]?.id, "pack-a:unique-target");
    }
    const disambiguated = store.search({ query: "shared-name", pack: "pack-b", k: 5 });
    assert.equal(disambiguated.status, "ok");
    if (disambiguated.status === "ok") {
      assert.equal(disambiguated.hits[0]?.id, "pack-b:shared-name");
    }
    // Ambiguous bare name on grimoire_get returns INVALID_INPUT listing both canonical IDs.
    const ambig = store.get({ id: "shared-name" });
    assert.equal(ambig.status, "INVALID_INPUT");
    if (ambig.status === "INVALID_INPUT") {
      assert.match(ambig.hint, /pack-a:shared-name/);
      assert.match(ambig.hint, /pack-b:shared-name/);
    }
  } finally {
    store.close();
    rmSync(dir, { recursive: true, force: true });
  }
});

test("get resolves canonical and unique bare ids, returns bodyBytes + manifest, and handles invalid/unknown ids", () => {
  const { store, cleanup } = setupIndex();
  try {
    const g = store.get({ id: COBALT });
    assert.equal(g.status, "ok");
    if (g.status === "ok" && "skill" in g) {
      assert.match(g.skill.body, /Cobalt Strike/);
      assert.equal(g.skill.bodyBytes, Buffer.byteLength(g.skill.body, "utf8"));
      assert.deepEqual(g.skill.files.map((f) => f.path), ["references/iocs.md"]);
      assert.equal(g.skill.categorySource, "derived");
    }
    const bare = store.get({ id: "detecting-cobalt-strike-beacons" });
    assert.equal(bare.status, "ok");
    if (bare.status === "ok" && "skill" in bare) assert.equal(bare.skill.id, COBALT);

    assert.equal(store.get({ id: "fixture:does-not-exist" }).status, "NOT_FOUND");
    assert.equal(store.get({ id: "not-an-id" }).status, "NOT_FOUND");
    assert.equal(store.get({ id: "Bad:Id" }).status, "INVALID_INPUT");
    assert.equal(store.get({ id: "a:b:c" }).status, "INVALID_INPUT");
  } finally { cleanup(); }
});

test("get(path): raw content; a path not in the manifest returns NOT_FOUND", () => {
  const { store, cleanup } = setupIndex();
  try {
    const raw = store.get({ id: COBALT, path: "references/iocs.md" });
    assert.equal(raw.status, "ok");
    if (raw.status === "ok" && "file" in raw) assert.match(raw.file.content, /<ioc type="ip">/);
    assert.equal(store.get({ id: COBALT, path: "references/missing.md" }).status, "NOT_FOUND");
    assert.equal(store.get({ id: "fixture:does-not-exist", path: "references/iocs.md" }).status, "NOT_FOUND");
    assert.equal(store.get({ id: COBALT, path: "../x" }).status, "NOT_FOUND");
    assert.equal(store.get({ id: COBALT, path: "../../../etc/passwd" }).status, "NOT_FOUND");
    assert.equal(store.get({ id: COBALT, path: "/etc/passwd" }).status, "NOT_FOUND");
  } finally { cleanup(); }
});

test("get enforces unified 256 KiB inline cap on single path and batch paths, and slices UTF-8 safely via offset", () => {
  const dir = mkdtempSync(join(tmpdir(), "grimoire-window-"));
  const pack = join(dir, "pack");
  const out = join(dir, "out");
  const skillDir = join(pack, "skills", "big-skill");
  mkdirSync(join(skillDir, "references"), { recursive: true });
  // Craft multi-byte UTF-8 (3-byte CJK + 4-byte emoji) straddling 8192-byte boundaries.
  const bodyChunk = "abc中文🚀def\n";
  const largeBody = bodyChunk.repeat(1200); // > 16 KiB
  const hugeFile = "0123456789中文🚀\n".repeat(16000); // > 256 KiB
  assert.ok(Buffer.byteLength(hugeFile, "utf8") > LIMITS.FILE_GET_MAX_BYTES);
  const mediumA = "A".repeat(150 * 1024);
  const mediumB = "B".repeat(150 * 1024);
  writeFileSync(join(skillDir, "SKILL.md"), `---\nname: big-skill\ndescription: Large body and files.\n---\n${largeBody}`);
  writeFileSync(join(skillDir, "references", "huge.txt"), hugeFile);
  writeFileSync(join(skillDir, "references", "med-a.txt"), mediumA);
  writeFileSync(join(skillDir, "references", "med-b.txt"), mediumB);
  buildIndex({ packs: [{ serviceId: "fixture", path: pack }], outDir: out });
  const store = new Store({ dir: out });
  try {
    // Reject single file > 256 KiB without offset.
    const singleTooBig = store.get({ id: "big-skill", path: "references/huge.txt" });
    assert.equal(singleTooBig.status, "INVALID_INPUT");
    if (singleTooBig.status === "INVALID_INPUT") assert.match(singleTooBig.hint, /offset: 0/);

    // Reject batch > 256 KiB combined.
    const batchTooBig = store.get({ id: "big-skill", paths: ["references/med-a.txt", "references/med-b.txt"] });
    assert.equal(batchTooBig.status, "INVALID_INPUT");

    // Reject invalid parameter combinations.
    assert.equal(store.get({ id: "big-skill", path: "references/med-a.txt", paths: ["references/med-b.txt"] }).status, "INVALID_INPUT");
    assert.equal(store.get({ id: "big-skill", paths: ["references/med-a.txt"], offset: 0 }).status, "INVALID_INPUT");

    // Reconstruct full skill body via UTF-8-safe 8192-byte offset slices.
    let reconstructedBody = "";
    let bodyOffset: number | undefined = 0;
    let bodySlices = 0;
    while (bodyOffset !== undefined) {
      const s = store.get({ id: "big-skill", offset: bodyOffset });
      assert.equal(s.status, "ok");
      if (s.status !== "ok" || !("content" in s)) break;
      assert.ok(Buffer.byteLength(s.content, "utf8") <= LIMITS.WINDOW_BYTES);
      reconstructedBody += s.content;
      bodyOffset = s.nextOffset;
      bodySlices++;
    }
    assert.ok(bodySlices >= 2);
    assert.equal(reconstructedBody, largeBody);

    // Reconstruct oversized >256 KiB multi-byte file via offset slices.
    let reconstructedFile = "";
    let fileOffset: number | undefined = 0;
    let fileSlices = 0;
    while (fileOffset !== undefined) {
      const s = store.get({ id: "big-skill", path: "references/huge.txt", offset: fileOffset });
      assert.equal(s.status, "ok");
      if (s.status !== "ok" || !("content" in s)) break;
      assert.equal(s.path, "references/huge.txt");
      assert.ok(Buffer.byteLength(s.content, "utf8") <= LIMITS.WINDOW_BYTES);
      reconstructedFile += s.content;
      fileOffset = s.nextOffset;
      fileSlices++;
    }
    assert.ok(fileSlices > 30);
    assert.equal(reconstructedFile, hugeFile);

    // Mid-codepoint offset (byte 4 of "abc中文🚀def\n" is inside '中') returns INVALID_INPUT.
    assert.equal(store.get({ id: "big-skill", offset: 4 }).status, "INVALID_INPUT");
    assert.equal(store.get({ id: "big-skill", offset: Buffer.byteLength(largeBody, "utf8") + 1 }).status, "INVALID_INPUT");
  } finally {
    store.close();
    rmSync(dir, { recursive: true, force: true });
  }
});

test("INDEX_MISSING when nothing is built", () => {
  const dir = mkdtempSync(join(tmpdir(), "grimoire-empty-"));
  const store = new Store({ dir });
  try {
    assert.equal(store.search({ query: "x" }).status, "INDEX_MISSING");
    assert.equal(store.search().status, "INDEX_MISSING");
    assert.equal(store.get({ id: "fixture:x" }).status, "INDEX_MISSING");
  } finally { store.close(); rmSync(dir, { recursive: true, force: true }); }
});

test("INDEX_STALE when the index was built under an earlier schema version", () => {
  const { dir, cleanup } = setupIndex();
  try {
    const db = new DatabaseSync(join(dir, "index.sqlite"));
    db.prepare("UPDATE index_meta SET value=? WHERE key='schema_version'").run(String(SCHEMA_VERSION - 1));
    db.close();
    const store = new Store({ dir });
    const status = store.indexStatus();
    assert.equal(status.status, "INDEX_STALE");
    assert.match("hint" in status ? status.hint : "", /schema changed/);
    store.close();
  } finally { cleanup(); }
});

test("INDEX_STALE when the index file cannot be opened", () => {
  const dir = mkdtempSync(join(tmpdir(), "grimoire-corrupt-"));
  writeFileSync(join(dir, "index.sqlite"), "not a sqlite database\n");
  const store = new Store({ dir });
  try {
    assert.equal(store.search({ query: "cobalt" }).status, "INDEX_STALE");
  } finally { store.close(); rmSync(dir, { recursive: true, force: true }); }
});

test("a long-lived Store reopens the index after an atomic rebuild", () => {
  const dir = mkdtempSync(join(tmpdir(), "grimoire-reopen-"));
  const pack = join(dir, "pack");
  cpSync(FIXTURE_PACK, pack, { recursive: true });
  const store = new Store({ dir });
  try {
    buildIndex({ packs: [{ serviceId: "fixture", path: pack }], outDir: dir });
    const before = store.get({ id: COBALT });
    assert.equal(before.status, "ok");
    if (before.status !== "ok" || !("skill" in before)) return;
    const skillPath = join(pack, "skills", "detecting-cobalt-strike-beacons", "SKILL.md");
    writeFileSync(skillPath, `${readFileSync(skillPath, "utf8")}\nSecond build marker.\n`);

    buildIndex({ packs: [{ serviceId: "fixture", path: pack }], outDir: dir });
    const after = store.get({ id: COBALT });
    assert.equal(after.status, "ok");
    if (after.status === "ok" && "skill" in after) {
      assert.doesNotMatch(before.skill.body, /Second build marker/);
      assert.match(after.skill.body, /Second build marker/);
    }
  } finally {
    store.close();
    rmSync(dir, { recursive: true, force: true });
  }
});

test("indexedPacks returns distinct sorted pack ids or [] when index is missing", () => {
  const { store, cleanup } = setupIndex();
  try {
    assert.deepEqual(store.indexedPacks(), ["fixture"]);
  } finally { cleanup(); }

  const emptyDir = mkdtempSync(join(tmpdir(), "grimoire-missing-packs-"));
  const missing = new Store({ dir: emptyDir });
  try {
    assert.deepEqual(missing.indexedPacks(), []);
  } finally {
    missing.close();
    rmSync(emptyDir, { recursive: true, force: true });
  }
});

test("search filters accurately by pack (plus category in browse mode) and get(paths) fetches deduplicated batch paths", () => {
  const dir = mkdtempSync(join(tmpdir(), "grimoire-store-batch-"));
  const packA = join(dir, "pack-a");
  const packB = join(dir, "pack-b");
  const skillA = join(packA, "skills", "dev-alpha");
  const skillB = join(packB, "skills", "dev-beta");
  mkdirSync(join(skillA, "references"), { recursive: true });
  mkdirSync(join(skillA, "scripts"), { recursive: true });
  mkdirSync(skillB, { recursive: true });
  writeFileSync(join(skillA, "SKILL.md"), "---\nname: dev-alpha\ndescription: Shared orchestration playbook.\n---\nOrchestrate alpha.\n");
  writeFileSync(join(skillA, "references", "a.md"), "# Alpha Ref\ncontent A\n");
  writeFileSync(join(skillA, "scripts", "run.sh"), "#!/bin/sh\necho alpha\n");
  writeFileSync(join(skillB, "SKILL.md"), "---\nname: dev-beta\ndescription: Shared orchestration playbook.\n---\nOrchestrate beta.\n");
  const out = join(dir, "out");
  buildIndex({
    packs: [
      { serviceId: "alpha-pack", path: packA },
      { serviceId: "beta-pack", path: packB },
    ],
    outDir: out,
  });
  const store = new Store({ dir: out });
  try {
    const sAll = store.search({ query: "orchestration", k: 10 });
    assert.equal(sAll.status, "ok");
    if (sAll.status === "ok") assert.equal(sAll.hits.length, 2);

    const sOnlyB = store.search({ query: "orchestration", k: 10, pack: "beta-pack" });
    assert.equal(sOnlyB.status, "ok");
    if (sOnlyB.status === "ok") assert.deepEqual(sOnlyB.hits.map((h) => h.id), ["beta-pack:dev-beta"]);

    const lOnlyA = store.search({ category: "dev", pack: "alpha-pack" });
    assert.equal(lOnlyA.status, "ok");
    if (lOnlyA.status === "ok") assert.deepEqual(lOnlyA.hits.map((i) => i.id), ["alpha-pack:dev-alpha"]);

    const lNone = store.search({ category: "ops", pack: "alpha-pack" });
    assert.equal(lNone.status, "ok");
    if (lNone.status === "ok") assert.equal(lNone.hits.length, 0);

    const batch = store.get({ id: "alpha-pack:dev-alpha", paths: ["references/a.md", "scripts/run.sh", "references/a.md"] });
    assert.equal(batch.status, "ok");
    if (batch.status === "ok" && "files" in batch && !("filesOffset" in batch)) {
      assert.deepEqual(batch.files.map((f) => f.path), ["references/a.md", "scripts/run.sh"]);
      assert.match(batch.files[0]!.content, /content A/);
      assert.match(batch.files[1]!.content, /echo alpha/);
    }

    const missingPath = store.get({ id: "alpha-pack:dev-alpha", paths: ["references/a.md", "references/nope.md"] });
    assert.equal(missingPath.status, "NOT_FOUND");
    if (missingPath.status === "NOT_FOUND") assert.match(missingPath.hint, /references\/nope\.md/);

    assert.equal(store.get({ id: "alpha-pack:nope", paths: ["references/a.md"] }).status, "NOT_FOUND");
    assert.equal(store.get({ id: "alpha-pack:dev-alpha", paths: [] }).status, "INVALID_INPUT");
  } finally {
    store.close();
    rmSync(dir, { recursive: true, force: true });
  }
});

test("get bounds oversized inline manifests and paginates losslessly via filesOffset within 8192 bytes", () => {
  const dir = mkdtempSync(join(tmpdir(), "grimoire-manifest-page-"));
  const pack = join(dir, "pack");
  const out = join(dir, "out");
  const skillDir = join(pack, "skills", "many-files");
  mkdirSync(join(skillDir, "references"), { recursive: true });
  writeFileSync(join(skillDir, "SKILL.md"), "---\nname: many-files\ndescription: Skill with 335 supporting files.\n---\nSee references.\n");
  const expectedPaths: string[] = [];
  for (let i = 0; i < 335; i++) {
    const rel = `references/guide-${String(i).padStart(3, "0")}-section-reference.md`;
    writeFileSync(join(skillDir, rel), `# Guide ${i}\n`);
    expectedPaths.push(rel);
  }
  const smallDir = join(pack, "skills", "no-files");
  mkdirSync(smallDir, { recursive: true });
  writeFileSync(join(smallDir, "SKILL.md"), "---\nname: no-files\ndescription: Skill with no companions.\n---\nStandalone.\n");
  buildIndex({ packs: [{ serviceId: "fixture", path: pack }], outDir: out });
  const store = new Store({ dir: out });
  try {
    const full = store.get({ id: "many-files" });
    assert.equal(full.status, "ok");
    if (full.status !== "ok" || !("skill" in full)) return;
    assert.equal(full.skill.totalFiles, 335);
    assert.equal(typeof full.skill.nextFilesOffset, "number");
    assert.ok(full.skill.files.length > 0 && full.skill.files.length < 335);
    assert.ok(Buffer.byteLength(JSON.stringify(full.skill.files), "utf8") <= LIMITS.MANIFEST_INLINE_MAX_BYTES);

    const collected = full.skill.files.map((f) => f.path);
    let nextOffset: number | undefined = full.skill.nextFilesOffset;
    let pages = 0;
    while (nextOffset !== undefined) {
      const page = store.get({ id: "many-files", filesOffset: nextOffset });
      assert.equal(page.status, "ok");
      if (page.status !== "ok" || !("filesOffset" in page)) break;
      assert.ok(Buffer.byteLength(JSON.stringify(page), "utf8") <= LIMITS.BROWSE_MAX_BYTES);
      assert.equal(page.totalFiles, 335);
      for (const entry of page.files) collected.push(entry.path);
      nextOffset = page.nextFilesOffset;
      pages++;
    }
    assert.ok(pages >= 2);
    assert.deepEqual(collected, expectedPaths);

    // Small/empty manifest omits totalFiles and nextFilesOffset on SkillFull, and filesOffset=0 returns [].
    const small = store.get({ id: "no-files" });
    assert.equal(small.status, "ok");
    if (small.status === "ok" && "skill" in small) {
      assert.equal(small.skill.totalFiles, undefined);
      assert.equal(small.skill.nextFilesOffset, undefined);
    }
    const emptyPage = store.get({ id: "no-files", filesOffset: 0 });
    assert.deepEqual(emptyPage, { status: "ok", id: "fixture:no-files", totalFiles: 0, filesOffset: 0, files: [] });
    assert.equal(store.get({ id: "no-files", filesOffset: 1 }).status, "INVALID_INPUT");

    // Out-of-range and invalid parameter combinations fail closed.
    assert.equal(store.get({ id: "many-files", filesOffset: 335 }).status, "INVALID_INPUT");
    assert.equal(store.get({ id: "many-files", filesOffset: 0, path: expectedPaths[0]! }).status, "INVALID_INPUT");
    assert.equal(store.get({ id: "many-files", filesOffset: 0, paths: [expectedPaths[0]!] }).status, "INVALID_INPUT");
    assert.equal(store.get({ id: "many-files", filesOffset: 0, offset: 0 }).status, "INVALID_INPUT");
  } finally {
    store.close();
    rmSync(dir, { recursive: true, force: true });
  }
});

test("search supports CJK substrings, mixed CJK/ASCII boundaries, unspaced Chinese queries, and metadata.tags", () => {
  const dir = mkdtempSync(join(tmpdir(), "grimoire-cjk-search-"));
  const pack = join(dir, "pack");
  const out = join(dir, "out");
  const mk = (name: string, desc: string, tags: string, body: string): void => {
    const d = join(pack, "skills", name);
    mkdirSync(d, { recursive: true });
    writeFileSync(
      join(d, "SKILL.md"),
      `---\nname: ${name}\ndescription: ${JSON.stringify(desc)}\nmetadata:\n  tags: ${JSON.stringify(tags)}\n---\n${body}\n`,
    );
  };
  mk(
    "cache-poisoning-smuggling",
    "Web 缓存投毒和 HTTP 请求走私。当目标使用CDN/反向代理/缓存层时使用。",
    "cache poisoning, request smuggling, cl-te, desync, 缓存投毒, 请求走私",
    "核心思路：找到 unkeyed input 并通过Cloudflare缓存层投毒。",
  );
  mk(
    "reverse-ghidra",
    "二进制逆向分析：通过Ghidra反编译ELF文件并分析控制流。",
    "ghidra, binary, elf, 反编译",
    "处理内核堆喷和栈溢出漏洞。",
  );
  buildIndex({ packs: [{ serviceId: "cn-pack", path: pack }], outDir: out });
  const store = new Store({ dir: out });
  try {
    assert.equal(ftsQuery("缓存"), '"缓 存"');
    assert.equal(ftsQuery("缓存投毒"), '"缓 存 投 毒" OR "缓 存" OR "存 投" OR "投 毒"');
    assert.equal(ftsQuery("通过Ghidra反编译"), '"Ghidra" OR "通 过" OR "反 编 译" OR "反 编" OR "编 译"');
    assert.equal(ftsQuery("堆"), '"堆"');

    for (const [query, want] of [
      ["缓存", "cn-pack:cache-poisoning-smuggling"],
      ["缓存投毒", "cn-pack:cache-poisoning-smuggling"],
      ["如何测试缓存投毒漏洞", "cn-pack:cache-poisoning-smuggling"],
      ["cl-te desync", "cn-pack:cache-poisoning-smuggling"],
      ["Cloudflare", "cn-pack:cache-poisoning-smuggling"],
      ["ghidra", "cn-pack:reverse-ghidra"],
      ["反编译", "cn-pack:reverse-ghidra"],
      ["堆", "cn-pack:reverse-ghidra"],
    ] as const) {
      const r = store.search({ query, k: 5 });
      assert.equal(r.status, "ok", `query "${query}" failed`);
      if (r.status === "ok") {
        assert.equal(r.hits[0]?.id, want, `query "${query}" ranked ${r.hits[0]?.id} instead of ${want}`);
      }
    }
  } finally {
    store.close();
    rmSync(dir, { recursive: true, force: true });
  }
});
