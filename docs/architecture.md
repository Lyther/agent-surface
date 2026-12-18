# Architecture

`agent-surface` is a single-process Node CLI (`src/cli.mjs`, Node `>= 20.12`) that compiles canonical Markdown sources into native files and config merges for 24 agent hosts. Two standalone TypeScript MCP packages under `mcps/` (Node `>= 22.17`, `node:sqlite`) provide local shared memory and on-demand skill retrieval. An isolated Python lab under `evals/` evaluates rule and skill behavior outside the compiler runtime.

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
  pending manifests -> file writes -> config/hook merges -> final manifests
```

`src/compiler/targets.mjs` declares the 24 target adapters; registries under `src/registry/` declare artifact/source kinds, optional services, and asset categories. `src/schemas/` holds the Draft 2020-12 JSON Schemas for registries, subagents, and workflow ledger artifacts.

## Target identity and scopes

One target key maps to one set of native configuration roots. Editions that share roots share one key (Kiro IDE and CLI V3, Kimi Code CLI and extension, Kilo CLI and extensions). Editions that read different roots split into separate keys: `trae`, `trae-cn`, and `trae-cli` stay separate, with `trae` declaring `successors` handovers until each successor claims its paths. Devin CLI has no separate adapter because its default imports already read rules, skills, and MCP servers emitted by other targets.

All 24 targets support both `build` and `install`. Seven are home-only at project scope unless named explicitly or paired with `--dest` (`antigravity-cli`, `codex`, `cursor`, `trae`, `trae-cn`, `trae-cli`, `vscode`), three emit project ignores (`cline`, `cursor`, `kilo`), and `dsh` emits skills only. See [docs/targets.md](targets.md) for routes and host quirks.

## Install ownership and write safety

Each install writes `<installRoot>/.agent-surface/<target>-manifest.json` recording managed files, merged MCP server IDs, and Synapse hook entries. Before touching disk or provisioning dependencies, the planner loads every `<id>-manifest.json` in `<installRoot>/.agent-surface/` (including targets not in the current command) and stops if an existing file at a planned path has no manifest claim (`UNOWNED_DESTINATION`, even if byte-identical), if a manifest cannot be parsed (`MANIFEST_UNREADABLE`), or if an output exceeds a host byte cap (`OUTPUT_LIMIT_EXCEEDED`).

Shared files (such as `.agents/skills/*` and root `AGENTS.md`) stay on disk until the last owning manifest drops them. Adapters with `movedRoutes` retire owned legacy paths only after writing the replacement. Before the first mutation, every participating target atomically writes a pending manifest containing the union of its old and new claims. There is no multi-file rollback; if an apply stops partway through, every touched path stays claimed so rerunning the same install finishes cleanly.

`src/compiler/merge.mjs` and `src/compiler/synapse-hook.mjs` update only managed MCP and hook entries using `jsonc-parser`, `@decimalturn/toml-patch`, and `yaml`, preserving sibling keys and comments. No target writes host approval, sandbox, or YOLO settings (the sole MCP exception is Codex `[mcp_servers.synapse]`, which sets `default_tools_approval_mode = "approve"` so Synapse writes work when the user sets `approval_policy = "never"`). Secret-bearing optional MCPs read operator env files at child launch via `src/compiler/mcp-env-launch.mjs`; secrets never enter generated host configs or manifests.

Live writes to a scope root require `--allow-scope-root` (or `--dest`). `src/compiler/notices.mjs` prints non-blocking warnings when host env vars, missing Claude Code imports, or shared manual-skill roots affect an install, without writing notices into generated files.

## Verification and companion subsystems

`npm run check` validates schemas, target/doc parity, submodule `commit` pins, Grimoire `served_by` rules, rules/ignores, companion links, duplicate procedure names, and the 24,000-byte skill body cap. `npm run check:generated` checks all 24 targets' rendered output and shared `.agents/skills` parity. `npm test` runs install, merge, ownership, provisioning, limits, and workflow suites inside disposable homes.

First-party MCP packages [Synapse](../mcps/synapse/README.md) and [Grimoire](../mcps/grimoire/README.md) auto-merge into all 23 MCP-capable targets.

For optional multi-workstream runs, `src/compiler/workflow.mjs` drives `.agent-surface/workflows/<run_id>/` via `workflow init|apply|doctor|close`, appending hash-chained events to `events.ndjson` and checking role artifacts against `src/schemas/workflow.*.schema.json`. Single-owner work never creates a ledger; role playbooks live in Grimoire (`mcps/grimoire/skills/`).

The evaluation lab in [evals/](../evals/README.md) is a standalone `uv`-managed Python project with no imports from `src/` or `mcps/`. It runs the real CLI with `--no-mcps` into reproducible arm tarballs and grades host CLI runs inside disposable Docker containers.
