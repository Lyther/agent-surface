# Zed

Targets Zed's native agent across `--scope user` (`~/.agents/skills/`, `~/.config/zed` on macOS and Linux, `~/AppData/Roaming/Zed` on Windows) and `--scope project` (`.agents/skills/`, root `AGENTS.md`, `.zed/settings.json`). `agent-surface` ignores Linux `XDG_CONFIG_HOME`, redirected `%APPDATA%`, Flatpak roots, and `--user-data-dir`.

## Outputs

- User: `~/.agents/skills/<name>/SKILL.md`, `~/.config/zed/AGENTS.md` (Windows: `~/AppData/Roaming/Zed/AGENTS.md`), and `~/.config/zed/settings.json` (Windows: `~/AppData/Roaming/Zed/settings.json`, merges `context_servers`).
- Project: `.agents/skills/<name>/SKILL.md`, root `AGENTS.md`, and `.zed/settings.json` (merges `context_servers`).
- Shared skill catalog, external packs, and first-party MCP details live in [targets.md](../../reference/targets.md).

## Runtime notes

- Zed loads project `.agents/skills/` and `.zed/settings.json` only after the user trusts the worktree; user-scope files load without a trust gate.
- Explicit-only commands carry `disable-model-invocation: true`. Zed leaves them out of the model's skill catalog and rejects them in the skill tool while allowing `/` slash invocation, though file tools can still read `SKILL.md`.
- At a project root, Zed's native agent reads only the first regular file among `.rules`, `.cursorrules`, `.windsurfrules`, `.clinerules`, `.github/copilot-instructions.md`, `AGENT.md`, `AGENTS.md`, `CLAUDE.md`, and `GEMINI.md` (skipping a `.clinerules` directory). A project `copilot` install writes `.github/copilot-instructions.md` ahead of `AGENTS.md` with identical rules; External Agents read their own files.
- Personal `AGENTS.md` applies to Zed's native agent only. On Windows, `movedRoutes` retires managed legacy `~/.config/zed/AGENTS.md` when writing `~/AppData/Roaming/Zed/AGENTS.md`, and full installs prune legacy `~/.config/zed/settings.json` MCP entries; an unowned personal `AGENTS.md` blocks with `UNOWNED_DESTINATION`.

## Qualification & references

Config roots, `context_servers` schema, worktree trust, rules precedence, and `disable-model-invocation` enforcement come from reading Zed `v1.24.2` source across macOS, Linux, and Windows code paths. Live Zed sessions and Windows installs have no runtime test yet.

- [Zed instructions](https://zed.dev/docs/ai/instructions.html)
- [Zed skills](https://zed.dev/docs/ai/skills)
- [Zed MCP](https://zed.dev/docs/ai/mcp.html)
- [Zed settings file locations (source)](https://github.com/zed-industries/zed/blob/bd747337d7be138834e20972b9e203c7b239cc47/docs/src/configuring-zed.md)
- [Zed config_dir per OS (source)](https://github.com/zed-industries/zed/blob/bd747337d7be138834e20972b9e203c7b239cc47/crates/paths/src/paths.rs)
