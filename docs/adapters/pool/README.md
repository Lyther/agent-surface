# Poolside

Targets Poolside CLI (`pool`) across `--scope user` (`~/.config/poolside`) and `--scope project` (`.poolside` and root `AGENTS.md`). Poolside honors `XDG_CONFIG_HOME`, which `agent-surface` ignores.

## Outputs

- User: `~/.config/poolside/skills/<name>/SKILL.md`, `~/.config/poolside/AGENTS.md`, and `~/.config/poolside/settings.yaml` (merges YAML `mcp_servers` while preserving sibling keys and comments).
- Project: `.poolside/skills/<name>/SKILL.md`, root `AGENTS.md`, and `.poolside/settings.yaml` (merges YAML `mcp_servers`).
- `install` auto-provisions missing first-party MCP binaries and expands `~/` to `$HOME/.local/bin/...` in merged configs; shared catalog details live in [targets.md](../../reference/targets.md).

## Runtime notes

- Personal `~/.config/poolside/AGENTS.md` requires `pool` 1.0.7 or newer (`pool` 1.0.2 read only `.poolside`). When an install writes `~/.config/poolside/AGENTS.md`, `movedRoutes` retires any managed legacy `~/.config/poolside/.poolside` so rules load once.
- Profiles pointing `XDG_CONFIG_HOME` away from `~/.config` miss the generated user files.
- Explicit-only commands render into the skill roots with `disable-model-invocation: true`; enforcement remains unproven, and the `pool` 1.0.16 binary contains no `disable-model-invocation` string.
- Poolside also scans `.agents/skills/`, so co-installing a `.agents/skills` host exposes skills from both directories.

## Qualification & references

Local checks on macOS arm64 with `pool` `1.0.16` (2026-10-19, no sign-in) confirmed `pool mcp list` reads servers merged into user `~/.config/poolside/settings.yaml` while ignoring project `.poolside/settings.yaml`. Because `pool acp` requires `pool login`, live session loading of project MCP, skills, and `AGENTS.md` remains untested.

- [Poolside skills](https://docs.poolside.ai/skills)
- [Poolside agent instructions](https://docs.poolside.ai/agent-instructions)
- [Poolside MCP servers](https://docs.poolside.ai/mcp-servers)
