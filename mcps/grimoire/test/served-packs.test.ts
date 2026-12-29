import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { indexerArgv, loadRegistry, localPrivatePacks, servedPacksFromRegistry } from "../src/served-packs.js";

const REPO = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "..", "..");

test("servedPacksFromRegistry reads the real optional-services registry", () => {
  const packs = servedPacksFromRegistry(REPO, loadRegistry(REPO));
  const byId = new Map(packs.map((p) => [p.serviceId, p]));
  assert.equal(byId.get("agent-surface-specialists")?.skillsRel, "skills");
  assert.equal(byId.get("agent-surface-specialists")?.firstParty, true);
  assert.equal(byId.get("agent-surface-specialists")?.required, true);
  assert.deepEqual(byId.get("open-code-review")?.includeSkills, ["open-code-review-delegate"]);
  assert.equal(byId.get("about-security")?.skillsRel, "skills");
  assert.equal(byId.get("about-security")?.required, false);
  assert.equal(byId.get("hack-skills")?.skillsRel, "skills");
  assert.equal(byId.get("hack-skills")?.required, true);
  assert.equal(byId.get("rev-skills")?.skillsRel, ".claude/skills");
  assert.equal(byId.get("rev-skills")?.required, true);
  assert.equal(byId.get("supabase-agent-skills")?.skillsRel, "skills");
  assert.deepEqual(byId.get("vercel-agent-skills")?.includeSkills, [
    "vercel-composition-patterns",
    "vercel-react-best-practices",
    "vercel-react-native-skills",
    "vercel-react-view-transitions",
  ]);
  assert.equal(byId.get("impeccable")?.skillsRel, "plugin/skills");
  assert.deepEqual(byId.get("anthropics-skills")?.includeSkills, [
    "frontend-design",
    "webapp-testing",
    "mcp-builder",
    "skill-creator",
  ]);
  assert.equal(byId.get("playwright-cli")?.skillsRel, "skills");
  assert.deepEqual(byId.get("getsentry-skills")?.includeSkills, [
    "django-access-review",
    "django-perf-review",
    "gha-security-review",
    "secret-serialization",
    "security-model",
    "security-review",
    "skill-scanner",
  ]);
  assert.equal(byId.get("cloudflare-skills")?.skillsRel, "skills");
  assert.equal(byId.get("docker-skills")?.skillsRel, "skills");
});

test("indexerArgv fail-closes a required pack whose skills dir is absent", () => {
  // SUBSTITUTE_JUSTIFICATION
  // - substitute: temp repo root with a copied registry path and no checkout
  // - replaces: a real required submodule that is missing from disk
  // - necessity: cannot delete external/rev-skills from this checkout without breaking the real-pack eval
  // - real-option: a disposable clone without the submodule still needs a registry; this isolates the missing-dir branch
  // - proof-limit: proves argv omission + missingRequired, not install.mjs or a live index rebuild
  // - real-proof: npm run install:grimoire on a machine with all served pack submodules present
  const dir = mkdtempSync(join(tmpdir(), "grimoire-served-missing-"));
  try {
    const registry = loadRegistry(REPO);
    mkdirSync(join(dir, "external", "rev-skills", ".claude", "skills"), { recursive: true });
    writeFileSync(join(dir, "external", "rev-skills", ".claude", "skills", ".keep"), "");
    const packs = servedPacksFromRegistry(dir, registry);
    const result = indexerArgv(packs);
    assert.ok(result.missingRequired.some((p) => p.serviceId === "hack-skills"));
    assert.deepEqual(result.args.slice(0, 2), ["--pack", `rev-skills:${join(dir, "external", "rev-skills")}`]);
    assert.ok(result.args.includes(".claude/skills"));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("indexerArgv forwards include_skills, exclude_skills, and root '.' index_root", () => {
  const dir = mkdtempSync(join(tmpdir(), "grimoire-served-filters-"));
  try {
    mkdirSync(join(dir, "mcps", "grimoire", "skills"), { recursive: true });
    mkdirSync(join(dir, "external", "filtered", "skills"), { recursive: true });
    const packs = servedPacksFromRegistry(dir, {
      services: {
        "agent-surface-specialists": { kind: "source-pack", path: "mcps/grimoire", first_party: true, status: "required", served_by: ["grimoire"] },
        filtered: { kind: "source-pack", path: "external/filtered", index_root: ".", include_skills: ["a", "b"], exclude_skills: ["b"], served_by: ["grimoire"] },
      },
    });
    const { args, missingRequired } = indexerArgv(packs);
    assert.deepEqual(missingRequired, []);
    assert.deepEqual(args, [
      "--pack", `agent-surface-specialists:${join(dir, "mcps", "grimoire")}`,
      "--pack", `filtered:${join(dir, "external", "filtered")}`,
      "--skills-rel", ".",
      "--include-skills", "a,b",
      "--exclude-skills", "b",
    ]);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("localPrivatePacks discovers populated gitignored private-skills and skips empty dirs", () => {
  const dir = mkdtempSync(join(tmpdir(), "grimoire-private-pack-"));
  try {
    assert.deepEqual(localPrivatePacks(dir), []);
    const privateSkills = join(dir, "mcps", "grimoire", "private-skills");
    mkdirSync(privateSkills, { recursive: true });
    assert.deepEqual(localPrivatePacks(dir), [], "empty private-skills dir is ignored");
    mkdirSync(join(privateSkills, "demo-private"), { recursive: true });
    writeFileSync(
      join(privateSkills, "demo-private", "SKILL.md"),
      "---\nname: demo-private\ndescription: Demo private skill.\n---\nBody.\n",
    );
    const packs = localPrivatePacks(dir);
    assert.equal(packs.length, 1);
    assert.equal(packs[0]?.serviceId, "agent-surface-private");
    assert.equal(packs[0]?.skillsRel, "private-skills");
    assert.equal(packs[0]?.required, false);
    const { args, missingRequired } = indexerArgv(packs);
    assert.deepEqual(missingRequired, []);
    assert.deepEqual(args, [
      "--pack", `agent-surface-private:${join(dir, "mcps", "grimoire")}`,
      "--skills-rel", "private-skills",
    ]);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
