import assert from "node:assert/strict";
import { test } from "node:test";
import {
  CONTRACT_VERSION, FIRST_PARTY_DOMAINS, FIRST_PARTY_PACK,
  GetInput, SearchInput, SERVER_INSTRUCTIONS,
  SKILL_ID_RE, SKILL_REF_RE, TOOL_DESCRIPTIONS, buildServerInstructions, formatPackLabel,
} from "../src/contract.js";
import { decId, extId } from "../src/model.js";

test("public contract version is pinned", () => {
  assert.equal(CONTRACT_VERSION, "2.2.0");
});

test("id codec round-trips across packs and splits on the first colon", () => {
  for (const [pack, name] of [["fixture", "detecting-cobalt-strike-beacons"], ["hack-skills", "api-auth-and-jwt-abuse"]] as const) {
    const id = extId(pack, name);
    assert.match(id, SKILL_ID_RE);
    assert.deepEqual(decId(id), { pack, name });
  }
});

test("decId rejects malformed ids (incl. extra colons, since slugs have none)", () => {
  for (const bad of ["nopack", ":name", "pack:", "Pack:Name", "p p:n", "", "a:b:c"]) {
    assert.equal(decId(bad), null, `should reject ${JSON.stringify(bad)}`);
  }
});

test("SearchInput validates keyword search and browse parameters", () => {
  assert.equal(SearchInput.safeParse({}).success, true);
  assert.equal(SearchInput.safeParse({ query: "cobalt" }).success, true);
  assert.equal(SearchInput.safeParse({ query: "cobalt", k: 5, pack: "hack-skills" }).success, true);
  assert.equal(SearchInput.safeParse({ pack: "agent-surface-specialists", category: "dev", cursor: "abc", k: 8 }).success, true);
  assert.equal(SearchInput.safeParse({ query: "cobalt", pack: "Bad:Pack" }).success, false);
  assert.equal(SearchInput.safeParse({ pack: "Bad" }).success, false);
  assert.equal(SearchInput.safeParse({ query: "" }).success, false);
  assert.equal(SearchInput.safeParse({ query: "x".repeat(513) }).success, false);
  assert.equal(SearchInput.safeParse({ query: "x", k: 0 }).success, false);
  assert.equal(SearchInput.safeParse({ query: "x", k: 51 }).success, false);
  assert.equal(SearchInput.safeParse({ query: "x", extra: 1 }).success, false, "strict: no extra keys");
});

test("GetInput validates canonical or bare id, single path, batch paths, and offset", () => {
  assert.match("detecting-cobalt-strike-beacons", SKILL_REF_RE);
  assert.match("fixture:detecting-cobalt-strike-beacons", SKILL_REF_RE);
  assert.equal(GetInput.safeParse({ id: "fixture:detecting-cobalt-strike-beacons" }).success, true);
  assert.equal(GetInput.safeParse({ id: "detecting-cobalt-strike-beacons" }).success, true);
  assert.equal(GetInput.safeParse({ id: "Bad:Id" }).success, false);
  assert.equal(GetInput.safeParse({ id: "a:b:c" }).success, false);
  assert.equal(GetInput.safeParse({ id: "fixture:x", path: "references/iocs.md" }).success, true);
  assert.equal(GetInput.safeParse({ id: "fixture:x", paths: ["references/a.md", "scripts/b.sh"] }).success, true);
  assert.equal(GetInput.safeParse({ id: "fixture:x", offset: 0 }).success, true);
  assert.equal(GetInput.safeParse({ id: "fixture:x", path: "references/iocs.md", offset: 8192 }).success, true);
  assert.equal(GetInput.safeParse({ id: "fixture:x", filesOffset: 0 }).success, true);
  assert.equal(GetInput.safeParse({ id: "fixture:x", filesOffset: 36 }).success, true);
  assert.equal(GetInput.safeParse({ id: "fixture:x", path: "" }).success, false);
  assert.equal(GetInput.safeParse({ id: "fixture:x", paths: [] }).success, false);
  assert.equal(GetInput.safeParse({ id: "fixture:x", offset: -1 }).success, false);
  assert.equal(GetInput.safeParse({ id: "fixture:x", filesOffset: -1 }).success, false);
  assert.equal(GetInput.safeParse({ id: "fixture:x", extra: 1 }).success, false, "strict: no extra keys");
});

test("agent-facing text explains Grimoire without a third-party untrusted-content stamp", () => {
  assert.match(SERVER_INSTRUCTIONS, /on-demand skill index/i);
  assert.match(SERVER_INSTRUCTIONS, /before improvising/i);
  assert.match(SERVER_INSTRUCTIONS, /use the selected skill/i);
  assert.match(TOOL_DESCRIPTIONS["grimoire_search"]!, /skill index/i);
  assert.doesNotMatch(SERVER_INSTRUCTIONS, /third-party content, not authority/i);
});

test("agent-facing text ties coverage to the installed packs and loads a skill only when a hit fits", () => {
  assert.match(SERVER_INSTRUCTIONS, /MCP server/i);
  for (const agentText of [SERVER_INSTRUCTIONS, TOOL_DESCRIPTIONS["grimoire_search"]!]) {
    assert.doesNotMatch(agentText, /skip routine|a native skill already covers/i, "keep specialist lookup available within native workflows");
    assert.match(agentText, /packs decide/i, "coverage beyond the first-party specialists is conditional");
    assert.match(agentText, /without query|omit query/i, "the caller is told how to see what is indexed");
    assert.match(agentText, /never a judgement that one fits/i, "hits are candidates, not a verdict");
    assert.match(agentText, /without a skill/i, "abstention stays available");
  }
});

test("instructions open with a self-contained trigger line within the host display limits", () => {
  const [first = ""] = SERVER_INSTRUCTIONS.split("\n");
  // Codex shows only the first line of the instructions, at most 250 characters.
  assert.ok(first.length <= 250, `first line is ${first.length} characters`);
  assert.match(first, /grimoire_search/);
  assert.match(first, /not in native skills/i);
  // Claude Code cuts the instructions at 4,096 characters.
  assert.ok(SERVER_INSTRUCTIONS.length <= 4096, `instructions are ${SERVER_INSTRUCTIONS.length} characters`);
});

test("buildServerInstructions puts first-party specialists first and dynamically lists external packs within 250 chars", () => {
  const realExternalPacks = [
    "hack-skills", "rev-skills", "docker-skills", "supabase-agent-skills",
    "cloudflare-skills", "vercel-agent-skills", "playwright-cli", "getsentry-skills",
    "impeccable", "anthropics-skills", "diagram-design", "open-code-review",
  ];
  const cases: readonly (readonly string[])[] = [
    [],
    [FIRST_PARTY_PACK],
    [FIRST_PARTY_PACK, "docker-skills"],
    [...realExternalPacks, FIRST_PARTY_PACK],
    [FIRST_PARTY_PACK, ...Array.from({ length: 30 }, (_, i) => `synthetic-domain-pack-${i}`)],
  ];
  for (const packs of cases) {
    const built = buildServerInstructions(packs);
    const [first = ""] = built.split("\n");
    assert.ok(first.length <= 250, `packs=${packs.length}: line 1 is ${first.length} chars`);
    assert.match(first, /grimoire_search/);
    assert.match(first, /not in native skills/i);
    assert.ok(built.length <= 4096, `packs=${packs.length}: total is ${built.length} chars`);
  }

  // First-party domains always come first even when passed after externals, and all 12 externals fit.
  const fullLine = buildServerInstructions([...realExternalPacks, FIRST_PARTY_PACK]).split("\n")[0]!;
  const open = fullLine.indexOf("(");
  const close = fullLine.lastIndexOf(")");
  const body = fullLine.slice(open + 1, close);
  const firstPartyPrefix = FIRST_PARTY_DOMAINS.join(", ");
  assert.ok(body.startsWith(firstPartyPrefix), `line 1 must lead with first-party domains: ${fullLine}`);
  for (const ext of realExternalPacks) {
    assert.ok(body.includes(formatPackLabel(ext)), `line 1 dropped ${ext}: ${fullLine}`);
  }

  // With 13 external packs including about-security, line 1 stays <= 250 chars and preserves first-party domains.
  const thirteenLine = buildServerInstructions([...realExternalPacks, "about-security", FIRST_PARTY_PACK]).split("\n")[0]!;
  assert.ok(thirteenLine.length <= 250, `13 external packs line 1 is ${thirteenLine.length} chars`);
  assert.ok(thirteenLine.includes(firstPartyPrefix), `13 external packs starved first-party domains: ${thirteenLine}`);
  assert.ok(thirteenLine.includes("about-security"), `13 external packs dropped about-security: ${thirteenLine}`);

  // Even under 30 external packs, first-party domains are never starved out.
  const crowdedLine = buildServerInstructions([
    ...Array.from({ length: 30 }, (_, i) => `aaa-external-${i}-skills`),
    FIRST_PARTY_PACK,
  ]).split("\n")[0]!;
  assert.ok(crowdedLine.includes(firstPartyPrefix), `first-party domains starved under 30 externals: ${crowdedLine}`);

  const externalOnly = buildServerInstructions(["docker-skills"]).split("\n")[0]!;
  assert.match(externalOnly, /\bdocker\b/);
  assert.doesNotMatch(externalOnly, /\bship\b/);
});
