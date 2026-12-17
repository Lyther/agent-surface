# Cursor

Target for Cursor desktop editor. Installs are home-only (`--scope project` requires `--dest`). Cursor CLI documents only project `.cursor/rules` and `mcp.json`; home-directory surfaces are unverified in CLI, and Cloud Agents are not targeted. See [docs/reference/targets.md](../../reference/targets.md) for category selection and shared MCP/external-pack rules.

## Outputs

- **Skills & explicit commands** (`disable-model-invocation: true`): `~/.cursor/skills/<name>/SKILL.md` (project via `--dest`: `.cursor/skills/<name>/SKILL.md`)
- **Subagents** (6 roles): `~/.cursor/agents/<name>.md` (project via `--dest`: `.cursor/agents/<name>.md`)
- **Rules** (8 files): `~/.cursor/rules/agent-surface-<rule>.mdc` (project via `--dest`: `.cursor/rules/agent-surface-<rule>.mdc`); loading from `~/.cursor/rules` is undocumented and unverified
- **MCP merge** (`mcpServers`): `~/.cursor/mcp.json` (project via `--dest`: `.cursor/mcp.json`)
- **Project ignore**: `.cursorignore` (emitted on `build` and `--dest` project installs; skipped on user installs; blocks indexing, Agent, Tab, and `@`-mentions but not terminal or MCP tool access)

## Runtime notes

- Subagents emit `name`, `description`, and `is_background: false`. Omitting `model` inherits the session model and omitting `readonly` defaults to `false`, giving each agent the session's tools.
- Launch CLI probes via `cursor agent ...`, not bare `agent` (which collides with Grok Build).

## Qualification & references

- Cursor CLI `2026.10.16-e3cb207` (macOS arm64, 2026-10-19, `mcp list`): `~/.cursor/mcp.json` servers load without approval in workspaces outside `$HOME`, while project `.cursor/mcp.json` servers (and user servers when the workspace is `$HOME`) require `mcp enable <name>`. Bundle inspection indicates Cursor CLI reads `.cursor/rules/**/*.mdc` from the workspace and ancestors and scans agents only under the workspace.
- [Cursor rules](https://cursor.com/docs/rules) · [Cursor skills](https://cursor.com/docs/skills) · [Cursor MCP](https://cursor.com/docs/mcp) · [Cursor CLI](https://cursor.com/docs/cli/using)
