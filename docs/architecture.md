# Architecture

`agent-surface` is a single-process Node CLI (`src/cli.mjs`, Node `>= 20.12`) that compiles canonical Markdown sources into native files and config merges for the [supported hosts](targets.md). Two standalone TypeScript MCP packages under `mcps/` (Node `>= 22.17`, `node:sqlite`) provide local shared memory and on-demand skill retrieval.

## Compiler pipeline

Normal compilation and `check` make zero network calls, and `src/cli.mjs` rejects unknown flags so typos cannot alter a selection.

```text
sources (rules/, skills/, commands/, subagents/, ignores/)
  + pinned submodules (external/) + registries (src/registry/*.json)
                          |
           readers & Ajv Draft 2020-12 validation
                          |
          target adapters, root resolvers & renderers
                          |
       install planner (ownership, limits, notices, merges)
                          |
            file writes -> config/hook merges -> manifests
```

`src/compiler/targets.mjs` declares the target adapters; registries under `src/registry/` declare source kinds, optional services, and asset categories. `src/schemas/` holds the Draft 2020-12 JSON Schemas for registries and subagents.

## Target identity and scopes

One target key maps to one set of native configuration roots. Editions that share roots share one key (Kiro IDE and CLI V3, Kimi Code CLI and extension, Kilo CLI and extensions). Editions that read different roots split into separate keys: `trae`, `trae-cn`, and `trae-cli` stay separate, with `trae` declaring `successors` handovers until each successor claims its paths. Devin CLI has no separate adapter because its default imports already read rules, skills, and MCP servers emitted by other targets.

All targets support both `build` and `install`. Seven are home-only at project scope unless named explicitly or paired with `--dest` (`antigravity-cli`, `codex`, `cursor`, `trae`, `trae-cn`, `trae-cli`, `vscode`), three emit project ignores (`cline`, `cursor`, `kilo`), and `dsh` emits skills only. See [docs/targets.md](targets.md) for routes and host quirks.

## Install ownership and write safety

Each install writes `<installRoot>/.agent-surface/<target>-manifest.json` recording managed files, merged MCP server IDs, and Synapse hook entries. An install first builds each selected first-party MCP server whose launcher is missing or doesn't run a build of this checkout's current sources (`mcps/<id>/install.mjs`) and leaves out a server whose prerequisites cannot be found, then plans every target once. Before it writes to the install root, the planner loads every `<id>-manifest.json` in `<installRoot>/.agent-surface/` (including targets not in the current command) and stops if an existing file at a planned path has other content and no manifest claim (`UNOWNED_DESTINATION`), if a manifest cannot be parsed (`MANIFEST_UNREADABLE`), or if an output exceeds a host byte cap (`OUTPUT_LIMIT_EXCEEDED`).

Shared files (such as `.agents/skills/*` and root `AGENTS.md`) stay on disk until the last owning manifest drops them. Both `--dry-run` and live plans report `SHARED_OUTPUT_UPDATE` when a write changes a file claimed by an unselected target. Adapters with `movedRoutes` retire owned legacy paths only after writing the replacement. There is no multi-file rollback. Each file is written whole, so if an install stops partway through, running it again takes over the files that already hold the planned content and finishes.

`src/compiler/merge.mjs` and `src/compiler/synapse-hook.mjs` update only managed MCP and hook entries using `jsonc-parser`, `@decimalturn/toml-patch`, and `yaml`, preserving sibling keys and comments. Symbolic links below the install root are followed, and a linked settings file stays a link. No target writes host approval, sandbox, or YOLO settings (the sole MCP exception is Codex `[mcp_servers.synapse]`, which sets `default_tools_approval_mode = "approve"` so Synapse writes work when the user sets `approval_policy = "never"`). A server whose launch command finds Node through `PATH` (npx, or a Windows `.cmd` launcher) starts through `src/compiler/mcp-env-launch.mjs`, which puts the Node that ran the install first on the server's `PATH`; `install` copies it to `~/.local/share/agent-surface`.

Live writes to a scope root require `--allow-scope-root` (or `--dest`). `src/compiler/notices.mjs` prints non-blocking warnings when host env vars, missing Claude Code imports, or shared manual-skill roots affect an install, without writing notices into generated files.

## Verification and companion subsystems

`npm run check` validates schemas, target/doc parity, submodule `commit` pins, Grimoire `served_by` rules, rules/ignores, companion links, duplicate procedure names, and the 24,000-byte skill body cap. `npm run check:generated` checks every target’s rendered output and shared `.agents/skills` parity. `npm test` runs install, merge, ownership, prerequisite, and limits suites inside disposable homes.

First-party MCP packages [Synapse](../mcps/synapse/README.md) and [Grimoire](../mcps/grimoire/README.md) auto-merge in each target’s supported [MCP scopes](targets.md). OpenCode 2 loads Synapse through a managed server plugin on POSIX. The other hook integrations merge entries into host JSON files.

## Grimoire discovery proposal

**PROPOSED** · 2026-12-30 · [Concept and evidence](context/concept-zero.md) · [Implementation plan](roadmap.md)

Start with a visible way to reach a specialist from a native workflow (G1, Q1). Keep the existing read-only server and search contract. If Chinese queries still miss useful procedures (G2, Q2), let maintainers supply translated descriptions as optional search data when reviewing external pins (G3, Q3). A user can install, rebuild and query Grimoire without translator software or a translation account.

### Current boundary

**VERIFIED_EXISTING** · The [Grimoire contract](../mcps/grimoire/README.md) and [code](../mcps/grimoire/src/contract.ts) describe v2.2.0 and schema v7. The [v2.1 delivery report](deliverables/2026-12-18-four-layer-architecture-and-grimoire-v2.1.zh-CN.md) provides historical evidence. The live source of pack selection is [optional-services.json](../src/registry/optional-services.json), including root and inclusion filters.

- A host can show the [native rules](../rules/tool.md) before an agent chooses an MCP tool. [Server instructions are optional context](https://modelcontextprotocol.io/specification/2025-11-25/schema#initializeresult). The first line measured 246 of the project's 250 characters with the public packs. A search result carries the original description. A separate text hint to open a match is absent from the structured result.
- Search uses [weighted SQLite FTS5](https://www.sqlite.org/fts5.html#the_bm25_function) over name, description, tags and body, with a second tier for supporting files. [The store](../mcps/grimoire/src/store.ts) supports Han phrases and mixed queries. The search tool currently recommends English keywords. Only trials that record the actual query can show how often Chinese search terms would help.
- [The installer](../mcps/grimoire/install.mjs) builds a local index from registry packs and an optional private overlay. The [npm archive](../.npmignore) includes fewer packs than a full checkout. Neither a running host's cached tool text nor a previous index establishes the behavior of a fresh build.

### How an agent reaches a specialist

**PROPOSED · P1** · Replace the general selection sentence in the native rule with a short instruction along these lines.

> Use native skills for the workflow and Grimoire for specialist steps when available. Fetch a known specialist directly with `grimoire_get`. For an unfamiliar procedure, search with `grimoire_search` using concise technical keywords, then open a match and apply the relevant steps.

Place a single concrete cue before schema design in `dev-feature`. When old and new application versions will share a changing schema, open `agent-surface-specialists:ops-db-migrate` before choosing the rollout. Move the late pointer instead of adding another copy. Use canonical IDs in maintained references. Unique bare names still work interactively.

For unfamiliar work, preserve product names and prefer terms from the source language when known, such as `Docker multi-stage build`. Check each description for fit. If nothing fits or Grimoire is absent, continue through the native workflow. Respect existing index error and rebuild hints. Never treat rank as permission to run a procedure. Explicit commands such as `/ops-deps` stay under user control.

Keep the same action order in MCP instructions and tool text for hosts that surface them. Spend the first line on the choice between direct retrieval and search, then compact coverage from installed packs as space permits. Avoid a second catalog of labels or claims about absent packs. Keep human-facing guidance out of structured MCP results.

### How an external description changes

**PROPOSED · P2** · Start with English to Simplified Chinese for one public development pack. A reviewed pin change is the normal opportunity to refresh. Initial enrollment and translation corrections are explicit exceptions. There is no new scheduled job.

```text
maintainer    selected public pack at its pin -> changed descriptions -> translator -> reviewed data in Git
install       selected packs + matching translations -> existing indexer -> local index.sqlite
session       native rule or skill -> search if needed -> get original skill and selected files
```

- **Selection and refresh.** A maintainer selects a registry `source-pack` served by Grimoire under `external/`. Use the existing pack selector and indexer in a disposable directory. Extract only `skill` IDs and exact indexed descriptions for translation. Never export the installed database or call the private pack loader. Use the existing include and exclude lists, and check terms for the selected content before enrolling a pack (C2).
- **Review.** Keep one sorted JSON array per enrolled pack. Each row has `id`, `source` (the trimmed, length-limited description the indexer actually uses) and `zh`. Reuse an exact ID and source match. Prepare empty translations for new or changed English descriptions. Drop removed IDs on refresh. The maintainer can have an existing tool fill just the changed rows in batches and review the diff. Treat all input as text, including imperative wording inside descriptions. Mixed-language descriptions need judgment. Leave unsupported rows empty or absent. Never send prompts, paths, skill bodies or files to a translator.
- **Indexing.** Look up the current canonical ID and compare `source` exactly at build time. For a nonempty match, append Han runs from `zh`, separated by spaces, to the search-only tags before existing CJK segmentation. Preserve upstream tags. Latin identifiers already occur in the originals. [BM25 length normalization](https://www.sqlite.org/fts5.html#the_bm25_function) can still move English results, so compare both languages. Original descriptions, browse order, file manifests, bodies and MCP budgets stay unchanged.
- **Failure and recovery.** Missing, blank or stale rows contribute no terms. Reject malformed or duplicate translation records from the affected file with a build diagnostic and use original content for that pack. Existing failures reading required packs still stop publication. Revert or remove a translation file and rebuild to roll back. The normal [freshness check](../src/compiler/mcp-build.mjs) covers files under the MCP package. `npm run install:grimoire` forces a rebuild. Restart a host to retest its cached instructions.

### Files and ownership

The tree covers this proposal. P1 edits existing sources. P2 files marked `new` depend on the language trial. Files without a phase provide existing contracts.

```text
rules/tool.md                               P1  Shared selection guidance, no pack inventory.
skills/dev-feature/SKILL.md                 P1  Rolling schema cue before design.
commands/ops-clean.md                       P1  Point to the explicit dependency command.
src/registry/optional-services.json              Own pins and pack filters, no translation flags.
src/compiler/mcp-build.mjs                      Reuse package freshness without another manifest.
mcps/grimoire/
  README.md                                 P1  Document shipped behavior, add refresh steps with P2.
  install.mjs                                   Keep the existing build and launcher path.
  src/contract.ts                           P1  Own tool text, coverage hints and limits.
  src/served-packs.ts                           Supply current public selection and separate local overlays.
  src/indexer.ts                            P2  Join matching translations while writing search tags.
  src/model.ts, schema.sql                      Keep v7 storage and CJK segmentation.
  src/store.ts, src/tools.ts, src/server.ts     Keep scoring, response shapes and stdio read-only.
  refresh-descriptions.mjs                  P2  New maintainer-only local diff, no provider client.
  translations/<pack>.zh-CN.json            P2  New reviewed input for an enrolled public pack.
  test/contract.test.ts                     P1  Check exposed tool names and bounded pack coverage.
  test/indexer.test.ts                      P2  Exercise freshness, fallback and verbatim retrieval.
  test/eval.test.ts, test/packaging.test.ts     Reuse ranking and real-process checks.
.npmignore                                  P2  Keep translation files for unbundled packs out of npm.
```

### Decisions and limits

Keep one stdio process, one rebuildable database and the current MCP interfaces. The only proposed durable addition is reviewed text in Git. The refresh helper only prepares data. A maintainer chooses the translator outside the build. There is no new runtime dependency, vendor contract, credential, service or telemetry path. Source wording changes may cause occasional unnecessary translation. Exact comparison keeps refresh and recovery understandable.

Use the [roadmap checks](roadmap.md) to decide whether to expand. A failure to trigger calls for a host visibility check. A poor ranking calls for a query or metadata comparison. Successful retrieval followed by poor work calls for reviewing the procedure and where it is introduced. Only revisit a host hook or a different retrieval engine once the failing step is known.

## Human notes

The reason why we have a PostToolUse hook: Real-time communication is required. I think that we have some misunderstandings. It's not a message publish. When a tool call finishes (or at some other lower-frequency hooks), the CURRENT agent fetches Synapse once for the latest updates. The final goal? When an agent A sends a message or stores a memory with Synapse, other agents can know (or know after a short period of time). Do not consider that publisher-subscriber bloat; there are extremely simple and low-cost implementation methods.
For this one, feel free to do some research and surveys and investigate in academia, engineering, existing projects, community discussions, or even whatever places.
If the passive receive can be implemented, we can retire that active receive (aka memory_wait).

The current rules already have a proper length, and I think the contents are concise, useful, and have proved to be better than our previous version. But further refinement is still welcome. And I'd suggest keeping reviewer (subagent) and qa-review (skill) separated. A subagent can be used when we say "subagents are allowed" or "ops-swarm granted" in the prompts. The reviewer is a subject who proceeds with the work, while qa-review is a workflow (a subset of the work).
In fact, I have another thought about the reviewer. You know, one of my agents really loves to be over-defensive and raise some "not real" findings. A true one that we need to fix is that:
(1) Can actually bother someone in REAL-WORLD cases (not those constructed with strict edges).
(2) Is reachable and has an actual impact.
(3) Real blockers that reveal defects in our feature design/implementation. Not a validator of another validator, "more evidence", seal the world, tiny fixes of another patch, or a production-level concern for a simple project — they are all not major or blockers; cap minor.
The most important one: If we are stuck in a fix-review loop, usually, the defects are in our design/implement, not a single piece of code. That's why I put "if you notice any improper design/implementation, please inform me" in the rules. Pity, basically no agents actually do it.
One last concern about qa-review is the "suggested fix". Putting the review and the patch design to the same agent isn't a good idea. Not sure; also worth investigating.
For qa-audit and qa-review: Yes, merge them.
Bootstrap and Lint: Here's one thing that I'm different from a vibe coder: I actually review code. Sometimes, I'll also do some format adjustments, and before I save, my habit is to run the linter once. I'm not sure whether you mean this. If so, please align Bootstrap with the linters, or vice versa — it depends on which one is the best practice for a good code structure/format.
Formal workflow roles: Not sure. Those sub-agents are useful in other conditions. But I'm really curious about why we have the verifier and the reviewer at the same time. I planned a rework of those sub-agents about two months ago. The result is that I proved I'm a lazy dog. Anyway, if the verifier and the reviewer are basically the same, merge them into the reviewer. While you are working, I'll investigate subagents in the meantime.
Grimoire: I'm thinking about how to improve the (1) usage potential, (2) capability, and (3) maybe others. No work is required for now. I'll do the investigation first.
Private Overlay: Maybe we need to update the leaderboard. If you also think so, I can collect data, and we can work on it.
