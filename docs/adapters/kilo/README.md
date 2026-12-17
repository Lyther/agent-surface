# Kilo

Native target for Kilo CLI and extension at user and project scopes (`--dest` relocates paths). See [docs/reference/targets.md](../../reference/targets.md) for category selection and shared MCP/external-pack rules.

## Outputs

- **Skills & explicit commands** (`disable-model-invocation: true`): `~/.kilo/skills/<name>/SKILL.md` (user), `.kilo/skills/<name>/SKILL.md` (project)
- **Subagents** (6 roles, `mode: subagent`): `~/.config/kilo/agents/<name>.md` (user), `.kilo/agents/<name>.md` (project)
- **Rules** (8 files): `~/.config/kilo/rules/agent-surface-<rule>.md` (user), `.kilo/rules/agent-surface-<rule>.md` (project)
- **Config merge**: `~/.config/kilo/kilo.jsonc` (user), `kilo.jsonc` (project). Merges rule paths into `instructions`, MCP servers into `mcp`, and `share: "disabled"` on full installs (category-only MCP or rule installs leave `share` unchanged; `permission` remains user-owned).
- **Project ignore**: `.kilocodeignore` (project only)

## Runtime notes

- Kilo resolves relative `instructions` paths against the project directory even when declared in `~/.config/kilo/kilo.jsonc`, and expands `~/`. User installs therefore register `~/.config/kilo/rules/agent-surface-<rule>.md` entries.
- Generated subagents omit `permission`, inheriting session permission rules; model selection stays user-configured or prompt-level.
- Kilo's `SKILL.md` parser ignores `disable-model-invocation: true` (manual-only enforcement is inactive) and also scans `~/.claude/skills` and `~/.agents/skills` unless `KILO_DISABLE_EXTERNAL_SKILLS` is set.

## Qualification & references

- Kilo CLI `7.2.52`: binary inspection confirmed `SKILL.md` keeps only `name` and `description` and scans external skill directories unless `KILO_DISABLE_EXTERNAL_SKILLS` is set.
- Kilo CLI `7.8.8` (Linux x64, 2026-10-12): verified `~/.config/kilo/rules/...` loads from project subdirectories while `./rules/...` in user config resolves against the project directory.
- [Kilo custom instructions](https://kilo.ai/docs/customize/custom-instructions) · [Kilo subagents](https://kilo.ai/docs/code-with-ai/subagents) · [Kilo MCP](https://kilo.ai/docs/code-with-ai/mcp)
