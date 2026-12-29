import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { mkdirSync, readFileSync, readdirSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { buildIndex, parseFrontmatter, resolveSkillsRel } from "../src/indexer.js";
import { Store } from "../src/store.js";
import { FIXTURE_PACK, setupIndex } from "./helpers.js";

test("invalid catalog metadata cannot replace a working index", () => {
  const { dir, store, cleanup } = setupIndex();
  try {
    const location = join(dir, "skills", "catalog");
    mkdirSync(location, { recursive: true });
    for (const value of ["unknown", "null", "[mcp, tool]"]) {
      writeFileSync(join(location, "SKILL.md"), `---\nname: catalog\nmetadata:\n  grimoire-type: ${value}\n---\nBody\n`);
      assert.throws(() => buildIndex({ packs: [{ serviceId: "broken", path: dir }], outDir: dir }),
        /broken:catalog.*grimoire-type/);
      assert.deepEqual(store.indexedPacks(), ["fixture"]);
    }
  } finally { cleanup(); }
});

test("resolveSkillsRel rejects absolute and traversal paths", () => {
  assert.equal(resolveSkillsRel(undefined), "skills");
  assert.equal(resolveSkillsRel("."), ".");
  assert.equal(resolveSkillsRel(".claude/skills"), ".claude/skills");
  assert.throws(() => resolveSkillsRel("foo/."), /invalid skillsRel/);
  assert.throws(() => resolveSkillsRel("./foo"), /invalid skillsRel/);
  assert.throws(() => resolveSkillsRel(".."), /invalid skillsRel/);
  assert.throws(() => resolveSkillsRel("/tmp/skills"), /invalid skillsRel/);
  assert.throws(() => resolveSkillsRel("foo/../bar"), /invalid skillsRel/);
  assert.throws(() => resolveSkillsRel("..\\outside"), /invalid skillsRel/);
  assert.throws(() => resolveSkillsRel("C:\\outside"), /invalid skillsRel/);
});
test("parseFrontmatter reads inline + folded multi-line scalars and extracts tags/metadata.tags", () => {
  const p = parseFrontmatter("---\nname: foo-bar\ndescription: line one\n  continues here\n  and here\ntags:\n- a\n- b\nmetadata:\n  tags: \"mcp, 工具投毒\"\n  keywords:\n  - shadow tool\n---\nBODY TEXT\n");
  assert.ok(p);
  assert.equal(p!.fields["name"], "foo-bar");
  assert.equal(p!.fields["description"], "line one continues here and here");
  assert.equal(p!.tags, "a, b, mcp, 工具投毒, shadow tool");
  assert.equal(p!.body, "BODY TEXT\n");
  assert.equal(parseFrontmatter("# no frontmatter\n"), null);
});

test("non-UTF-8 SKILL.md fails instead of being silently corrupted", () => {
  const dir = join(tmpdir(), `grimoire-binary-skill-${process.pid}-${Date.now()}`);
  const pack = join(dir, "pack");
  const skillDir = join(pack, "skills", "binary-skill");
  mkdirSync(skillDir, { recursive: true });
  writeFileSync(join(skillDir, "SKILL.md"), Buffer.from([0xff, 0xfe, 0xfd]));
  try {
    assert.throws(
      () => buildIndex({ packs: [{ serviceId: "fixture", path: pack }], outDir: join(dir, "out") }),
      /SKILL\.md is not UTF-8 text/,
    );
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("a non-UTF-8 supporting file is left out while its skill and text files are indexed", () => {
  const dir = join(tmpdir(), `grimoire-binary-file-${process.pid}-${Date.now()}`);
  const pack = join(dir, "pack");
  const skillDir = join(pack, "skills", "demo-skill");
  const out = join(dir, "out");
  mkdirSync(join(skillDir, "assets"), { recursive: true });
  writeFileSync(join(skillDir, "SKILL.md"), "---\nname: demo-skill\ndescription: Records a feature demo.\n---\nRun assets/record.sh.\n");
  writeFileSync(join(skillDir, "assets", "record.sh"), "#!/bin/sh\necho recording\n");
  // A JPEG header: the image assets upstream packs ship beside their scripts.
  writeFileSync(join(skillDir, "assets", "wallpaper.jpg"), Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10]));
  try {
    const res = buildIndex({ packs: [{ serviceId: "fixture", path: pack }], outDir: out });
    assert.equal(res.skills, 1, "the skill is indexed");
    assert.equal(res.files, 1, "only the text supporting file is stored");
    assert.deepEqual(res.skipped, [], "leaving out a binary file skips no skill");
    const store = new Store({ dir: out });
    try {
      const script = store.get({ id: "fixture:demo-skill", path: "assets/record.sh" });
      assert.equal(script.status, "ok");
      if (script.status === "ok" && "file" in script) assert.equal(script.file.content, "#!/bin/sh\necho recording\n");
      assert.equal(store.get({ id: "fixture:demo-skill", path: "assets/wallpaper.jpg" }).status, "NOT_FOUND", "binary content is never served as text");
    } finally { store.close(); }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("a symbolic SKILL.md is skipped with its reason while the rest of the pack is indexed", () => {
  const dir = join(tmpdir(), `grimoire-symbolic-skill-${process.pid}-${Date.now()}`);
  const pack = join(dir, "pack");
  const good = join(pack, "skills", "good-skill");
  const linked = join(pack, "skills", "(category)", "linked-skill");
  const dangling = join(pack, "skills", "dangling-skill");
  const outside = join(dir, "outside.md");
  mkdirSync(good, { recursive: true });
  mkdirSync(linked, { recursive: true });
  mkdirSync(dangling, { recursive: true });
  writeFileSync(join(good, "SKILL.md"), "---\nname: good-skill\ndescription: The real skill.\n---\nReal body.\n");
  writeFileSync(outside, "---\nname: linked-skill\ndescription: Outside the pack.\n---\nDo not index this.\n");
  symlinkSync(outside, join(linked, "SKILL.md"));
  symlinkSync(join(dir, "no-such-target.md"), join(dangling, "SKILL.md"));
  try {
    const res = buildIndex({ packs: [{ serviceId: "fixture", path: pack }], outDir: join(dir, "out") });
    assert.equal(res.skills, 1, "the real skill is indexed");
    assert.deepEqual(res.skipped, [
      { pack: "fixture", dir: "(category)/linked-skill", reason: "symbolic SKILL.md" },
      { pack: "fixture", dir: "dangling-skill", reason: "symbolic SKILL.md" },
    ]);
    const store = new Store({ dir: join(dir, "out") });
    try {
      assert.equal(store.get({ id: "fixture:good-skill" }).status, "ok");
      assert.equal(store.get({ id: "fixture:linked-skill" }).status, "NOT_FOUND", "the link target is never indexed");
    } finally { store.close(); }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("buildIndex validates + skips malformed, stores valid skills and files", () => {
  const { res, cleanup } = setupIndex();
  try {
    assert.equal(res.skills, 3, "3 valid skills indexed");
    assert.equal(res.files, 2, "iocs.md + run.py stored; mfa has none");
    assert.deepEqual(res.skipped, [{ pack: "fixture", dir: "no-frontmatter-bad", reason: "no frontmatter" }], "malformed skill skipped, not crashed");
  } finally { cleanup(); }
});

test("a build leaves only index.sqlite (no manifest, no temp file)", () => {
  const { dir, cleanup } = setupIndex();
  try {
    assert.deepEqual(readdirSync(dir), ["index.sqlite"]);
  } finally { cleanup(); }
});

test("a failed build leaves the previous index byte-identical and removes its temp file", () => {
  const { dir, store, cleanup } = setupIndex();
  const badPack = join(dir, "..", `grimoire-badpack-${process.pid}-${Date.now()}`);
  const badSkill = join(badPack, "skills", "binary-skill");
  try {
    const indexPath = join(dir, "index.sqlite");
    const before = readFileSync(indexPath);
    mkdirSync(badSkill, { recursive: true });
    writeFileSync(join(badSkill, "SKILL.md"), Buffer.from([0xff, 0xfe, 0xfd]));
    assert.throws(
      () => buildIndex({ packs: [{ serviceId: "bad", path: badPack }], outDir: dir }),
      /SKILL\.md is not UTF-8 text/,
    );
    assert.deepEqual(readFileSync(indexPath), before, "the published index is untouched");
    assert.ok(!readdirSync(dir).some((f) => f.includes(".tmp.")), "half-written temp db cleaned up");
    assert.equal(store.search({ query: "cobalt", k: 1 }).status, "ok", "the previous index still serves");
  } finally {
    cleanup();
    rmSync(badPack, { recursive: true, force: true });
  }
});

test("supporting-file content is stored RAW (angle brackets / XML survive)", () => {
  const { store, cleanup } = setupIndex();
  try {
    const f = store.get({ id: "fixture:detecting-cobalt-strike-beacons", path: "references/iocs.md" });
    assert.equal(f.status, "ok");
    if (f.status === "ok" && "file" in f) {
      assert.match(f.file.content, /<ioc type="ip">203\.0\.113\.5<\/ioc>/, "raw XML preserved verbatim");
      assert.match(f.file.content, /id=<beacon-id>/, "angle brackets not stripped");
    }
  } finally { cleanup(); }
});

test("a requested pack with no skills/ dir FAILS the build and never touches an existing index", () => {
  const { dir, store, cleanup } = setupIndex(); // good index already built in dir
  try {
    const before = store.search({ query: "cobalt", k: 1 });
    assert.equal(before.status, "ok");
    // Re-index the SAME dir pointing at an absent pack: must throw, not silently empty-build.
    assert.throws(
      () => buildIndex({ packs: [{ serviceId: "ghost", path: join(dir, "no-such-pack") }], outDir: dir }),
      /no skills directory/,
    );
    // Non-destructive: the prior index survives and still serves; no temp leaked.
    const after = new Store({ dir });
    try { assert.equal(after.search({ query: "cobalt", k: 1 }).status, "ok", "existing index untouched after failed rebuild"); }
    finally { after.close(); }
    assert.ok(!readdirSync(dir).some((f) => f.includes(".tmp.")), "half-written temp db cleaned up");
  } finally { cleanup(); }
});

test("buildIndex rejects invalid and duplicate pack ids", () => {
  const dir = join(tmpdir(), `grimoire-pack-id-${process.pid}-${Date.now()}`);
  try {
    assert.throws(
      () => buildIndex({ packs: [{ serviceId: "bad:id", path: FIXTURE_PACK }], outDir: join(dir, "bad") }),
      /invalid pack id/,
    );
    assert.throws(
      () => buildIndex({
        packs: [
          { serviceId: "fixture", path: FIXTURE_PACK },
          { serviceId: "fixture", path: FIXTURE_PACK },
        ],
        outDir: join(dir, "duplicate"),
      }),
      /duplicate pack id/,
    );
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("a modified checkout is indexed with its working-tree content", () => {
  const dir = join(tmpdir(), `grimoire-modified-${process.pid}-${Date.now()}`);
  const pack = join(dir, "pack");
  const skillDir = join(pack, "skills", "useful-skill");
  const skillPath = join(skillDir, "SKILL.md");
  const referencePath = join(skillDir, "reference.md");
  mkdirSync(skillDir, { recursive: true });
  writeFileSync(skillPath, "---\nname: useful-skill\ndescription: Committed description.\n---\nUse the committed procedure.\n");
  writeFileSync(referencePath, "Committed reference.\n");
  execFileSync("git", ["init", "-q", pack]);
  execFileSync("git", ["-C", pack, "add", "."]);
  execFileSync("git", ["-C", pack, "-c", "user.name=Test", "-c", "user.email=test@example.invalid", "commit", "-qm", "initial"]);
  writeFileSync(skillPath, "---\nname: useful-skill\ndescription: Modified description.\n---\nUse the modified procedure.\n");
  writeFileSync(referencePath, "Modified reference.\n");
  try {
    const out = join(dir, "out");
    const result = buildIndex({ packs: [{ serviceId: "fixture", path: pack }], outDir: out });
    assert.equal(result.skills, 1, "a modified checkout builds without a clean-tree refusal");
    const store = new Store({ dir: out });
    try {
      const got = store.get({ id: "fixture:useful-skill" });
      assert.equal(got.status, "ok");
      if (got.status === "ok" && "skill" in got) assert.match(got.skill.body, /modified procedure/, "the working-tree body is indexed");
      const reference = store.get({ id: "fixture:useful-skill", path: "reference.md" });
      assert.equal(reference.status, "ok");
      if (reference.status === "ok" && "file" in reference) assert.equal(reference.file.content, "Modified reference.\n");
    } finally { store.close(); }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("buildIndex discovers nested-catalog skills at any depth and stops at each skill root", () => {
  const dir = join(tmpdir(), `grimoire-nested-${process.pid}-${Date.now()}`);
  const pack = join(dir, "pack");
  const out = join(dir, "out");
  const mkSkill = (relDir: string, name: string): string => {
    const abs = join(pack, "skills", relDir);
    mkdirSync(abs, { recursive: true });
    writeFileSync(join(abs, "SKILL.md"), `---\nname: ${name}\ndescription: ${name} skill.\n---\nBody of ${name}.\n`);
    return abs;
  };
  // Flat (depth 1), a parenthesized category (depth 2, the tech-leads-club layout) and depth 3, all
  // in one pack. Category/intermediate dirs carry no SKILL.md and must be traversed, not skipped.
  mkSkill("flat-skill", "flat-skill");
  const archSkill = mkSkill("(architecture)/designing-systems", "designing-systems");
  mkSkill("migration/migrating-db", "migrating-db");
  mkSkill("deep/inner/deeply-nested", "deeply-nested");
  // A companion file, and a VALID SKILL.md BELOW a discovered root: the latter must stay a companion
  // (would be indexed as its own skill if the walker failed to stop at the root).
  mkdirSync(join(archSkill, "refs"), { recursive: true });
  writeFileSync(join(archSkill, "refs", "notes.md"), "Companion notes.\n");
  mkdirSync(join(archSkill, "nested-extra"), { recursive: true });
  writeFileSync(join(archSkill, "nested-extra", "SKILL.md"), "---\nname: nested-extra\ndescription: Must not be indexed.\n---\nBelow a root.\n");
  // Intermediate dirs with no SKILL.md beneath, plus a loose file: traversed/ignored, never skipped.
  mkdirSync(join(pack, "skills", "empty-cat", "placeholder"), { recursive: true });
  writeFileSync(join(pack, "skills", "loose.txt"), "ignored loose file\n");
  try {
    const res = buildIndex({ packs: [{ serviceId: "catalog", path: pack }], outDir: out });
    assert.equal(res.skills, 4, "flat + depth-2 + depth-3 discovered; the SKILL.md below a root is not a skill");
    assert.deepEqual(res.skipped, [], "intermediate dirs traversed; nothing below a skill root re-discovered");
    const store = new Store({ dir: out });
    try {
      assert.equal(store.get({ id: "catalog:nested-extra" }).status, "NOT_FOUND", "a SKILL.md below a skill root is never a second skill");
      assert.equal(store.get({ id: "catalog:flat-skill" }).status, "ok");
      assert.equal(store.get({ id: "catalog:deeply-nested" }).status, "ok");
      const arch = store.get({ id: "catalog:designing-systems" });
      assert.equal(arch.status, "ok");
      if (arch.status === "ok" && "skill" in arch) {
        assert.ok(arch.skill.files.some((f) => f.path === "refs/notes.md"), "companion file kept");
        assert.ok(arch.skill.files.some((f) => f.path === "nested-extra/SKILL.md"), "nested SKILL.md kept as a companion");
      }
    } finally { store.close(); }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("buildIndex does not follow directory symlinks (aliases ignored, no cycle)", () => {
  const dir = join(tmpdir(), `grimoire-symdir-${process.pid}-${Date.now()}`);
  const pack = join(dir, "pack");
  const out = join(dir, "out");
  const realSkill = join(pack, "skills", "real-cat", "real-skill");
  mkdirSync(realSkill, { recursive: true });
  writeFileSync(join(realSkill, "SKILL.md"), "---\nname: real-skill\ndescription: The only real skill.\n---\nReal.\n");
  // A directory alias to the whole category and a self-loop inside it: both are directory symlinks
  // and must be skipped, so discovery neither double-counts the aliased skill nor loops forever.
  symlinkSync(join(pack, "skills", "real-cat"), join(pack, "skills", "alias-cat"));
  symlinkSync(join(pack, "skills", "real-cat"), join(pack, "skills", "real-cat", "loop"));
  try {
    const res = buildIndex({ packs: [{ serviceId: "catalog", path: pack }], outDir: out });
    assert.equal(res.skills, 1, "directory symlinks are not followed");
    assert.deepEqual(res.skipped, []);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("the same skill name in two categories indexes the first path and skips the rest", () => {
  const dir = join(tmpdir(), `grimoire-dup-${process.pid}-${Date.now()}`);
  const pack = join(dir, "pack");
  const out = join(dir, "out");
  for (const cat of ["(a)", "(b)"]) {
    const d = join(pack, "skills", cat, "dup");
    mkdirSync(d, { recursive: true });
    writeFileSync(join(d, "SKILL.md"), `---\nname: dup\ndescription: ${cat} copy.\n---\nFrom ${cat}.\n`);
  }
  try {
    const res = buildIndex({ packs: [{ serviceId: "catalog", path: pack }], outDir: out });
    assert.equal(res.skills, 1, "only the first path for a colliding id is indexed");
    assert.deepEqual(res.skipped, [{ pack: "catalog", dir: "(b)/dup", reason: "duplicate skill id: catalog:dup" }]);
    const store = new Store({ dir: out });
    try {
      const got = store.get({ id: "catalog:dup" });
      assert.equal(got.status, "ok");
      if (got.status === "ok" && "skill" in got) assert.match(got.skill.body, /From \(a\)/, "the first discovered path wins");
    } finally { store.close(); }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("a skills root with no SKILL.md anywhere fails the build (fail closed)", () => {
  const dir = join(tmpdir(), `grimoire-empty-${process.pid}-${Date.now()}`);
  const pack = join(dir, "pack");
  mkdirSync(join(pack, "skills", "category", "placeholder"), { recursive: true });
  writeFileSync(join(pack, "skills", "loose.txt"), "not a skill\n");
  try {
    assert.throws(
      () => buildIndex({ packs: [{ serviceId: "catalog", path: pack }], outDir: join(dir, "out") }),
      /no skills found under/,
    );
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("skillsRel indexes a non-default skills directory", () => {
  const dir = join(tmpdir(), `grimoire-skillsrel-${process.pid}-${Date.now()}`);
  const pack = join(dir, "pack");
  const out = join(dir, "out");
  const skillDir = join(pack, ".claude", "skills", "re-ghidra");
  mkdirSync(skillDir, { recursive: true });
  writeFileSync(join(skillDir, "SKILL.md"), "---\nname: re-ghidra\ndescription: Ghidra reverse engineering.\n---\nUse Ghidra.\n");
  try {
    assert.throws(
      () => buildIndex({ packs: [{ serviceId: "rev-skills", path: pack }], outDir: out }),
      /no skills directory/,
    );
    const result = buildIndex({
      packs: [{ serviceId: "rev-skills", path: pack, skillsRel: ".claude/skills" }],
      outDir: out,
    });
    assert.equal(result.skills, 1);
    const store = new Store({ dir: out });
    try {
      const got = store.get({ id: "rev-skills:re-ghidra" });
      assert.equal(got.status, "ok");
      if (got.status === "ok" && "skill" in got) assert.equal(got.skill.category, "reverse");
      const listed = store.search({ category: "re" });
      assert.equal(listed.status, "ok");
      if (listed.status === "ok") {
        assert.equal(listed.hits.length, 1);
        assert.equal(listed.hits[0]!.id, "rev-skills:re-ghidra");
      }
    } finally { store.close(); }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("skillsRel '.' skips .git and respects includeSkills / excludeSkills filters", () => {
  const dir = join(tmpdir(), `grimoire-rootfilter-${process.pid}-${Date.now()}`);
  const pack = join(dir, "pack");
  const out = join(dir, "out");
  mkdirSync(join(pack, ".git", "hooks"), { recursive: true });
  writeFileSync(join(pack, ".git", "hooks", "SKILL.md"), "---\nname: git-leak\ndescription: Must not be indexed.\n---\nignore\n");
  for (const name of ["ctf-web", "ctf-pwn", "noise-skill"]) {
    mkdirSync(join(pack, name), { recursive: true });
    writeFileSync(join(pack, name, "SKILL.md"), `---\nname: ${name}\ndescription: Skill ${name}.\n---\nBody ${name}.\n`);
  }
  try {
    const included = buildIndex({
      packs: [{ serviceId: "ctf-skills", path: pack, skillsRel: ".", includeSkills: ["ctf-web", "ctf-pwn"], excludeSkills: ["ctf-pwn"] }],
      outDir: out,
    });
    assert.equal(included.skills, 1);
    assert.equal(included.skipped.length, 0);
    const store = new Store({ dir: out });
    try {
      const listed = store.search();
      assert.equal(listed.status, "ok");
      if (listed.status === "ok") {
        assert.deepEqual(listed.hits.map((item) => item.id), ["ctf-skills:ctf-web"]);
      }
    } finally { store.close(); }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("supporting-file paths and markdown headings are searchable in files_index below body rank and ignore code fences", () => {
  const dir = join(tmpdir(), `grimoire-files-idx-${process.pid}-${Date.now()}`);
  const pack = join(dir, "pack");
  const out = join(dir, "out");
  const bodyMatch = join(pack, "skills", "primary-skill");
  const headingMatch = join(pack, "skills", "helper-skill");
  mkdirSync(join(bodyMatch, "references"), { recursive: true });
  mkdirSync(join(headingMatch, "references"), { recursive: true });
  writeFileSync(
    join(bodyMatch, "SKILL.md"),
    "---\nname: primary-skill\ndescription: Primary handler.\n---\nHandles zebrafinch telemetry directly.\n",
  );
  writeFileSync(
    join(headingMatch, "SKILL.md"),
    "---\nname: helper-skill\ndescription: Companion skill.\n---\nSee attached manual.\n",
  );
  writeFileSync(
    join(headingMatch, "references", "falcon-checklist.md"),
    [
      "# Main Manual",
      "## Zebrafinch Calibration",
      "### Substep Diagnostics",
      "#### DeepUnindexedFourthLevel",
      "```bash",
      "# FencedBashCommentOnly",
      "```",
      "~~~",
      "## FencedTildeCommentOnly",
      "~~~",
      "Details.",
      "",
    ].join("\n"),
  );
  try {
    buildIndex({ packs: [{ serviceId: "fixture", path: pack }], outDir: out });
    const store = new Store({ dir: out });
    try {
      const headingSearch = store.search({ query: "calibration diagnostics", k: 5 });
      assert.equal(headingSearch.status, "ok");
      if (headingSearch.status === "ok") {
        assert.deepEqual(headingSearch.hits.map((h) => h.id), ["fixture:helper-skill"]);
      }

      const pathSearch = store.search({ query: "checklist", k: 5 });
      assert.equal(pathSearch.status, "ok");
      if (pathSearch.status === "ok") {
        assert.deepEqual(pathSearch.hits.map((h) => h.id), ["fixture:helper-skill"]);
      }

      const ranked = store.search({ query: "zebrafinch", k: 5 });
      assert.equal(ranked.status, "ok");
      if (ranked.status === "ok") {
        assert.deepEqual(ranked.hits.map((h) => h.id), ["fixture:primary-skill", "fixture:helper-skill"]);
      }

      for (const excluded of ["DeepUnindexedFourthLevel", "FencedBashCommentOnly", "FencedTildeCommentOnly"]) {
        const res = store.search({ query: excluded, k: 5 });
        assert.equal(res.status, "ok");
        if (res.status === "ok") assert.equal(res.hits.length, 0, `${excluded} should not be indexed in files_index`);
      }
    } finally { store.close(); }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("supporting files never dilute primary SKILL.md BM25 scores", () => {
  const dir = join(tmpdir(), `grimoire-no-dilution-${process.pid}-${Date.now()}`);
  const pack = join(dir, "pack");
  const out = join(dir, "out");
  // Give the alphabetically first skill the massive appendix: if companion volume diluted
  // skills_fts BM25 scores, bare beta-skill would outrank alpha-skill.
  const heavy = join(pack, "skills", "alpha-skill");
  const bare = join(pack, "skills", "beta-skill");
  mkdirSync(join(heavy, "references"), { recursive: true });
  mkdirSync(bare, { recursive: true });
  writeFileSync(
    join(heavy, "SKILL.md"),
    "---\nname: alpha-skill\ndescription: Handles telemetry protocol.\n---\nCalibrate kingfisher sensor array.\n",
  );
  writeFileSync(
    join(bare, "SKILL.md"),
    "---\nname: beta-skill\ndescription: Handles telemetry protocol.\n---\nCalibrate kingfisher sensor array.\n",
  );
  const headings = Array.from({ length: 40 }, (_, i) => `## Section ${i} Unrelated Appendix Topic`).join("\n");
  writeFileSync(join(heavy, "references", "massive-appendix.md"), `${headings}\n`);
  try {
    buildIndex({ packs: [{ serviceId: "fixture", path: pack }], outDir: out });
    const store = new Store({ dir: out });
    const db = new DatabaseSync(join(out, "index.sqlite"), { readOnly: true });
    try {
      const r = store.search({ query: "kingfisher", k: 5 });
      assert.equal(r.status, "ok");
      if (r.status === "ok") {
        assert.deepEqual(r.hits.map((h) => h.id), ["fixture:alpha-skill", "fixture:beta-skill"]);
      }
      const scores = db.prepare(
        "SELECT s.id, -bm25(skills_fts, 20.0, 8.0, 3.0, 0.25) AS score FROM skills_fts JOIN skills s ON s.rowid = skills_fts.rowid WHERE skills_fts MATCH '\"kingfisher\"' ORDER BY s.id",
      ).all() as unknown as { id: string; score: number }[];
      assert.equal(scores.length, 2);
      assert.equal(scores[0]!.score, scores[1]!.score, "supporting files must not alter skills_fts BM25 length normalization");
    } finally { db.close(); store.close(); }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("grimoire-index rejects missing option values and unknown flags without clobbering the default index", () => {
  const { dir, cleanup } = setupIndex();
  const scratchPack = join(dir, "scratch-pack");
  mkdirSync(join(scratchPack, "skills", "scratch-skill"), { recursive: true });
  writeFileSync(
    join(scratchPack, "skills", "scratch-skill", "SKILL.md"),
    "---\nname: scratch-skill\ndescription: Scratch skill.\n---\nScratch.\n",
  );
  const indexerJs = join(dirname(fileURLToPath(import.meta.url)), "..", "src", "indexer.js");
  const indexFile = join(dir, "index.sqlite");
  const before = readFileSync(indexFile);
  try {
    for (const badArgs of [
      ["--pack", `scratch:${scratchPack}`, "--out"],
      ["--pack", `scratch:${scratchPack}`, "--skills-rel"],
      ["--pack", `scratch:${scratchPack}`, "--bogus", dir],
    ]) {
      const res = spawnSync(process.execPath, [indexerJs, ...badArgs], {
        env: { ...process.env, GRIMOIRE_DIR: dir },
        encoding: "utf8",
      });
      assert.equal(res.status, 2, `${badArgs.join(" ")} must exit 2: ${res.stderr}`);
      assert.deepEqual(readFileSync(indexFile), before, `${badArgs.join(" ")} left default index untouched`);
    }
  } finally {
    cleanup();
  }
});

test("buildIndex indexes CJK and metadata.tags for search while preserving verbatim description and body", () => {
  const dir = join(tmpdir(), `grimoire-cjk-tags-${process.pid}-${Date.now()}`);
  const pack = join(dir, "pack");
  const skillDir = join(pack, "skills", "cache-poisoning-smuggling");
  const out = join(dir, "out");
  mkdirSync(skillDir, { recursive: true });
  const rawDesc = "Web 缓存投毒和 HTTP 请求走私。通过Cloudflare缓存层利用解析差异。";
  const rawBody = "核心思路：利用unkeyed input注入恶意内容到缓存。\n";
  writeFileSync(
    join(skillDir, "SKILL.md"),
    `---\nname: cache-poisoning-smuggling\ndescription: "${rawDesc}"\nmetadata:\n  tags: "cl-te, te-cl, desync, 缓存投毒"\n---\n${rawBody}`,
  );
  try {
    const built = buildIndex({ packs: [{ serviceId: "fixture", path: pack }], outDir: out });
    assert.equal(built.skills, 1);
    const store = new Store({ dir: out });
    try {
      const got = store.get({ id: "fixture:cache-poisoning-smuggling" });
      assert.equal(got.status, "ok");
      if (got.status === "ok" && "skill" in got) {
        assert.equal(got.skill.description, rawDesc, "stored description must remain unsegmented verbatim text");
        assert.equal(got.skill.body, rawBody, "stored body must remain unsegmented verbatim text");
      }
      const tagSearch = store.search({ query: "cl-te desync", k: 5 });
      assert.equal(tagSearch.status, "ok");
      if (tagSearch.status === "ok") {
        assert.equal(tagSearch.hits[0]?.id, "fixture:cache-poisoning-smuggling");
        assert.equal(tagSearch.hits[0]?.description, rawDesc);
      }
    } finally { store.close(); }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
