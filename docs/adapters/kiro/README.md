# Kiro

Targets Kiro IDE 1.x and Kiro CLI 2.x on its V3 agent engine (`--v3` or `--agent-engine v3`), which share `.kiro` formats across `--scope user` (`~/.kiro`) and `--scope project` (`.kiro`). Excludes V1/V2 CLI engines, Kiro Web, and Kiro Mobile.

## Outputs

- User: `~/.kiro/skills/<name>/SKILL.md`, `~/.kiro/steering/agent-surface-<rule>.md` (8 `inclusion: always` files, zero `fileMatch` or glob rules), `~/.kiro/agents/<name>.md`, and `~/.kiro/settings/mcp.json` (`mcpServers` stdio entries without `type`).
- Project: `.kiro/skills/<name>/SKILL.md`, `.kiro/steering/agent-surface-<rule>.md`, `.kiro/agents/<name>.md`, and `.kiro/settings/mcp.json`.
- Shared skill catalog, external packs, and first-party MCP details live in [targets.md](../../reference/targets.md).

## Runtime notes

- Explicit-only commands render into the skill roots with `disable-model-invocation: true`. Project agents and skills shadow same-named user files.
- Custom agents emit `tools: ["*"]`, an allow-all capability rule, and `skill://` resources for user and project skill roots, omitting `file://` steering entries. Kiro evaluates delegated agent calls against the parent session policy, where the stricter rule wins.
- Installs never write `~/.kiro/settings/permissions.yaml`. For headless V3 runs, pass `kiro-cli chat --v3 --no-interactive --trust-all-tools` (immutable Kiro restrictions still apply).
- Kiro CLI 2.32.0's V3 engine automatically injects `inclusion: always` steering before every model call for all agents, matching Kiro's custom-agent reference (Kiro's steering page still illustrates `file://` steering entries).

## Qualification & references

Local checks on macOS arm64 with Kiro CLI `2.32.0` V3 over `kiro-cli acp --agent-engine v3` (without login or model calls) listed skills, 6 custom agents as modes and delegate commands, steering files, and connected MCP servers from `mcp.json`. Both `kiro-cli agent list` and `mcp list` require login, and Kiro IDE has no live test yet.

- [Kiro skills](https://kiro.dev/docs/cli/skills/)
- [Kiro custom agents](https://kiro.dev/docs/custom-agents/configuration-reference/)
- [Kiro permissions](https://kiro.dev/docs/cli/chat/permissions/)
- [Kiro steering](https://kiro.dev/docs/steering/)
- [Kiro CLI 3.0](https://kiro.dev/docs/cli/v3/)
- [Kiro CLI 3.0 new features](https://kiro.dev/docs/cli/v3/new-features/)
- [Kiro headless mode](https://kiro.dev/docs/cli/headless/)
