# Targets

All 24 targets support `build` and `install`. Paths below are user-scope relative to `HOME`; targets marked `(home-only)` skip project-scope `--target all` unless named explicitly or paired with `--dest`.

| Target | Skills & explicit workflows | Rules / instructions | Subagents (`development`) | MCP config / extras |
|---|---|---|---|---|
| `antigravity-cli` (home-only) | `~/.gemini/antigravity-cli/plugins/agent-surface/skills/*/SKILL.md` | Plugin `rules/<rule>.md` | 5 plugin `agents/*.md` | Plugin `mcp_config.json` |
| `claude-code` | `.claude/skills/*/SKILL.md` | `.claude/agent-surface/rules.md` | 5 `.claude/agents/*.md` | `.claude.json` (project: `.mcp.json`), Synapse hooks + attribution in `.claude/settings.json` |
| `cline` | `.cline/skills/*/SKILL.md` | `~/Documents/Cline/Rules/agent-surface.md` (project: `.clinerules/`) | 5 `.cline/agents/*.yaml` | `.cline/data/settings/cline_mcp_settings.json` + IDE `globalStorage`, `.clineignore` |
| `codex` (home-only) | `.agents/skills/*/SKILL.md` + `agents/openai.yaml` | `.codex/AGENTS.md` (project: `AGENTS.md`) | 5 `.codex/agents/*.toml` | `.codex/config.toml`, Synapse hooks in `.codex/hooks.json` |
| `copilot` | `.copilot/skills/*/SKILL.md` | CLI + VS Code profile instructions | 5 `.copilot/agents/*.agent.md` | `.copilot/mcp-config.json` (project: `.mcp.json`) |
| `cursor` (home-only) | `.cursor/skills/*/SKILL.md` | 8 `.cursor/rules/agent-surface-*.mdc` | 5 `.cursor/agents/*.md` | `.cursor/mcp.json`, `.cursorignore` |
| `deepagents` | `.deepagents/agent/skills/*/SKILL.md` | `.deepagents/agent/AGENTS.md` | 5 `.deepagents/agent/agents/*/AGENTS.md` | `.deepagents/.mcp.json` |
| `droid` | `.agents/skills/*/SKILL.md` | `.factory/AGENTS.md` | 3 `.factory/droids/*.md` | `.factory/mcp.json`, Synapse hooks in `.factory/hooks.json` or beside your own hooks |
| `dsh` | `.dsh/skills/*/SKILL.md` (skills only) | None | None | `--category external` ships `archify` only |
| `goose` | `.agents/skills/*/SKILL.md` | None | None | `.config/goose/config.yaml` (Win: `AppData/Roaming/Block/goose/config`) |
| `grok-build` | `.grok/skills/*/SKILL.md` | `.grok/AGENTS.md` (project: `AGENTS.md`) | 5 `.grok/agents/*.md` | `.grok/config.toml` |
| `kilo` | `.kilo/skills/*/SKILL.md` | 8 `.config/kilo/rules/agent-surface-*.md` | 5 `.config/kilo/agents/*.md` | `.config/kilo/kilo.jsonc`, `.kilocodeignore` |
| `kimi-code` | `$KIMI_CODE_HOME/skills/*/SKILL.md` (`type: flow` on workflows) | `$KIMI_CODE_HOME/AGENTS.md` (project: `AGENTS.md`) | 5 `$KIMI_CODE_HOME/agents/*.md` | `$KIMI_CODE_HOME/mcp.json` |
| `kiro` | `.kiro/skills/*/SKILL.md` | 8 `.kiro/steering/agent-surface-*.md` | 5 `.kiro/agents/*.md` | `.kiro/settings/mcp.json` |
| `opencode` | `.config/opencode/skills/*/SKILL.md` | `.config/opencode/AGENTS.md` | 5 `.config/opencode/agents/*.md` | `.config/opencode/opencode.json` (`share: "disabled"`) |
| `pi` | `.pi/agent/skills/*/SKILL.md` | `.pi/agent/AGENTS.md` | None | `.pi/agent/mcp.json` |
| `pool` | `.config/poolside/skills/*/SKILL.md` | `.config/poolside/AGENTS.md` | None | `.config/poolside/settings.yaml` |
| `qoder` | `.qoder/skills/*/SKILL.md` | `.qoder/AGENTS.md` | 5 `.qoder/agents/*.md` | `.qoder/settings.json` (`skills.loadFromAgentsDirectory: false`) |
| `qwen-code` | `.qwen/skills/*/SKILL.md` | `.qwen/QWEN.md` (project: `AGENTS.md`) | 5 `.qwen/agents/*.md` | `.qwen/settings.json` |
| `trae` (home-only) | `.trae/skills/*/SKILL.md` | `.trae/user_rules.md` | 5 `.trae-cn/agents/*.md` | Per-OS `Trae/User/mcp.json` |
| `trae-cn` (home-only) | `.trae-cn/skills/*/SKILL.md` | 8 `.trae-cn/user_rules/agent-surface-*.md` | 5 `.trae-cn/agents/*.md` | Per-OS `Trae CN/User/mcp.json` |
| `trae-cli` (home-only) | `.trae/skills/*/SKILL.md` | 8 `.trae/rules/agent-surface-*.md` | 5 `.trae/agents/*.md` | `.trae/traecli.toml` |
| `vscode` (home-only) | `.agents/skills/*/SKILL.md` | `<Code/User>/prompts/agent-surface.instructions.md` | None | `<Code/User>/mcp.json` |
| `zed` | `.agents/skills/*/SKILL.md` | `.config/zed/AGENTS.md` (Win: `AppData/Roaming/Zed`) | None | `.config/zed/settings.json` (project: `.zed/settings.json`) |

## Shared conventions

All 23 command-capable hosts receive the 13 manual workflows as explicit-only Agent Skills (`disable-model-invocation: true`, plus `allow_implicit_invocation: false` in Codex `agents/openai.yaml` and `type: flow` + `disableModelInvocation: true` on Kimi Code); whether a host enforces that flag at runtime depends on the host. Subagents omit `tools`, `model`, and permission keys so they inherit the parent session everywhere except Kiro, which sets `tools: ["*"]`, an allow-all capability rule, and `skill://` resources. Claude Code, Codex, and Droid also receive the Synapse `PostToolUse` and `Stop` hooks; other hosts poll via `memory_recall({ since })`.

## Host quirks

| Host | What to watch for |
|---|---|
| `antigravity-cli` | `agent-surface` stages the plugin source only. After every install that updates it, run `agy plugin validate ~/.gemini/antigravity-cli/plugins/agent-surface && agy plugin install ~/.gemini/antigravity-cli/plugins/agent-surface` so Antigravity refreshes `~/.gemini/config/plugins/agent-surface/`. Skill bodies cap at 24,000 bytes (enforced by `npm run check` for first-party skills; external `sigma` exceeds it and ships unmodified). |
| `claude-code` | Add `@agent-surface/rules.md` once to `~/.claude/CLAUDE.md` or `.claude/CLAUDE.md` (or `@.claude/agent-surface/rules.md` in a repo-root `CLAUDE.md`). `agent-surface` never writes `CLAUDE.md`. Project `.mcp.json` servers require interactive approval on first connect. |
| `cline` | CLI and SDK extension 4.1+ read `~/Documents/Cline/Rules` and `~/.cline/data/settings/cline_mcp_settings.json`, while pre-SDK extensions read the OS `Documents` folder and per-IDE `globalStorage` (merged automatically when VS Code, Cursor, or Devin Desktop has an active `saoudrizwan.claude-dev-*` extension). |
| `codex` | Ignores `CODEX_HOME`. Trust the two Synapse hooks once via `/hooks` in an interactive session, and invoke manual workflows with `$<name>`. Since `codex-cli` `0.176.0`, `omit_skill_descriptions` defaults to `true`; restore native descriptions via `omit_skill_descriptions = false` under `[features]` in `~/.codex/config.toml` or `--disable omit_skill_descriptions`. Project `AGENTS.md` stops at 32 KiB. |
| `deepagents` | Use a project install for Synapse (`SYNAPSE_ROOTS=ignore` is set automatically). User-scope MCP servers start in `dcode`'s server directory, where Synapse fails closed. |
| `droid` | Skips `explorer` and `worker` via `exclude_targets` so Droid keeps its built-in light and medium roles. |
| `dsh` | Developer Preview skills-only target. Upgrade past `0.1.2-alpha.1` for [CVE-2026-82533](https://cveawg.mitre.org/api/cve/CVE-2026-82533) before launching it. |
| `goose`, `opencode`, `pool`, `vscode`, `zed` | User installs write to default `~/.config/...` or `~/AppData/Roaming/...` paths and ignore `XDG_CONFIG_HOME`, `OPENCODE_CONFIG_DIR`, and redirected `%APPDATA%` (only Cline follows `%APPDATA%` on Windows). |
| `copilot`, `grok-build`, `kilo`, `kimi-code`, `pi`, `qwen-code`, `zed` | Project MCP configs (and on some hosts project skills/agents) load only in trusted folders (`grok --trust` on Grok Build; `qwen mcp approve <name>` on Qwen Code). Kilo ignores `disable-model-invocation: true` and scans `~/.claude/skills` and `~/.agents/skills` unless `KILO_DISABLE_EXTERNAL_SKILLS` is set. Kimi Code invokes workflows with `/skill:<name>` and shares `KIMI_CODE_HOME` across TUI, web, and IDE without cross-process locking (never open one session concurrently). |
| `trae`, `trae-cn`, `trae-cli` | IDE `User/mcp.json` merges only after the IDE creates its `User` directory. Co-installing `trae` and `trae-cn` can list global skills twice on CN `3.3.63`. |

## Planned and out of scope

Planned hosts (`amp`, `auggie`, `crush`, `warp`) require native loader and harmless-task verification before adding an adapter.

Out-of-scope or retired targets (`antigravity`, `codex-plugin`, `gemini-cli`, `iflow-cli`, `openhands`, `roo-code`, `vscodium`, `windsurf`, `xcode`) have no automatic cleanup; remove any leftover `~/.agent-surface/<target>-manifest.json` and its recorded files by hand.
