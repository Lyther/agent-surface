# Trae

Targets the Trae international IDE (TraeCode). Home-only by default (`--scope user` writes `~/.trae`, `~/.trae-cn/agents`, and the IDE's `User/mcp.json`); `--scope project` requires `--dest`. Separate adapters handle [trae-cn](../trae-cn/README.md) and [trae-cli](../trae-cli/README.md).

## Outputs

- User: `~/.trae/skills/<name>/SKILL.md` (co-owned with [trae-cli](../trae-cli/README.md)), `~/.trae/user_rules.md`, `~/.trae-cn/agents/<name>.md` (co-owned with [trae-cn](../trae-cn/README.md)), and per-OS `mcp.json` (`~/Library/Application Support/Trae/User/mcp.json` on macOS, `%APPDATA%\Trae\User\mcp.json` on Windows, computed `~/.config/Trae/User/mcp.json` on Linux).
- Project (`--dest`): `.trae/skills/<name>/SKILL.md`, `.trae/rules/agent-surface-<rule>.md`, `.trae/agents/<name>.md`, and `.trae/mcp.json` (co-owned with [trae-cn](../trae-cn/README.md); skills, rules, and agents also co-owned with [trae-cli](../trae-cli/README.md)).
- Shared skill catalog, external packs, and first-party MCP details live in [targets.md](../../reference/targets.md).

## Runtime notes

- Installs merge per-OS user `mcp.json` only after the IDE creates its `User` directory, and prune managed entries from the unread legacy `~/.trae/mcp.json`.
- User rules target `~/.trae/user_rules.md` because build 3.5.25 loads it alongside the documented `~/.trae/user_rules/` folder, which would duplicate rules if both existed.
- Subagents omit `tools` so Trae grants every available tool; IDE discovery may require the Subagents directory beta toggle. Explicit-only commands carry `disable-model-invocation: true`, with host enforcement unproven.
- Manifest co-ownership keeps shared `~/.trae/skills/` and `~/.trae-cn/agents/` files intact across narrow reinstalls and hands pre-split `~/.trae-cn/user_rules` and `traecli.toml` claims over once [trae-cn](../trae-cn/README.md) or [trae-cli](../trae-cli/README.md) claims them.

## Qualification & references

User `user_rules.md` and `User/mcp.json` paths come from inspecting the locally installed macOS `3.5.25` app bundle. Linux (`~/.config/Trae/User/mcp.json`), newer IDE builds, and live subagent or skill discovery remain unverified.

- [Trae rules](https://docs.trae.ai/ide/rules)
- [Trae skills](https://docs.trae.ai/ide/skills)
- [Trae subagents](https://docs.trae.ai/ide/subagents)
- [Trae MCP servers](https://docs.trae.ai/ide/add-mcp-servers)
