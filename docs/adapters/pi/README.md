# Pi

Targets the Pi coding agent CLI (`@earendil-works/pi-coding-agent`; `@mariozechner/pi-coding-agent` is deprecated) across `--scope user` (`~/.pi/agent`) and `--scope project` (`.pi/` and root `AGENTS.md`). `agent-surface` ignores `PI_CODING_AGENT_DIR`.

## Outputs

- User: `~/.pi/agent/skills/<name>/SKILL.md`, `~/.pi/agent/AGENTS.md`, and `~/.pi/agent/mcp.json` (merges `mcpServers`).
- Project: `.pi/skills/<name>/SKILL.md`, root `AGENTS.md`, and `.pi/mcp.json` (merges `mcpServers`).
- This adapter omits subagents because Pi disables subagent delegation by default. Shared catalog and first-party MCP details live in [targets.md](../../reference/targets.md).

## Runtime notes

- Explicit-only commands render into the skill roots with `disable-model-invocation: true`, which Pi documents as hiding them from automatic selection.
- Pi loads project `.pi/skills/` and `.pi/mcp.json` only after the user trusts the project.
- Pi keeps its default `codemode` MCP exposure, so codemode scripts call server tools directly without declaring them to the model.

## Qualification & references

Local checks with Pi `1.3.0` ran `pi mcp list`, which connected both generated user MCP servers and listed their tools. Live task execution and `disable-model-invocation` enforcement have no runtime test yet.

- [Pi quickstart](https://raw.githubusercontent.com/earendil-works/pi/main/packages/coding-agent/docs/quickstart.md)
- [Pi skills](https://raw.githubusercontent.com/earendil-works/pi/main/packages/coding-agent/docs/skills.md)
- [Pi settings](https://raw.githubusercontent.com/earendil-works/pi/main/packages/coding-agent/docs/settings.md)
- [Pi MCP](https://raw.githubusercontent.com/earendil-works/pi/v1.3.0/packages/coding-agent/docs/mcp.md)
- [Pi configuration](https://raw.githubusercontent.com/earendil-works/pi/main/packages/coding-agent/docs/configuration.md)
- [npm @mariozechner/pi-coding-agent (deprecated)](https://www.npmjs.com/package/@mariozechner/pi-coding-agent)
