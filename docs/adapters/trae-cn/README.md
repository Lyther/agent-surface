# Trae CN

Targets the Trae CN IDE. Home-only by default (`--scope user` writes `~/.trae-cn` and the IDE's `User/mcp.json`); `--scope project` requires `--dest`. Separate adapters handle [trae](../trae/README.md) and [trae-cli](../trae-cli/README.md).

## Outputs

- User: `~/.trae-cn/skills/<name>/SKILL.md`, `~/.trae-cn/user_rules/agent-surface-<rule>.md` (8 `alwaysApply: true` files), `~/.trae-cn/agents/<name>.md` (co-owned with [trae](../trae/README.md)), and per-OS `mcp.json` (`~/Library/Application Support/Trae CN/User/mcp.json` on macOS, `%APPDATA%\Trae CN\User\mcp.json` on Windows, computed `~/.config/Trae CN/User/mcp.json` on Linux).
- Project (`--dest`): `.trae/skills/<name>/SKILL.md`, `.trae/rules/agent-surface-<rule>.md`, `.trae/agents/<name>.md`, and `.trae/mcp.json` (co-owned with [trae](../trae/README.md); skills, rules, and agents also co-owned with [trae-cli](../trae-cli/README.md)).
- Shared skill catalog, external packs, and first-party MCP details live in [targets.md](../../reference/targets.md).

## Runtime notes

- Installs merge per-OS user `mcp.json` only after the IDE creates its `User` directory.
- Subagents omit `tools` so Trae grants every available tool; IDE discovery may require the Subagents directory beta toggle. Explicit-only commands carry `disable-model-invocation: true`, with host enforcement unproven.
- CN `3.3.63` treats international and CN global skill folders as compatible, so co-installing [trae](../trae/README.md) and `trae-cn` can list global skills twice.
- Manifest co-ownership keeps shared `~/.trae-cn/agents/` and project `.trae/` files intact across narrow reinstalls and transfers any pre-split `~/.trae-cn/user_rules/` claims from [trae](../trae/README.md) when `trae-cn` installs.

## Qualification & references

User paths follow CN documentation; the per-OS `User/mcp.json` path comes from a third-party installer, Linux (`~/.config/Trae CN/User/mcp.json`) is unverified, and no live Trae CN build has a runtime test here.

- [Trae CN rules](https://docs.trae.cn/ide_rules)
- [Trae CN skills](https://docs.trae.cn/ide_skills)
- [Trae CN subagents](https://docs.trae.cn/ide_subagents)
