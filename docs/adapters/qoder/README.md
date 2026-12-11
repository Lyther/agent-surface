# Qoder adapter

Qoder CLI receives native Agent Skills (including explicit-only manual workflows with `disable-model-invocation: true`), `AGENTS.md` instructions, custom subagents, JSON settings, first-party MCP wiring, and reviewed external skills.

Qoder CLI requires Node.js 20 or newer. If an older `node` appears first on `PATH`, its launcher fails before reading agent-surface output.

User paths are under `~/.qoder`; project paths use `.qoder` except project instructions, which use root `AGENTS.md`. Full installs deep-merge `skills.loadFromAgentsDirectory: false` and `mcpServers` into `settings.json`, preserving sibling settings; `general.defaultPermissionMode` stays the user's. Disabling the default `.agents/skills` compatibility scan prevents duplicate warnings because agent-surface already installs the complete native `.qoder/skills` catalog. Explicit-only manual workflows render under `~/.qoder/skills/<name>/SKILL.md` (project: `.qoder/skills/<name>/SKILL.md`) with `disable-model-invocation: true` alongside canonical skills.

Custom subagents list no `tools`, which Qoder reads as the current tool set, and set no `permissionMode`, so each inherits the session's mode. MCP entries omit `type` because stdio is inferred from `command` and `args`.

References:

- [Settings](https://docs.qoder.com/cli/settings-reference)
- [Skills and compatibility source](https://docs.qoder.com/cli/Skills)
- [Commands](https://docs.qoder.com/cli/commands)
- [Subagents](https://docs.qoder.com/cli/subagent)
- [MCP](https://docs.qoder.com/cli/mcp-reference)
