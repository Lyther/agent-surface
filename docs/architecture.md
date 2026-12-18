# Architecture

`agent-surface` is a single-process Node compiler (`src/cli.mjs`, Node `>= 20.12`) that compiles one canonical source tree into native files and configuration merges for 24 implemented agent hosts. Two separate first-party MCP packages under `mcps/` (Node `>= 22.17`, `node:sqlite`) provide local shared memory and on-demand skill retrieval. An isolated Python evaluation lab (`evals/`) validates rule and skill impact outside the compiler runtime.

## Four-layer prompt and retrieval model

Context budget is partitioned into four layers so startup prompts stay small while specialist procedures remain reachable:

| Layer | Source | Contents | Delivery contract |
|---|---|---|---|
| Layer 1 | `rules/*.md` | 8 always-on plain-Markdown rules (`code`, `core`, `git`, `hitl`, `repository`, `task`, `test`, `tool`; `~11 KB`, `2,708` approx tokens via `npm run check:rules`; zero glob/scoped rules) | Bundled instruction document or per-rule `agent-surface-<rule>` files on every rule-capable host |
| Layer 2 | `skills/*/SKILL.md` | 8 public `development` skills (`dev-feature`, `dev-fix`, `dev-refactor`, `dev-spec`, `lint-kernel`, `qa-review`, `qa-trace`, `verify-test`) + 2 optional gitignored `--category private` overlays (`ops-server`, `ops-swarm`) | Model-invocable Agent Skills; general baseline emits 0 Layer 2 skills |
| Layer 3 | `commands/` | 13 committed explicit-only manual workflows (`1` baseline `ops-docs` + `12` `development`: `arch-*`, `boot-*`, `ops-*`, `ship-*`) | Directory-form explicit Agent Skills on all 23 command-capable hosts (`disable-model-invocation: true`, Codex `agents/openai.yaml` `allow_implicit_invocation: false`, Kimi Code `type: flow` + `disableModelInvocation: true`) |
| Layer 4 | `mcps/grimoire/` + `external/` | Grimoire `v2.1.0` (schema `v5`, 2 read-only tools: `grimoire_search`, `grimoire_get`) indexing 13 `source-pack`s (`agent-surface-specialists` with 27 first-party skills + 12 external submodules) | On-demand retrieval over stdio MCP; never emitted into startup skill directories |

Subagents live in `subagents/*.md` as 6 `development` roles (`explorer`, `researcher`, `reviewer`, `specifier`, `verifier`, `worker`). `exclude_targets` omits `explorer` and `worker` on `droid`, so Droid receives 4 roles while the other 17 subagent hosts receive 6. Generated subagents inherit session tools, model, and permissions everywhere except Kiro, which sets `tools: ["*"]`, an allow-all capability rule, and `skill://` resources.

## Compiler pipeline

`node src/cli.mjs <command>` runs short-lived commands (`inventory`, `commands`, `skills`, `check`, `build`, `install`, `workflow`) with zero network calls during normal compilation or `check`. `COMMAND_FLAGS` in `src/cli.mjs` rejects unknown flags so typos cannot silently alter a selection.

```text
canonical sources (rules/, skills/, commands/, subagents/, ignores/)
  + pinned submodules (external/) + registries (src/registry/*.json)
                          |
          source readers & Ajv schema validation
                          |
       target adapters, root resolvers & renderers
                          |
     install planner (ownership, limits, notices, merges)
                          |
  pending manifests -> managed file writes -> config/hook merges -> final manifests
```

### Module ownership (`src/compiler/`)

All 28 compiler modules stay inside explicit boundaries:

| Module | Responsibility |
|---|---|
| `skills.mjs` | Parse `skills/*/SKILL.md`, UTF-8 companions, local private overlays, and `mcps/grimoire/skills/` packs |
| `commands.mjs` | Parse `commands/*.md` and `commands/*/SKILL.md` frontmatter, phases, and aliases |
| `rules.mjs` | Load the 8 plain-Markdown always-on rules under `rules/` |
| `source-primitives.mjs` | Parse and validate `ignores/default.ignore` and `subagents/*.md` (`subagentTargets` allowlist, `exclude_targets`) |
| `postprocess.mjs` | Normalize external pack text and rewrite cross-command references |
| `fs-tree.mjs`, `io.mjs` | Bounded source traversal and filesystem read helpers |
| `registry.mjs` | Single cached reader for all 8 `src/registry/*.json` files |
| `check.mjs` | Schema checks, registry/producer parity, `checkExternalServicePins`, `checkServedBy`, 24,000-byte skill body cap, `checkGenerated` |
| `notices.mjs` | Load stored target notices and compute the 5 planner-derived operator notices |
| `util.mjs`, `proc.mjs` | Strict CLI flag validation, path safety, hashing, and git submodule/gitlink probes |
| `targets.mjs` | All 24 adapter definitions, producers, MCP config descriptors, `movedRoutes`, and `successors` handovers |
| `roots.mjs` | Pure per-OS user/project install root resolvers and home-only scope markers |
| `documents.mjs` | Resolve OS Documents folder (`MyDocuments` on Windows, `xdg-user-dir DOCUMENTS` on Linux) for Cline pre-SDK rules |
| `render.mjs`, `format.mjs` | Native host serializers, YAML/TOML scalar escapers, and approximate token counting |
| `install.mjs` | Selection resolution, ownership preflight, stale cleanup, pending/final manifest writes, and `build`/`install` orchestration |
| `merge.mjs`, `jsonc.mjs` | Format-aware non-destructive merges for JSON, JSONC (`jsonc-parser`), TOML (`@decimalturn/toml-patch`), and YAML (`yaml`) |
| `synapse-hook.mjs` | Merge and prune the Synapse `PostToolUse` hook entry on Claude Code, Codex, and Droid |
| `credentials.mjs`, `mcp-env-launch.mjs` | Read operator env files into child MCP environments without writing secrets into host configs |
| `provision.mjs`, `provision-exec.mjs` | Detect prerequisites (`node`, browsers, `uv`, CLIs) and run authorized `-y` install recipes |
| `mcp-build.mjs`, `mcp-shims.mjs` | Auto-build/link first-party MCP binaries and write POSIX `#!/bin/sh` or Windows `.cmd` shims |
| `workflow.mjs` | Drive `.agent-surface/workflows/<run_id>/` (`init`, `doctor`, `apply`, `close`) |

### Registries and schemas

- **`src/registry/` (8 files)**: `targets.json` (24 `in_scope`, 4 `planned`, 6 `out_of_scope`), `target-capabilities.json` (surfaces, paths, and stored notices), `source-kinds.json`, `artifacts.json`, `optional-services.json` (10 MCP services, 13 Grimoire `source-pack`s, 3 native `skill-pack`s), and 3 asset categories (`development-assets.json`, `cybersecurity-assets.json`, `private-secret.json`).
- **`src/schemas/` (16 files)**: JSON Schemas (Draft 2020-12 via Ajv) for all registries, subagent frontmatter (`subagent.schema.json`), and the 9 durable workflow artifacts (`workflow.*.schema.json`).

## Target identity, ownership, and migration

### Target identity and scope boundaries

A target key represents one set of native configuration roots. Products or editions reading the same roots share one key: Kiro IDE and CLI V3 share `~/.kiro`, Kimi Code CLI and its IDE extension share `KIMI_CODE_HOME`, and Kilo CLI and extensions share `~/.config/kilo` and `~/.kilo`. Products reading distinct roots split into separate keys:

- **Trae three-way split**: `trae` (international IDE: `~/.trae`, `~/.trae-cn/agents`, and per-OS `Trae` user-data MCP), `trae-cn` (CN IDE: `~/.trae-cn` and `Trae CN` user-data MCP), and `trae-cli` (Trae CLI 2.0: `~/.trae/traecli.toml`, `~/.trae/agents`, `~/.trae/rules`, and shared `~/.trae/skills`). `trae` declares `successors` handover routes so it keeps former CN/CLI paths and server IDs claimed and untouched until each successor's manifest claims them.
- **Why Devin has no separate target**: Devin CLI's default imports already list the rules, skills, and MCP servers written by the other targets under `--target all`. Adding a `devin` adapter would duplicate every skill and server unless operator imports were disabled.

All 24 implemented targets set `build_supported: true` and `install_supported: true` (`0` `buildOnly` targets). Twenty-three accept commands and MCP merges; `dsh` emits skills only; `cline`, `cursor`, and `kilo` emit project ignores; 7 targets are home-only at project scope unless named explicitly or paired with `--dest` (`antigravity-cli`, `codex`, `cursor`, `trae`, `trae-cn`, `trae-cli`, `vscode`).

Retired targets (`antigravity`, `codex-plugin`, `gemini-cli`, `vscodium`, `windsurf`, `openhands`) cannot be selected and receive no automatic cleanup. Leftover manifests in `~/.agent-surface/` keep their recorded claims active until removed manually.

### Category selection grammar

- Omitting `--category` runs the general baseline sync and prunes previously managed opt-in files and config entries.
- Output selectors (`commands`, `skills`, `rules`, `instructions`, `subagents`, `ignores`, `plugins`, `external`, `mcps`) and asset categories (`development`, `cybersecurity`, `private`) cannot be mixed in one command.
- `--category everything` performs a single full pass (general baseline + `external` + all 3 asset categories + first-party and categorized MCPs, excluding explicit-only optional services). It must stand alone and rejects `--service`; `--category all` is retired.
- Because `--category everything` avoids intermediate pruning, merges preserve unmanaged operator fields on existing entries (such as Codex `enabled = false` or `startup_timeout_sec`) while resetting renderer-owned keys (such as Kilo/OpenCode `enabled` and Goose `enabled`/`timeout`).
- `--service <id>` overrides MCP selection additively without uninstalling unselected services.
- `--no-mcps` renders non-MCP files into `--dest` only, skipping MCP configs, hooks, launchers, and provisioning, and rejects `--service` and `--category mcps`.

### Manifest ownership and write safety

Every install stores target ownership in `<installRoot>/.agent-surface/<target>-manifest.json`, tracking managed file paths, config server IDs, and Synapse hook entries. Planning validates the full filtered selection before touching disk or provisioning dependencies:

1. **Root-wide claims**: the planner reads every `<id>-manifest.json` directly inside `<installRoot>/.agent-surface/`, including manifests from retired or non-participating targets.
2. **Blocking diagnostics**:
   - `UNOWNED_DESTINATION`: an existing file at a planned output path has no manifest claim (including byte-identical files). The installer refuses to overwrite or adopt it; move or remove it and rerun.
   - `MANIFEST_UNREADABLE`: `.agent-surface/` cannot be listed or searched, or a manifest fails parsing or lacks a `managed` array.
   - `OUTPUT_LIMIT_EXCEEDED`: a selected rendered file exceeds a host's documented byte cap.
3. **Co-owner regeneration and retention**: shared files (such as `.agents/skills/*` and the target-neutral project `AGENTS.md`) regenerate for the requested selection. On stale cleanup, a path or config server ID stays on disk while any non-participating manifest or any participating target's next manifest still claims it; joint removals drop the asset once zero claims remain.
4. **`movedRoutes` retirement**: adapters with relocated logical documents (`codex`, `pool`, `kimi-code`, `qwen-code`, `copilot`, `vscode`, `zed`) declare old-to-new routes. Any selection writing the new route retires the owned old route after the replacement succeeds; other selections leave it intact.
5. **Pending-union write safety**: before the first write, removal, or merge, every participating target atomically writes a pending manifest containing the union of its previous and next managed files, config entries, and hook entries. The installer has no multi-file filesystem transaction or rollback; if a late I/O error interrupts apply, every planned path remains claimed so rerunning the same install completes cleanly.
6. **Non-destructive config and hook merges**: `merge.mjs` and `synapse-hook.mjs` update only managed MCP server entries and Synapse `PostToolUse` hook entries using `jsonc-parser`, `@decimalturn/toml-patch`, and `yaml`, preserving unknown sibling keys and comments. No target writes host approval, sandbox, or YOLO permission modes; the sole MCP exception is Codex `[mcp_servers.synapse]`, which sets `default_tools_approval_mode = "approve"` so Synapse writes succeed when the user chooses `approval_policy = "never"`.

### Plan notices

`src/compiler/notices.mjs` emits non-blocking operator notices during `build` and `install` previews and before live writes. Notices never enter generated native files.

- **Stored notices** (`src/registry/target-capabilities.json`): currently `DSH_REQUALIFY_AFTER_SECURITY_UPDATE` on `dsh`.
- **Derived notices** (computed from selected writes, config merges, install root, and process env):
  - `SHARED_SKILL_ROOT_MANUAL_UNQUALIFIED`: manual-only (`disable-model-invocation: true`) skills planned under `.agents/skills/` outside the home directory.
  - `GOOSE_XDG_CONFIG_HOME_SET`: `XDG_CONFIG_HOME` resolves away from the `.config/goose/config.yaml` route being merged.
  - `OPENCODE_XDG_CONFIG_HOME_SET`: `XDG_CONFIG_HOME` resolves away from the `.config/opencode` user root being written.
  - `OPENCODE_CONFIG_DIR_SET`: `OPENCODE_CONFIG_DIR` resolves away from the `.config/opencode` user root being written.
  - `CLAUDE_RULES_IMPORT_MISSING`: `.claude/agent-surface/rules.md` is planned while neither `.claude/CLAUDE.md` nor `CLAUDE.md` imports it.

## First-party MCP integration boundaries

`synapse` and `grimoire` are standalone TypeScript packages under `mcps/` requiring Node `>= 22.17`. Both run locally over stdio with zero secrets and auto-merge into all 23 MCP-capable hosts; `install` builds and links missing `~/.local/bin` launchers automatically before merging configs.

- **Synapse** ([mcps/synapse/architecture.md](../mcps/synapse/architecture.md)): per-project and global SQLite WAL stores under `~/.synapse`, 7 memory/lock tools, and `PostToolUse` context delivery (`synapse-hook`) on Claude Code, Codex, and Droid.
- **Grimoire** ([mcps/grimoire/architecture.md](../mcps/grimoire/architecture.md)): read-only FTS5 SQLite index (`~/.grimoire/index.sqlite`, schema `v5`) with 2 tools (`grimoire_search`, `grimoire_get`) over `agent-surface-specialists` and 12 external `source-pack` submodules.

Across `optional-services.json`, 10 MCP services are registered: 2 first-party defaults (`synapse`, `grimoire`), 1 `development` (`chrome-devtools`), 2 `cybersecurity` (`fenjing`, `openosint`), and 5 explicit `--category mcps --service <id>` entries (`playwright`, `firefox-devtools`, `rea`, `ida-pro-mcp`, `pentest-ai`). Credentials for secret-bearing optional MCPs stay in operator env files loaded at child launch by `mcp-env-launch.mjs`, never inside generated host configs or manifests.

## Validation and verification boundaries

- **`npm run check`** validates all registry/workflow schemas, producer-to-registry `renders` parity, submodule pins (`checkExternalServicePins`), Grimoire `served_by` invariants, rule and ignore checks, companion file references, duplicate procedure names across `skills/`/`commands/`/`mcps/grimoire/skills/`, and the `24,000`-byte `SKILL.md` body cap; **`npm run check:generated`** validates every target's rendered outputs and shared `.agents/skills` byte agreement across targets.
- **`npm test`** runs integration suites under `tests/suites/` against disposable homes and worktrees, covering build output, ownership conflicts, config merges, OS routes, notices, limits, provisioning, and workflow ledger operations. Opt-in networked suites (`live-first-party.test.mjs`, `live-rea.test.mjs`, `live-launch.test.mjs`, `live-provision.test.mjs`) stay gated behind environment flags.
- **Outside compiler proof**: generated files establish distribution only; host login state, GUI extension discovery, and runtime enforcement of `disable-model-invocation` require separate native runs recorded in each adapter README under `docs/adapters/`.

## Durable workflow ledger

`src/compiler/workflow.mjs` manages optional orchestrated runs under `.agent-surface/workflows/<run_id>/`:

- `workflow init --run <run_id>` creates `run.json` bound to `HEAD`, an empty `events.ndjson`, and `.agent-surface/workflows/current.json` (one active run per checkout).
- `workflow apply --role <role> --run <run_id> --artifact <path>` validates role artifacts against `src/schemas/workflow.*.schema.json`, advances task state in `run.json`, and appends a hash-chained event to `events.ndjson`.
- `workflow doctor --run <run_id>` checks schema validity, task-state coherence, and chain integrity.
- `workflow close --run <run_id> --state closed|quarantined|aborted` seals the run and prevents further applies.

Ordinary single-owner work never creates a ledger; playbooks (`workflow-orchestrator`, `workflow-boss`, `workflow-doctor`, `workflow-runtime`, and role specs) live in Grimoire (`mcps/grimoire/skills/`).

## Evaluation lab boundary

`evals/` is a separate `uv`-managed Python project. Neither `src/` nor `mcps/` imports from `evals/`. The lab invokes the production CLI (`node src/cli.mjs install ... --no-mcps`) against hard-linked source copies to pack reproducible arm tarballs, extracts them into disposable Docker containers running pinned host CLIs, and grades world state and host-recorded skill loads per [docs/contracts/skill-evaluation.md](contracts/skill-evaluation.md).
