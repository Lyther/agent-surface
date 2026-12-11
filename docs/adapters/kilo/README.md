# Kilo adapter

Canonical skills and explicit-only manual commands (`disable-model-invocation: true`) both use Kilo's native skill roots; rules and subagents retain their native surfaces.

Implemented target paths:

- user: `~/.kilo/skills/<name>/SKILL.md` (canonical skills, explicit-only manual commands, and reviewed external skill packs)
- user: `~/.config/kilo/agents/*.md`
- user: `~/.config/kilo/rules/agent-surface-<rule>.md` for each rule
- user merge: `~/.config/kilo/kilo.jsonc` `instructions += "~/.config/kilo/rules/agent-surface-<rule>.md"` for each rule and `mcp.{synapse,grimoire}` for first-party MCP
- project: `.kilo/skills/<name>/SKILL.md`
- project: `.kilo/agents/*.md`
- project: `.kilo/rules/agent-surface-<rule>.md` for each rule
- project merge: `kilo.jsonc` `instructions += ".kilo/rules/agent-surface-<rule>.md"` for each rule and `mcp.{synapse,grimoire}` for first-party MCP
- project: `.kilocodeignore` (rendered from `ignores/default.ignore`; user-scope installs skip it as non-applicable)
- custom: any reviewed `--dest` path

Explicit-only commands render as Skill directories with `disable-model-invocation: true` instead of `~/.config/kilo/commands/*.md`. Binary inspection of Kilo CLI 7.2.52 shows its `SKILL.md` parser keeps only `name` and `description` and ignores `disable-model-invocation: true` (and also scans `~/.claude/skills` and `~/.agents/skills` unless `KILO_DISABLE_EXTERNAL_SKILLS` is set), so manual-only enforcement is not currently active in Kilo. The extension Rules UI is backed by the `instructions` array in `kilo.jsonc`, so the installer merges an explicit ordered list of generated always-on rule files and preserves unrelated top-level config keys. Full installs disable sharing (`share: "disabled"`) and leave `permission` to the user. Category-only MCP or rule installs leave `share` untouched. Older generated `AGENTS.md` and `agent-surface.md` rule outputs are removed as stale managed files during full installs when the manifest proves they are safe to remove.

Kilo resolves a relative `instructions` entry against the project directory, even in the user config, and expands a leading `~/`. User entries therefore name the rules by home path. An install that selects rules drops the `./rules/<rule>.md` entries earlier versions wrote, registers the home path of each rule it selects, and keeps the operator's own entries. Qualified on Kilo CLI 7.8.8 (Linux x64, 2026-10-12) with one model turn per case:

- An entry `./rules/<probe>.md` in the user config loaded the project's `rules/<probe>.md`, never `~/.config/kilo/rules/<probe>.md`. With the entry removed, the project file did not load.
- An absolute entry loaded.
- A `~/.config/kilo/rules/<probe>.md` entry loaded from a project subdirectory.

Build/check previews include a generated `kilo.jsonc` so the `dist/kilo` tree is self-contained. Live installs merge `kilo.jsonc` instead of overwriting user config.

First-party MCP wiring (Synapse and Grimoire) is generated and safely merged into the top-level `mcp` map. External or secret-bearing MCPs remain opt-in. Canonical skills, explicit-only manual commands (`disable-model-invocation: true`), and reviewed external skill packs share Kilo's native skill root.

The current subagent batch emits `subagents/{explorer,researcher,reviewer,specifier,verifier,worker}.md` as Kilo `mode: subagent` markdown files. Runtime/model assignment is intentionally prompt-level or user-configured. `agent-surface` should not add provider-specific model keys to `kilo.jsonc` unless Kilo's current schema accepts them. For monitored workflow runs, prefer explicit launch prompts such as `kilo run --dir <repo> --model <provider/model> --agent code --format json` and instruct the Kilo worker to use Task-tool subagents only when the BOSS filescope marks the work as parallel-safe.

Grimoire `source-pack` entries (`served_by: ["grimoire"]`) are not emitted into Kilo skill roots by default and are served just-in-time over MCP instead.
