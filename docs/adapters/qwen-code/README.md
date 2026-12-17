# Qwen Code

Targets Qwen Code CLI across `--scope user` (`~/.qwen`) and `--scope project` (`.qwen` and root `AGENTS.md`). Qwen Code requires Node.js 22 or newer.

## Outputs

- User: `~/.qwen/skills/<name>/SKILL.md`, `~/.qwen/QWEN.md`, `~/.qwen/agents/<name>.md`, and `~/.qwen/settings.json` (deep-merges `mcpServers` stdio entries without `type`).
- Project: `.qwen/skills/<name>/SKILL.md`, root `AGENTS.md` (shared across `AGENTS.md` hosts), `.qwen/agents/<name>.md`, and `.qwen/settings.json`.
- Shared skill catalog, external packs, and first-party MCP details live in [targets.md](../../reference/targets.md).

## Runtime notes

- Explicit-only commands render into the skill roots with `disable-model-invocation: true`.
- Qwen Code loads both `QWEN.md` and `AGENTS.md` by default from `~/.qwen` and every directory up to the project root. Project installs write root `AGENTS.md` alone and retire managed legacy project `QWEN.md` via `movedRoutes`. Setting `context.fileName` to `QWEN.md` alone skips project rules; an unowned root `AGENTS.md` blocks project installs with `UNOWNED_DESTINATION`.
- Project MCP servers require a one-time `qwen mcp approve <name>` before connecting. Sibling settings and `tools.approvalMode` stay user-owned.
- Subagents omit `tools` and `approvalMode`, so Qwen Code grants all parent tools (MCP included) and inherits `yolo`, `auto-edit`, or `plan` mode (turning `default` into `auto-edit` in trusted folders).

## Qualification & references

Local checks on macOS arm64 with Qwen Code `0.22.3` and `0.25.2` (2026-10-19, first TUI screen without sign-in) confirmed default loading of both `QWEN.md` and `AGENTS.md`, and confirmed deduplication when project installs write root `AGENTS.md` alone.

- [Qwen Code skills](https://qwenlm.github.io/qwen-code-docs/en/users/features/skills/)
- [Qwen Code subagents](https://qwenlm.github.io/qwen-code-docs/en/users/features/sub-agents/)
- [Qwen Code MCP](https://qwenlm.github.io/qwen-code-docs/en/users/features/mcp/)
