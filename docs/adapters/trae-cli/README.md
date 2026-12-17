# Trae CLI

Targets Trae CLI 2.0 (`traecli`, TRAE Enterprise). Home-only by default (`--scope user` writes `~/.trae/`); `--scope project` requires `--dest` and writes `.trae/`. `agent-surface` ignores `TRAE_HOME` and excludes Trae CLI 1.0 (`~/.traecli`).

## Outputs

- User: `~/.trae/skills/<name>/SKILL.md` (co-owned with [trae](../trae/README.md)), 8 `alwaysApply: true` rules in `~/.trae/rules/agent-surface-<rule>.md` (zero glob-scoped rules), 6 subagents in `~/.trae/agents/<name>.md`, and `~/.trae/traecli.toml` (merges `mcp_servers` tables only).
- Project (`--dest`): `.trae/skills/<name>/SKILL.md`, `.trae/rules/agent-surface-<rule>.md`, and `.trae/agents/<name>.md` (co-owned with [trae](../trae/README.md) and [trae-cn](../trae-cn/README.md); writes no project MCP file).
- Across the development and baseline catalog, this adapter emits 8 canonical skills, 13 committed explicit-only commands (12 under `--category development` plus baseline `ops-docs`, alongside `no-ai-slop`), 8 always-apply rules, and 6 subagents; see [targets.md](../../reference/targets.md).

## Runtime notes

- `traecli` loads `~/.trae/rules/` the same way it loads project `.trae/rules/`, leaves `~/.trae/AGENTS.md` user-owned, and ignores both IDE `user_rules` routes.
- `~/.trae/traecli.toml` merges `mcp_servers` tables only; `approval_policy` and `default_permissions` stay user-owned.
- Subagents omit `tools` because `traecli` `0.207.1` ignores that field with a warning. Project `.trae/agents/` loads only in trusted projects.
- Manifest co-ownership preserves shared `~/.trae/skills/` files across narrow [trae](../trae/README.md) reinstalls and transfers pre-split `traecli.toml` MCP records from [trae](../trae/README.md) once `trae-cli` claims them.

## Qualification & references

User skill and agent paths come from inspecting the `traecli` `0.201.6` binary. Offline prompt renders on `traecli` `0.207.1` and `0.209.1` (macOS arm64, 2026-10-19, no sign-in or model call) confirmed `traecli mcp list` enables merged servers, skills load with explicit-only entries excluded from automatic selection, all 6 user agents register, and always-apply rules inline.

Project agents have no runtime test yet, and live model runs require a TRAE Enterprise flagship plan.

- [Trae CLI config file](https://docs.trae.cn/cli_config-file)
- [Trae CLI environment variables](https://docs.trae.cn/cli_environment-variables)
