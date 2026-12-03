# Runtime Refresh Contract

Status: PROPOSED; RT1.1 METADATA AND NOTICES, RT2.0 DESTINATION OWNERSHIP, THE RT2.1 POOLSIDE ROUTE MIGRATION AND THE RT2.4 TRAE SPLIT IMPLEMENTED; CASCADE RETIRED; DEVIN GETS NO TARGET (RT0.2); OTHER SECTIONS NOT YET WIRED INTO THE COMPILER
Date: 2026-09-28; last revised 2026-10-08
Derived from: [concept](../context/concept-zero.md), [architecture](../architecture.md), [roadmap](../roadmap.md).

This contract is the normative home for selection, notice, ownership and migration rules in this batch. The other documents carry rationale and link here; when wording differs, this file wins.

## Applicability and Canonical Forms

Domain/data and interfaces are **REQUIRED**: JSON registries persist target facts, install manifests persist ownership, the CLI selects operations, and native files are consumed by other products. New database, HTTP API, event bus and account store are **NOT_APPLICABLE**. Existing JSON Schema, parsers and CLI remain the contract technology.

The optional `notices` extension is defined in `src/schemas/target-capabilities.schema.json` and stored in `src/registry/target-capabilities.json`; `npm run check` validates it through that schema and the notice checks in `check.mjs`. Native qualification results are recorded in each adapter README, not in the registry, because no command reads them. The internal plan-notice shape lives with its implementation in `src/compiler/notices.mjs`, not in generated host files. No second mutable registry is introduced.

Current owners remain:

- `src/registry/targets.json` / `src/schemas/targets.schema.json`: public target ID, implementation/selection state, build/install availability and render tokens.
- `src/registry/target-capabilities.json` / its existing schema: support, generation, scopes, evidence; the optional `notices` extend each existing record.
- `src/registry/*-assets.json`, `rules.mjs`, `targets.mjs`: domain membership and selected producers. No reclassification in this batch.
- `roots.mjs`, `render.mjs`, `targets.mjs`: actual paths and serialization. Metadata describes them but does not dynamically implement a path.
- `install.mjs`: transient plans, preflight, destination ownership, exact owned routes, writes/removals/config merges and manifests.

## Domain Model

### Target and Runtime Identity

A target key is a selector and manifest owner, not an editor brand. It has zero or more notices. A missing notice or native result means **unrecorded**, never active, safe, tested or unsupported by default.

The target `status` enum is `implemented | planned | deprecated`. `deprecated` is retained explicit compatibility, excluded from build/install `all`; it is not removal. Since 2026-11-24 `openhands` is `deprecated`. Availability booleans and actual adapters must agree; planned entries without an adapter cannot be selected. `all` exclusions must be listed in the plan/summary, not hidden. No old manifest is pruned merely because its target was excluded; a retired target's is ([Selection](#selection-and-compatibility)).

A target key covers one set of native roots. Products, editions or generations that read the same roots share a key: the Kiro IDE and CLI share `~/.kiro`, Kimi Code's CLI and editor extension share `KIMI_CODE_HOME`, and Kilo's CLI and editor extensions read the same files. Ones that read different roots get separate keys, each writing only the roots its product reads. Trae therefore splits into `trae` (the international IDE: `~/.trae`, the documented `~/.trae-cn/agents`, and the per-OS `Trae` user-data directory for MCP), `trae-cn` (the CN IDE: `~/.trae-cn` and the `Trae CN` user-data directory) and `trae-cli` (Trae CLI 2.0: `~/.trae/traecli.toml`, `~/.trae/agents`, `~/.trae/rules`, and the `~/.trae/skills` and `~/.trae/references/rules` roots it shares with the international IDE). Keys whose products share a path co-own it under [Migration](#migration-consistency-and-recovery) step 2, and the split hands the former key's paths to their successors under step 3.

### Notices

A notice is a source-backed fact with one stable `code`, `kind`, `surface`, `message`, `action`, `source_url`, `checked_at`, and optional `effective_on`. Kinds: `maintenance`, `retirement`, `security`, `compatibility`. Surface is `target` or an existing capability key. Code is unique within a target. `retirement` requires the announced date. Date parsing uses an ISO date, not a local-time destructive deadline. Keep one code before/after the date; derive wording, not a second stored lifecycle record.

Security notices describe documented advisories, not a machine-evaluated vulnerability verdict for an unknown installed build. Store no affected-range parser, moving channel cache, installed-package inventory or exploit payload. The runtime owner applies the source-linked release procedure in the research ledger before execution. Asset generation does not launch or clear a client.

One notice is derived by the planner from the selected outputs and the resolved install root instead of being stored per target, because its applicability belongs to the operation rather than the target. It uses the same `PlanNotice` shape and code uniqueness; no scope field is added:

- `SHARED_SKILL_ROOT_MANUAL_UNQUALIFIED` (`compatibility`, surface `skills`, source the [Antigravity skills documentation](https://antigravity.google/docs/skills)): the planned writes include a skill whose frontmatter sets `disable-model-invocation: true` under `.agents/skills/`, and the resolved install root is not the operator's home directory. Antigravity discovers that workspace root, documents only `name`/`description` skill frontmatter, and invokes skills autonomously, so the manual-only guarantee is unqualified there. The condition is the destination, not the `--scope` label: `--scope user --dest <workspace>` receives the notice; a home-root user install does not, and opening the home directory itself as an Antigravity workspace is outside this notice. Codex, VS Code, OpenHands and Zed emit such skills today; the predicate is output-based, not a target list.

**Plan warnings** describe this operation's own paths rather than an external fact, so they are not notices: they carry `code`, target, path and action, have no source URL or checked date, are listed once per path rather than deduplicated per target, and never change the exit status:

- `CO_DISCOVERED_MANUAL_SKILL` (proposed for `RT2.3`, only if `RT0.3` shows the hazard is real): a plan installs Antigravity into a workspace whose `.agents/skills` holds, or will hold, protected command skills that other targets write ([Antigravity](#antigravity)). It names the command, its path, every owning target, and whether the copy is installed or pending. Its action: keep manual-only command skills out of workspaces Antigravity opens, or accept that Antigravity may invoke them automatically there.

### Native Results

A native result is recorded in the target's adapter README: client and exact build, platform, scope, scenario, outcome and limits. A pass names evidence a reader can check; a blocked or untested case says why. Level matters: discovery does not prove a task, and a task does not prove tool restriction. Do not commit full prompts, private paths, auth/config dumps, transcripts or secrets. Cross-target shared documentation is not a pass for another client or platform.

## Interface Projection

| Boundary | Input / trigger | Output and behavior |
|---|---|---|
| Registry reader | Existing target key | Existing capabilities plus validated optional extensions; no network or process execution. |
| Plan presenter | Explicit selection, loaded notices and planner-derived notices | Internal `PlanNotice`: target, code, kind, surface, message, action, source URL, checked date, optional effective date. Excludes qualification transcripts and runtime state. |
| `build --dry-run` / `install --dry-run` | Each command's existing flags; build has target/dry-run, install additionally has scope/category/service selection | Render/plan plus selected notices and explicit exclusions. No mutation; invalid size, ownership or migration conflict returns nonzero. |
| `build` | Existing target selection | Validate all selected output before replacing dist; then write generated files. |
| `install` | Same flags, existing execution policy | Show notices before mutation; validate the complete selected operation before provisioning, credentials, writes, stale cleanup or config merges. Then existing apply semantics. |
| `doctor` | Existing diagnostic workflow; no new selector flag | May display the same curated notices; do not add unsafe client execution or turn this into a vulnerability scanner. |
| Native files | Canonical source + selected adapter | Only native schema fields/content, not the internal metadata record. No client updates, accounts, schedules or registration databases. |

Messages go through existing human presentation; diagnostics use stderr where the caller has machine-consumed stdout. No new public JSON mode, protocol or error envelope is required. Deduplicate by `(target, code)` per operation. Retirement notices are emitted when the target is selected even when only skills are selected, and name the affected surface. Other compatibility notices may be narrowed to selected surfaces. Warnings alone do not make an operation fail.

Blocking diagnostics retain the existing `blocked`/error path and nonzero exit. Stable diagnostic labels for the new blocking cases are `OUTPUT_LIMIT_EXCEEDED`, `OUTPUT_INCLUDE_UNRESOLVED`, `UNOWNED_DESTINATION`, `MANIFEST_UNREADABLE` and `WORKFLOW_SELECTOR_RETIRED`. A condition blocks when the operator can clear it without giving up another target they keep, by moving an unowned file, repairing a manifest or narrowing the selection; `OUTPUT_LIMIT_EXCEEDED`, `OUTPUT_INCLUDE_UNRESOLVED`, `UNOWNED_DESTINATION` and `MANIFEST_UNREADABLE` therefore block whenever they apply. The two output labels meet that criterion only because `build`, which renders the full user-scope output with every category, fails on an oversized or unresolvable canonical command before release, so an operator's `all` never meets a limit that only dropping Antigravity would clear. A condition that no selection of the affected target can satisfy, or that only dismantling another retained target's state clears, blocks only when that target is named explicitly or nothing else is left to install. Within `all` the plan instead lists the target as not applicable or excluded under the same label, naming how to clear it, and the rest proceeds. `WORKFLOW_SELECTOR_RETIRED` works this way ([Selection](#selection-and-compatibility)). `CO_DISCOVERED_MANUAL_SKILL` is a nonblocking plan warning, not a diagnostic. The existing same-run `also planned by` conflict keeps its current message. Include target, scope, relevant path/source and corrective action; do not print file contents. No shell execution is used to resolve those labels.

No authorization model changes: the selected operation remains governed by existing user/repo policy. A warning is not an extra consent prompt. A native manual trigger controls automatic instruction loading, not arbitrary filesystem access or OS confinement.

The new preflight checks output representability and destination ownership. They do not reverse the existing partial-MCP-install policy: a service with an unestablished prerequisite is still excluded while independently valid siblings remain eligible, with the existing nonzero summary behavior. Revalidate final launch/config output after provisioning resolution; do not bypass the new file/conflict checks on that rebuild path.

## Selection and Compatibility

- `--target` and its existing `--runtime` alias remain artifact selection. Do not advertise qualification IDs as runtime selectors.
- **Retired targets.** `gemini-cli`, `vscodium` and `windsurf` cannot be selected. A full user-scope install (`--target all --scope user`, with no `--category` other than `everything` and no `--service`) plans each as cleanup only: it removes the files its manifest owns, except paths another manifest claims, and the MCP entries it recorded on its declared routes. Other files and entries stay. Project-scope installs of a retired target are left alone.
- **Build availability.** `src/registry/targets.json` is the single source of build availability, and the build selector enforces `build_supported`; `check.mjs` allows an unbuildable adapter only when it is `deprecated`. A mixed explicit `all,<name>` remains invalid.
- `openhands` is deprecated since 2026-11-24: explicit selection, build and install keep byte-identical output, and `all` leaves it out with a visible line. No retired-target cleanup.
- `codex-plugin` remains build-only through its adapter flag. Excluding deprecated targets does not alter that distinction.
- Omitting `--category` is the general reset and standalone `--category everything` is the full profile; `--category all` is retired. Output-kind and domain categories remain distinct and non-mixable. `--service` remains a selection override, not an exact-state fleet allowlist.
- Antigravity commands projected as rules still have `sourceKind: commands`. With existing source-kind OR render-kind matching, both `--category commands` and `--category rules` select them. This deliberate observable change must be documented and tested. It does not imply canonical always-on rule delivery.
- Deprecated workflow output-kind selection must not delete old files simply because the new producer emits `rules`. After the successor release Antigravity renders nothing for the workflow output kind, so a selection naming only that kind lists Antigravity as not applicable with `WORKFLOW_SELECTOR_RETIRED`, naming the supported selector, and deletes nothing. It is refused only when Antigravity was named explicitly or no selected target has installable output: `--target antigravity --category commands-as-workflows` fails, while `--target all --category commands-as-workflows` still installs the targets that render workflows. Skills-only installs retain legacy files.
- `devin` stays unregistered ([Cascade and Devin](#cascade-compatibility-and-devin)); no runtime count increase or implicit installation occurs from this document.

## Exact Harness Dispositions

### Cascade Compatibility and Devin

`windsurf`: retired 2026-11-26. Devin Desktop removed the Cascade harness in 3.9.19 and no Cascade client is in use, so the target and its rule-size guard are gone; a full user-scope install removes what its manifest owns ([Selection](#selection-and-compatibility)).

`devin`: no target (decision 2026-10-08). `RT0.2` ran Devin CLI 3000.11.3 on macOS arm64 against a disposable profile, first with marker files in every documented root and then with an all-target agent-surface install, and read the CLI's own `rules list`, `skills list`, `mcp list` and `paths` output. No model call was made: the CLI was not signed in. With default settings it already lists what `all` writes:

- Rules: user `~/.config/devin/AGENTS.md`, `~/.devin/rules/*.md` and `~/.devin/global_rules.md`, plus imported `~/.claude/CLAUDE.md`, Cascade's `global_rules.md` and Cursor rule files; project `AGENTS.md`, `.devin/rules` (a `trigger: manual` rule stays manual), `.windsurf/rules` and `.cursor/rules`. `~/.config/devin/rules` is not read.
- Skills: `~/.config/devin/skills`, `~/.config/cognition/skills` and `~/.agents/skills`, plus the Claude, Cascade, Copilot and Cursor skill roots; project `.devin`, `.cognition`, `.agents` and `.windsurf` skills. A name found in several roots is listed once per source under a prefix: an all-target install lists `ops-nuke` as `/agents:ops-nuke`, `/claude:ops-nuke` and `/copilot:ops-nuke`, and no plain `/ops-nuke`. `disable-model-invocation: true` is honored as user-only.
- MCP: servers merge by name from Devin's own `mcp_config.json` and the imported Claude and Cascade files; Devin's own file wins.
- Cascade workflows are not read.

The `read_config_from` settings turn skill and MCP imports off but not rule imports: the all-target profile went from 293 listed skills, 290 of them prefixed, to 63 with no prefix (the 60 in `~/.agents/skills`, a project probe and two Devin built-ins), with the rules unchanged. A native target would therefore add another copy of every skill and server, and removing the copies would mean turning off imports the operator may rely on for their own Claude or Cursor setup, which this batch does not do. The prefixed duplicates are accepted. Reopen when an operator uses Devin daily and the duplicates get in the way, or when a signed-in run shows Devin failing to load what it lists. Devin Desktop's Local harness was not run.

### Antigravity

Keep `antigravity` and `antigravity-cli` distinct. The first successor release extends the former's shared IDE/2.0 customization contract only; it does not clone all CLI features or claim whole-product parity.

| Item | Contract |
|---|---|
| Skills | User base `~/.gemini`, relative `config/skills/<name>/...`. `--scope project --dest <workspace>` already writes the workspace `.agents/skills/<name>/...`, Antigravity's documented workspace skill root, without qualification; it also writes `antigravity/global_workflows/*.md` there, which is not a documented workspace workflow root. `RT0.3` qualifies the project root; the successor keeps the skills route and replaces those workflow files with project manual rules. |
| Manual commands | Native rule at user `config/rules/agent-surface-manual-<name>.md`, project `.agents/rules/agent-surface-manual-<name>.md`; YAML `trigger: manual`, description, full body. |
| Invocation | Explicit rule selection through `@`; do not print a `/name` workflow promise or depend on undocumented skill flags. Native proof is required per product. |
| Limit | 24,000 UTF-8 bytes after native include expansion. Generated command rules must not introduce includes to evade the limit. If existing content uses Antigravity's documented include syntax, resolve it accurately or block as `OUTPUT_INCLUDE_UNRESOLVED`; never count raw bytes alone. Only that documented form is an include: an `@` inside an email address is text. |
| Legacy | Preserve exact currently manifested and `src/registry/legacy-owned.json`-listed workflow paths on full and partial installs, including the former `antigravity/.agent-surface/antigravity-manifest.json`. Emit no new workflow after the qualified successor release. Before then, warn and retain current behavior without claiming the old path is current-qualified. |
| CLI | Plugin staging/registration, agents, rules and MCP remain its separate contract. No automatic registration or runtime-owned cache edits. |

Keep `commands-as-workflows` in capability history with `generation: not-generated` after the migration, and add a `commands` capability describing native manual rules. Generated tokens become `skills`, `rules`, `external`; do not add a new source kind or imply canonical always-on rules are now emitted.

Do not run `/migrate-workflows`: it enables autonomous skill use. Ordinary manual-rule prompts must not load the protected command; explicit selection must load it. These acceptance criteria apply to a clean profile, where Antigravity's own files are the only copies of the protected commands. In a co-installed workspace, whether Antigravity loads other targets' manual-only skill copies autonomously is recorded as `RT0.3` evidence and is not an `RT2.3` failure. Use a harmless bounded task, never a real release/destructive command merely to test invocation.

Workspace shared root: manual-only command skills from other targets in a workspace `.agents/skills` are visible to Antigravity without established support for their manual-only flag. The nonblocking `SHARED_SKILL_ROOT_MANUAL_UNQUALIFIED` notice from `RT1.1` covers every such write outside the home install root. Antigravity's own project route makes no such write: it puts only model-invocable skills in `.agents/skills` and writes its protected commands as workflows, which the retirement notice covers. The hazard is unqualified rather than demonstrated, so nothing more is built for it now. If `RT0.3` demonstrates that Antigravity invokes a `disable-model-invocation: true` skill autonomously, `RT2.3` decides between a `CO_DISCOVERED_MANUAL_SKILL` warning over the roots Antigravity co-discovers and moving manual command skills out of the shared root; a block would permanently refuse `--target all --scope project --category development`, where Antigravity and the manual-skill writers always share that root. A new manual rule's namespaced filename is not permission to change which semantic command a user invokes. Do not silently rewrite/delete/rename another target's files, drop any target from `all`, disable imports, or weaken the manual-only claim. Existing operator execution policy remains unchanged.

Legacy ownership applies even when no current manifest exists, and never adopts a file the registry does not list ([Migration](#migration-consistency-and-recovery) step 5).

### OpenHands and Other Mappings

OpenHands metadata names **V1 CLI (legacy; retained)**. No path, token, scope, source or MCP change is bundled with recommendation. Canvas/SDK require future independent targets/contracts, not an alias.

Poolside corrects personal output to the documented config-home `AGENTS.md`; project `AGENTS.md` keeps its path, and its header becomes target-neutral in `RT2.0`. Qualify default/XDG roots before claiming both; no guessed process environment. Zed Windows uses the native AppData root; Trae changes are edition-specific; Cline's per-editor MCP files are written only where the Cline extension is installed (operator decision, 2026-09-29), Devin Desktop included under the same guard (operator decision, 2026-09-30). Codex/VS Code/Cursor scope corrections narrow claims without deleting files or asserting new GUI proof.

## Migration Consistency and Recovery

This is a bounded set of checks and exact adapter transitions, not a generic migration engine. Declare exact old/new routes beside the affected adapters. Keep the existing manifest shape and `asset_category`; no new content hash, backup store, database or transaction log is introduced.

1. **Render, filter, validate.** Render, apply effective category and scope selection, then validate that selected output set. Current producers run eagerly; pure measurement may happen during rendering, but an unselected oversized output must not throw a blocking error there. Build selects its existing full user-scope output and validates before deleting dist; install validates after filtering and before provisioning, secret collection or filesystem changes.
2. **Destination ownership (every whole-file output, not only migrations).** A manifest records management ownership of a path; it does not reserve a separate per-target policy inside one physical file.
   - **Claim sources.** This target's previous manifest; its `src/registry/legacy-owned.json` entries; every other `<id>-manifest.json` file directly inside the same resolved install root's `.agent-surface/` directory; and the outputs recorded inside every legacy-listed nested manifest present in the install root, rebased to that manifest's own root and attributed to the target the registry lists it for (for example, Copilot's pre-`146d8e8` `…/Code/User/.agent-surface/copilot-manifest.json`). Retired and unknown target IDs still count as claims. Other files in that directory are not manifests, and manifests under other install roots are not consulted. A nested-manifest claim establishes ownership and cleanup retention only: it never authorizes removing the files it records, which stay in place when the nested manifest itself is cleaned up as a legacy path. A manifest that cannot be read or parsed, or one without a `managed` array, blocks the plan as `MANIFEST_UNREADABLE` instead of being treated as absent, as does a manifest directory that cannot be listed or searched; entries without a usable output (a safe relative path, checked before a nested root is joined), path or IDs are skipped.
   - **No claim.** An existing file at a planned output with no claim is `UNOWNED_DESTINATION`, byte-identical files included. An unowned path is never recorded in a manifest; the operator moves or removes it and reruns. A lost manifest therefore requires removing its files before reinstalling; no adoption flag is added in this batch.
   - **Identical bytes with a claim.** Skipped. The path becomes co-owned when the claim belongs to another owner.
   - **Differing bytes with a claim.** The requested selection regenerates the file; another owner's claim is not a veto.

   All targets that write the shared project `AGENTS.md` render the same target-neutral title and label, so co-selected targets plan identical bytes and a joint install or reset needs no winner. The existing same-run `also planned by` conflict still refuses genuinely differing planned bytes. Config merges keep their existing key-level contract and are outside this predicate.
3. **Cross-owner stale retention.** A stale managed path is retained, and reported as retained, while an owner outside the removal still claims it: a manifest not participating in this run, or a participating plan's next manifest. The removing target drops only its own claim; the file is deleted when no claim remains. Because participants are judged by their next manifests, two participants that both stop claiming a path both remove it; neither retains it for the other. A server ID on a config route follows the same rule: one this target no longer renders stays in the file, reported as kept, while another owner records it on the same route, and only this target's record of it ends.

   A key split from an earlier key declares which of its former paths and config routes each successor now owns. The former key keeps each such path and server ID claimed and untouched (no removal, pruning or merge) until the successor's own manifest in the install root claims that path or records that ID. A claimed path is then ordinary stale output for the former key, kept by this step while the successor holds it; a recorded server ID leaves the former key's record without being pruned, because the successor merges the same server there. A successor taking part in the same run counts by its next manifest, so a joint run releases in that run. A successor installed for another category takes over nothing. There is no adoption: the successor claims what it writes itself.
4. **Moved routes (Poolside, and Zed's Windows personal instructions, in this batch).** The adapter declares the old route beside the new one, and the two stay one logical document. Any selection that plans the new route retires the owned old route with it, after the write; others leave it in place and claimed. No byte comparison, content merge or retained copy.
5. **Legacy ownership.** Files listed in `src/registry/legacy-owned.json` count as the target's own previous outputs: a full install removes those it no longer writes, and a category or service install keeps them. A nested legacy manifest's paths stay claimed against other targets.
6. **Apply.** Before the run's first write, removal or config merge, write every participating plan's pending manifest, whose managed paths and config entries are the union of that plan's previous and next manifests, through the current atomic replacement; a path in both keeps its next entry, including its `asset_category`, and a config entry keeps the union of both entries' IDs. Writing all of them first keeps a path that one participant releases and another newly claims claimed at every point of the run. Apply the valid plan through existing machinery, then write the final next manifest the same way. Idempotency means a successful repeat changes neither content nor ownership.
7. **Late failure.** A late I/O failure can leave partial writes; the installer has no multi-file transaction. Return nonzero, name the failing target and error without file content, and do not claim rollback. The pending manifest claims every planned write and every planned removal recorded in either manifest; planned removals of legacy paths stay claimed through `src/registry/legacy-owned.json`. A rerun of the same selection therefore proceeds without manual deletion.

Deleting an entire profile, changing sign-ins, disabling imports, renaming another target's manifest or restoring an affected runtime version is outside these operations. No client downgrade is an asset rollback.

## Validation Ownership and Proof Gates

- Ajv owns structural types, required fields, enums and date/URI formats.
- `check.mjs` owns notice surface references, unique notice codes, renderer/token agreement and build-availability agreement.
- Pure roots/renderers own path/syntax and complete size measurement; the planner/build entry point applies blocking size checks only to the effective selected outputs. If the native character unit is undocumented, conservatively require both Unicode code-point and UTF-16 counts to fit and report both plus bytes; do not call this exact host emulation.
- Installer preflight owns real destination/ownership/conflict/selection/no-mutation checks. Use disposable real files and the actual planner/apply entry point. Network/mock runtime responses cannot qualify a native loader.
- Runtime qualification owns discovery, task behavior and policy enforcement. A recorded successful tool read and resulting artifact can prove a task; assistant narration cannot. A tool-list response does not prove a useful operation or restriction.

Required cases, testing consumed behavior rather than prose wording or editorial target counts:

- Selection: retired-target cleanup on a full user-scope install; OpenHands output unchanged apart from `RT2.0`'s neutral project `AGENTS.md` header; after the successor release, an explicit Antigravity workflow-only selection refused while `--target all --category commands-as-workflows` installs the other workflow renderers.
- Notices: before/after retirement notices; the shared-root notice for a relocated user-scope install and its absence for a home-root install.
- Limits: build/install invalid-output no-mutation; unselected oversized rules with a successful skills-only install; size boundary/non-ASCII/include cases.
- Ownership: unowned differing and identical destinations blocked with zero mutation and no manifest entry; own-manifest update; legacy nested-manifest claims; another owner's edited shared file regenerated by a rules-only install; two development co-owners each reset individually and jointly, then return to development, with no manifest edits; cross-owner stale retention until the last claim is released, including a same-run double removal; rerun after an interrupted apply; the unchanged same-run differing-bytes conflict; config merges unaffected.
- Migration: a moved route's old file retired with its replacement; a split key's handed-over paths and server IDs kept until the successor's manifest claims them, then released; partial category/repeat; Antigravity legacy-listed files and former manifest without a current manifest across full/repeat installs.
- Discovery: `--target all --scope project --category development` still installable; shared counterpart ownership; manual-only acceptance in a clean native profile, and a co-installed profile run that records whether other targets' copies load autonomously as evidence, not as a failure.
- Manifests: an unreadable or unparsable manifest, or a manifest directory that cannot be listed or searched, blocks as `MANIFEST_UNREADABLE`; nested-manifest claims never cause a removal; every participant's pending manifest exists before the run's first mutation.

No implementation, native readiness or deployment PASS is supplied by validating this contract. Unknown loader behavior remains a bounded `RT0.3` or `RT3.2` proof gate; its absence must not be papered over with a format substitute.
