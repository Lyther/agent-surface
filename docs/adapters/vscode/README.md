# VS Code

Targets stable VS Code's default profile for the built-in Local agent. Home-only by default (`--scope user`); `--scope project` requires `--dest`. Excludes other profiles, Agent Host and cloud agents, VS Code Insiders, and agent plugins (`chat.plugins.enabled`).

## Outputs

- Skills: `~/.agents/skills/<name>/SKILL.md` (shared with Codex, Droid, Goose, and Zed).
- Profile instructions (`applyTo: "**"`): `<Code/User>/prompts/agent-surface.instructions.md` (shared with [copilot](../copilot/README.md)).
- MCP: `<Code/User>/mcp.json` (merges `servers` at user scope only).
- `<Code/User>` resolves to `~/Library/Application Support/Code/User` on macOS, `~/.config/Code/User` on Linux, and `~/AppData/Roaming/Code/User` on Windows (profile-home relative; ignores `%APPDATA%`).
- Shared skill catalog, external packs, and first-party MCP details live in [targets.md](../../reference/targets.md).

## Runtime notes

- Explicit-only commands render into `~/.agents/skills/` with `disable-model-invocation: true` (defined by VS Code as `/` slash-only) and omit runtime-specific prefix syntax because several hosts share that directory.
- VS Code discovers profile instructions in `Code/User/prompts` (`promptsHome`), so `movedRoutes` retires managed legacy `Code/User/instructions/agent-surface.instructions.md` on install.
- Agent Host sessions read their own agent folders (such as `~/.copilot/instructions`) instead of `Code/User/prompts`, while VS Code forwards non-interactive `mcp.json` servers to them.
- Installs leave VS Code `settings.json`, keybindings, and extension settings untouched, and omit legacy prompt files.

## Qualification & references

Skill roots and `promptsHome` discovery come from inspecting stable VS Code `1.116.0` and upstream documentation. Live skill discovery, explicit `/` invocation, and Agent Host MCP forwarding have no runtime test yet.

- [VS Code Copilot customization](https://code.visualstudio.com/docs/copilot/copilot-customization)
- [VS Code MCP servers](https://code.visualstudio.com/docs/copilot/chat/mcp-servers)
- [VS Code Agent Skills](https://code.visualstudio.com/docs/agent-customization/agent-skills)
- [VS Code custom instructions](https://code.visualstudio.com/docs/agent-customization/custom-instructions)
