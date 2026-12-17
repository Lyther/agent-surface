# Qoder

Targets Qoder CLI across `--scope user` (`~/.qoder`) and `--scope project` (`.qoder` and root `AGENTS.md`). Qoder CLI requires Node.js 20 or newer on `PATH` before reading any generated files.

## Outputs

- User: `~/.qoder/skills/<name>/SKILL.md`, `~/.qoder/AGENTS.md`, `~/.qoder/agents/<name>.md`, and `~/.qoder/settings.json` (deep-merges `mcpServers` stdio entries without `type` plus `skills.loadFromAgentsDirectory: false`).
- Project: `.qoder/skills/<name>/SKILL.md`, root `AGENTS.md`, `.qoder/agents/<name>.md`, and `.qoder/settings.json`.
- Shared skill catalog, external packs, and first-party MCP details live in [targets.md](../../reference/targets.md).

## Runtime notes

- Explicit-only commands render into the skill roots with `disable-model-invocation: true`.
- Full installs merge `skills.loadFromAgentsDirectory: false` to disable Qoder's fallback `.agents/skills` scan and prevent duplicate skill warnings alongside co-installed hosts. `general.defaultPermissionMode` and sibling settings stay user-owned.
- Custom subagents omit `tools` and `permissionMode`, so Qoder grants the session's current tool set and inherits the session mode.

## Qualification & references

Surface mappings follow Qoder CLI documentation (with Node.js >= 20 required for the CLI launcher); live Qoder CLI sessions have no runtime test here yet.

- [Qoder settings](https://docs.qoder.com/cli/settings-reference)
- [Qoder skills](https://docs.qoder.com/cli/Skills)
- [Qoder subagents](https://docs.qoder.com/cli/subagent)
