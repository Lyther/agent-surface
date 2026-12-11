# OpenCode adapter

The target is OpenCode (npm `opencode-ai`) in its default `~/.config/opencode` or project roots. OpenCode documents a terminal interface, desktop app and IDE extension; the latter two are backed only by that documentation here. agent-surface does not write into `OPENCODE_CONFIG_DIR`. OpenCode 1 loads it as an extra directory after those roots, so definitions there can override the generated ones. OpenCode 2 reads it instead of `~/.config/opencode`, so while it is set a user install goes unread. While `XDG_CONFIG_HOME` is set, OpenCode 1.19.3 and 2.0.32 on macOS arm64 read only `$XDG_CONFIG_HOME/opencode` as their user root, as `debug paths` and `debug config` show, while a user install writes `~/.config/opencode`. As for Goose, the installing shell's environment is not followed, because the client's environment is not known at install time. Instead, a user plan carries the derived `OPENCODE_XDG_CONFIG_HOME_SET` notice when `XDG_CONFIG_HOME` resolves elsewhere, and `OPENCODE_CONFIG_DIR_SET` when `OPENCODE_CONFIG_DIR` names a directory other than the written root. A project install is outside both notices. OpenCode 2 (npm `@opencode/cli`) runs as the same `opencode` command, reads the same roots and accepts the generated files: in pre-unification checks on macOS arm64, OpenCode 2.0.32 and 1.19.3 discovered the installed skills, commands, agents, and MCP servers (`debug config`, `mcp list` and `GET /api/{skill,command,agent,mcp}`; no model call) and normalized the version 1 `permission` and `mcp` keys in memory without a warning. Canonical skills and explicit-only manual workflows (`disable-model-invocation: true`) both use OpenCode's native skill roots; normalized subagents and rules use their native OpenCode surfaces.

Implemented target paths:

- user: `~/.config/opencode/skills/<name>/SKILL.md` (canonical skills, explicit-only manual workflows, and reviewed external skill packs)
- user: `~/.config/opencode/agents/<name>.md`
- user: `~/.config/opencode/AGENTS.md` for always-on rules
- user merge: `~/.config/opencode/opencode.json` `mcp.{synapse,grimoire}`
- project: `.opencode/skills/<name>/SKILL.md` (canonical skills, explicit-only manual workflows, and reviewed external skill packs)
- project: `.opencode/agents/<name>.md`
- project: `AGENTS.md`
- project merge: `.opencode/opencode.json` `mcp.{synapse,grimoire}`

First-party MCP wiring (Synapse and Grimoire) is generated and safely merged. External or secret-bearing MCPs remain opt-in. Reviewed external skill packs use the same native skill roots as canonical skills.

Full installs disable sharing (`share: "disabled"`) and preserve every other top-level setting, `permission` and an OpenCode 2 `permissions` list included; permission rules stay the user's. MCP-only installs leave `share` untouched.

Native plugin packaging remains future generated-surface work:

- `opencode mcp`
- `opencode plugin`

In pre-unification checks on macOS arm64 with a `--category development` project install, OpenCode 1.19.3's `debug config` and OpenCode 2.0.32's `GET /api/command` read descriptions from custom commands; manual workflows now emit into OpenCode's `skills/<name>/SKILL.md` roots with `disable-model-invocation: true`. No model call was made.
