# Claude Code

Native target for Claude Code at user (`~`) and project (`.`) scopes. See [docs/reference/targets.md](../../reference/targets.md) for category selection and shared MCP/external-pack rules.

## Outputs

- **Skills & explicit commands** (`disable-model-invocation: true` on manual workflows): `~/.claude/skills/<name>/SKILL.md` (user), `.claude/skills/<name>/SKILL.md` (project)
- **Rules**: `~/.claude/agent-surface/rules.md` (user), `.claude/agent-surface/rules.md` (project)
- **Subagents** (6 roles): `~/.claude/agents/<name>.md` (user), `.claude/agents/<name>.md` (project)
- **MCP merge** (`mcpServers.{synapse,grimoire}`): `~/.claude.json` (user), `.mcp.json` (project)
- **Settings & hook merge**: `~/.claude/settings.json` (user), `.claude/settings.json` (project). Merges `attribution: { "commit": "", "pr": "" }` on general installs (untouched by `--category mcps`) and `hooks.PostToolUse` running `~/.local/bin/synapse-hook` whenever Synapse is wired.

## Runtime notes

- Add `@agent-surface/rules.md` once to your user-owned `~/.claude/CLAUDE.md` or `.claude/CLAUDE.md` (or `@.claude/agent-surface/rules.md` in a repo-root `CLAUDE.md`). `agent-surface` never writes `CLAUDE.md` and prints `CLAUDE_RULES_IMPORT_MISSING` until the import is present. Rules stay out of `.claude/rules` so a co-installed `vscode` target does not attach them twice.
- Project `.mcp.json` servers require interactive user approval before Claude Code connects them; user `~/.claude.json` servers connect directly.
- Canonical skills auto-trigger or run via `/<name>`; manual workflows run only via `/<name>`.
- Subagents omit `model`, `permissionMode`, and `tools`, so each role follows `CLAUDE_CODE_SUBAGENT_MODEL` or the parent model, inherits the session permission mode, and receives all session and MCP tools.

## Qualification & references

- Claude Code `2.1.292`: `claude mcp list` showed generated project `.mcp.json` servers as `Pending approval` and connected Synapse and Grimoire after approval; user entries connected directly.
- Claude Code `2.1.311` (2026-11-07): passed headless Synapse `PostToolUse` hook acceptance (`claude -p`; see [mcps/synapse/README.md](../../../mcps/synapse/README.md)).
- [Claude Code skills](https://code.claude.com/docs/en/slash-commands) · [Claude Code subagents](https://docs.anthropic.com/en/docs/claude-code/sub-agents) · [Claude Code MCP](https://docs.anthropic.com/en/docs/claude-code/mcp) · [Claude Code memory](https://code.claude.com/docs/en/memory)
