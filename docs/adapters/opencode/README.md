# OpenCode

Targets OpenCode CLI (`opencode-ai` and OpenCode 2 `@opencode/cli`) across `--scope user` (`~/.config/opencode`) and `--scope project` (`.opencode` and root `AGENTS.md`). Desktop app and IDE extension share these documented roots but have no live test; plugins remain manual.

## Outputs

- User: `~/.config/opencode/skills/<name>/SKILL.md`, `~/.config/opencode/agents/<name>.md`, `~/.config/opencode/AGENTS.md`, and `~/.config/opencode/opencode.json` (merges `mcp` entries and, on full installs, `share: "disabled"`).
- Project: `.opencode/skills/<name>/SKILL.md`, `.opencode/agents/<name>.md`, root `AGENTS.md`, and `.opencode/opencode.json`.
- Shared skill catalog, external packs, and first-party MCP details live in [targets.md](../../reference/targets.md).

## Runtime notes

- Explicit-only commands render into `skills/<name>/SKILL.md` with `disable-model-invocation: true`.
- Subagents set `mode: subagent` and omit permission rules so global user rules apply. Full installs merge `share: "disabled"` while preserving sibling keys (including user permission settings); MCP-only installs leave `share` unchanged.
- `agent-surface` always writes the default `~/.config/opencode` user root and ignores `XDG_CONFIG_HOME` and `OPENCODE_CONFIG_DIR`. OpenCode 1 and 2 read `$XDG_CONFIG_HOME/opencode` when `XDG_CONFIG_HOME` is set; OpenCode 1 loads `OPENCODE_CONFIG_DIR` as an override layer, while OpenCode 2 reads `OPENCODE_CONFIG_DIR` in place of `~/.config/opencode`.
- When a user-scope plan detects either env mismatch, it prints derived `OPENCODE_XDG_CONFIG_HOME_SET` or `OPENCODE_CONFIG_DIR_SET` notices. Project installs never trigger these notices.

## Qualification & references

Local checks on macOS arm64 with OpenCode `1.19.3` and `2.0.32` (no model call) verified user and project root discovery, skills, agents, and MCP servers via `debug paths`, `debug config`, and `mcp list`. OpenCode 2 accepts the generated `opencode.json` `mcp` format without warnings.

- [OpenCode commands](https://opencode.ai/docs/commands/)
- [OpenCode agents](https://opencode.ai/docs/agents/)
- [OpenCode rules](https://opencode.ai/docs/rules/)
- [OpenCode intro](https://opencode.ai/docs/)
- [OpenCode config](https://opencode.ai/docs/config/)
- [OpenCode 2 install](https://opencode.ai/v2/docs/)
- [OpenCode 2 migration](https://opencode.ai/v2/docs/migrate-v1/)
