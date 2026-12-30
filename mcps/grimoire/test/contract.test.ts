import assert from "node:assert/strict";
import { test } from "node:test";
import {
  CONTRACT_VERSION, FIRST_PARTY_DOMAINS, FIRST_PARTY_PACK, PRIVATE_PACK,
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

test("the first line gives both lookup paths before pack coverage", () => {
  for (const packs of [undefined, [], [FIRST_PARTY_PACK], ["docker-skills"]]) {
    const [first = ""] = buildServerInstructions(packs).split("\n");
    assert.match(first, /grimoire_get.*grimoire_search.*(?:grimoire_get|open)/i, "open a known ID directly or search then open");
    assert.match(first, /known|direct/i);
    assert.match(first, /English.*(?:keywords|terms)/i);
    assert.match(first, /fit|match|relevant/i);
  }
});

test("installed coverage keeps first-party priority and fits the host display limits", () => {
  const realExternalPacks = [
    "hack-skills", "rev-skills", "docker-skills", "supabase-agent-skills",
    "cloudflare-skills", "vercel-agent-skills", "playwright-cli", "getsentry-skills",
    "impeccable", "anthropics-skills", "diagram-design", "open-code-review",
  ];
  const packs = [...realExternalPacks, "about-security"];
  const cases: readonly (readonly string[])[] = [
    [],
    ["docker-skills"],
    [FIRST_PARTY_PACK],
    [FIRST_PARTY_PACK, "docker-skills"],
    [...packs, FIRST_PARTY_PACK],
    [FIRST_PARTY_PACK, ...Array.from({ length: 30 }, (_, i) => `synthetic-domain-pack-${i}`)],
  ];
  for (const packs of cases) {
    const built = buildServerInstructions(packs);
    const [first = ""] = built.split("\n");
    assert.ok(first.length <= 250, `first line is ${first.length} characters`);
    assert.ok(built.length <= 4096, `instructions are ${built.length} characters`);
    if (packs.includes(FIRST_PARTY_PACK)) {
      const topics = built.indexOf(FIRST_PARTY_DOMAINS.join(", "));
      assert.ok(topics >= 0);
    }
  }

  const full = buildServerInstructions([...packs, FIRST_PARTY_PACK]);
  let previous = -1;
  for (const label of [...FIRST_PARTY_DOMAINS, ...packs.sort().map(formatPackLabel)]) {
    const position = full.indexOf(label, previous + 1);
    assert.ok(position > previous, `Missing or out-of-order topic: ${label}`);
    previous = position;
  }
  const externalOnly = buildServerInstructions(["docker-skills", PRIVATE_PACK]);
  assert.ok(!externalOnly.includes(PRIVATE_PACK));
  assert.match(externalOnly, /\bdocker\b/);
  assert.doesNotMatch(externalOnly, /\b(?:ship|cloudflare|supabase)\b/);
});
