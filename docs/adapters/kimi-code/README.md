# Kimi Code

Targets Kimi Code CLI (TUI, print, web) and the Kimi Code for VS Code extension (in VS Code and Cursor) through their shared `KIMI_CODE_HOME` (default `~/.kimi-code`). Supports `--scope user`, `--scope project`, and `--dest` overrides; excludes Kimi Code Desktop.

## Outputs

- User (`$KIMI_CODE_HOME`, default `~/.kimi-code`): `skills/<name>/SKILL.md`, `AGENTS.md`, `agents/<name>.md`, `mcp.json` (`mcpServers` stdio entries without `type`), and `config.toml` (full installs merge `merge_all_available_skills = true` only).
- Project: `.kimi-code/skills/<name>/SKILL.md`, root `AGENTS.md` (shared across `AGENTS.md` hosts), `.kimi-code/agents/<name>.md`, and `.kimi-code/mcp.json`. Project installs write no `config.toml` because Kimi Code reads `config.toml` only from `KIMI_CODE_HOME`.
- Shared skill catalog, external packs, and first-party MCP details live in [targets.md](../../reference/targets.md).

## Runtime notes

- Explicit-only commands render as `type: flow` skills with `disableModelInvocation: true`, invoked with `/skill:<name>`.
- Custom agents emit native `.md` files with `name` and `description` frontmatter and no `tools` list, so Kimi keeps every tool. Selecting one via `--agent` or `--agent-file` stays manual.
- Kimi reads both `.kimi-code/AGENTS.md` and `AGENTS.md` from git root to launch directory, so project installs write root `AGENTS.md` alone and retire managed legacy `.kimi-code/AGENTS.md`. An unowned root `AGENTS.md` blocks project installs with `UNOWNED_DESTINATION`.
- Kimi Code 2.1.1 reads project `.kimi-code/mcp.json` from the launch directory (ignoring git root) once the user trusts the folder.
- Installs never edit VS Code or Cursor `settings.json`, `kimi.yoloMode`, `tui.toml`, or `default_permission_mode`.
- TUI, web, and the VS Code extension share `config.toml`, `mcp.json`, login state, and sessions under `KIMI_CODE_HOME` with no cross-process lock; never open the same session concurrently.

## Qualification & references

Local checks on macOS arm64 with Kimi Code CLI `2.1.1` (2026-10-19) passed `kimi doctor` on generated user `config.toml`, connected both first-party MCP servers at user scope and in a trusted project, and parsed all 6 custom agents without a model call. Earlier CLI `0.29.1` (2026-07-27) called `mcp__synapse__lock_list` through project `mcp.json`. Extension tasks and MCP calls have no live test yet.

- [Kimi Code Agent Skills](https://www.kimi.com/code/docs/en/kimi-code-cli/customization/skills.html)
- [Kimi Code agents and sub-agents](https://www.kimi.com/code/docs/en/kimi-code-cli/customization/agents.html)
- [Kimi Code MCP](https://moonshotai.github.io/kimi-code/en/customization/mcp.html)
- [Kimi Code configuration files](https://www.kimi.com/code/docs/en/kimi-code-cli/configuration/config-files.html)
- [Kimi Code VS Code extension shared configuration](https://github.com/MoonshotAI/kimi-code/blob/77618e38c35a81e26134b3f83eb7f2b460c0ee05/apps/vscode/README.md)
