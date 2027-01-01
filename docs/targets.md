# Targets

All targets support `build` and `install`. Paths below are user-scope relative to `HOME`; targets marked `(home-only)` have no project layout, so at project scope they need `--dest`: without it, `--target all` skips them and naming one fails.

| Target | Skills & explicit workflows | Rules / instructions | Subagents (`development`) | MCP config / extras |
|---|---|---|---|---|
| `antigravity-cli` (home-only) | `~/.gemini/antigravity-cli/plugins/agent-surface/skills/*/SKILL.md` | Plugin `rules/<rule>.md` | 5 plugin `agents/*.md` | Plugin `mcp_config.json` |
| `auggie` | `.agents/skills/*/SKILL.md` | `.augment/rules/agent-surface.md` | 5 `.augment/agents/*.md` | `.augment/settings.json` |
| `claude-code` | `.claude/skills/*/SKILL.md` | `.claude/agent-surface/rules.md` | 5 `.claude/agents/*.md` | `.claude.json` (project: `.mcp.json`), Synapse hooks + attribution in `.claude/settings.json` |
| `cline` | `.cline/skills/*/SKILL.md` | `~/Documents/Cline/Rules/agent-surface.md` (project: `.clinerules/`) | 5 `.cline/agents/*.yaml` | `.cline/data/settings/cline_mcp_settings.json` + IDE `globalStorage`, `.clineignore` |
| `codex` (home-only) | `.agents/skills/*/SKILL.md` + `agents/openai.yaml` | `.codex/AGENTS.md` (project: `AGENTS.md`) | 5 `.codex/agents/*.toml` | `.codex/config.toml`, Synapse hooks in `.codex/hooks.json` |
| `copilot` | `.copilot/skills/*/SKILL.md` | CLI + VS Code profile instructions | 5 `.copilot/agents/*.agent.md` | `.copilot/mcp-config.json` (project: `.mcp.json`) |
| `crush` | `.config/crush/skills/*/SKILL.md` (project `.crush/skills/`) | `.config/crush/CRUSH.md` | None | None |
| `cursor` (home-only) | `.cursor/skills/*/SKILL.md` | 8 `.cursor/rules/agent-surface-*.mdc` | 5 `.cursor/agents/*.md` | `.cursor/mcp.json`, `.cursorignore` |
| `deepagents` | `.deepagents/agent/skills/*/SKILL.md` | `.deepagents/agent/AGENTS.md` | 5 `.deepagents/agent/agents/*/AGENTS.md` | `.deepagents/.mcp.json` |
| `droid` | `.agents/skills/*/SKILL.md` | `.factory/AGENTS.md` | 3 `.factory/droids/*.md` | `.factory/mcp.json`, Synapse hooks in `.factory/hooks.json` or beside your own hooks |
| `dsh` | `.dsh/skills/*/SKILL.md` (skills only) | None | None | `--category external` ships `archify` only |
| `goose` | `.agents/skills/*/SKILL.md` | None | None | `.config/goose/config.yaml` (Win: `AppData/Roaming/Block/goose/config`) |
| `grok-build` | `.grok/skills/*/SKILL.md` | `.grok/AGENTS.md` (project: `AGENTS.md`) | 5 `.grok/agents/*.md` | `.grok/config.toml` |
| `hermes` | `.hermes/skills/*/SKILL.md` | Project `AGENTS.md` only | None | `.hermes/config.yaml` (user only) |
| `junie` | `.agents/skills/*/SKILL.md` | `.junie/AGENTS.md` | None | `.junie/mcp/mcp.json` |
| `kilo` | `.kilo/skills/*/SKILL.md` | 8 `.config/kilo/rules/agent-surface-*.md` | 5 `.config/kilo/agents/*.md` | `.config/kilo/kilo.jsonc`, `.kilocodeignore` |
| `kimi-code` | `$KIMI_CODE_HOME/skills/*/SKILL.md` (`type: flow` on workflows) | `$KIMI_CODE_HOME/AGENTS.md` (project: `AGENTS.md`) | 5 `$KIMI_CODE_HOME/agents/*.md` | `$KIMI_CODE_HOME/mcp.json` |
| `kiro` | `.kiro/skills/*/SKILL.md` | 8 `.kiro/steering/agent-surface-*.md` | 5 `.kiro/agents/*.md` | `.kiro/settings/mcp.json` |
| `omp` | `.agents/skills/*/SKILL.md` | `.omp/agent/AGENTS.md` | 4 `.omp/agent/agents/*.md` | `.omp/agent/mcp.json` (project `.omp/mcp.json`) |
| `openclaw` | `.openclaw/skills/*/SKILL.md` (project `.agents/skills/`) | Workspace `AGENTS.md` only | None | `.openclaw/openclaw.json` under `mcp.servers` (user only) |
| `opencode` | `.config/opencode/skills/*/SKILL.md` | `.config/opencode/AGENTS.md` | 5 `.config/opencode/agents/*.md` | `.config/opencode/opencode.json` (`share: "disabled"`), OpenCode 2 Synapse plugin on POSIX |
| `openhands` | `.openhands/skills/*/SKILL.md` | Project `AGENTS.md` only | None | `.openhands/plugins/agent-surface/.mcp.json` (project only) |
| `pi` | `.pi/agent/skills/*/SKILL.md` | `.pi/agent/AGENTS.md` | None | `.pi/agent/mcp.json` |
| `pool` | `.config/poolside/skills/*/SKILL.md` | `.config/poolside/AGENTS.md` | None | `.config/poolside/settings.yaml` |
| `qoder` | `.qoder/skills/*/SKILL.md` | `.qoder/AGENTS.md` | 5 `.qoder/agents/*.md` | `.qoder/settings.json` (`skills.loadFromAgentsDirectory: false`) |
| `qwen-code` | `.qwen/skills/*/SKILL.md` | `.qwen/QWEN.md` (project: `AGENTS.md`) | 5 `.qwen/agents/*.md` | `.qwen/settings.json` |
| `trae` (home-only) | `.trae/skills/*/SKILL.md` | `.trae/user_rules.md` | 5 `.trae-cn/agents/*.md` | Per-OS `Trae/User/mcp.json` |
| `trae-cn` (home-only) | `.trae-cn/skills/*/SKILL.md` | 8 `.trae-cn/user_rules/agent-surface-*.md` | 5 `.trae-cn/agents/*.md` | Per-OS `Trae CN/User/mcp.json` |
| `trae-cli` (home-only) | `.trae/skills/*/SKILL.md` | 8 `.trae/rules/agent-surface-*.md` | 5 `.trae/agents/*.md` | `.trae/traecli.toml` |
| `vibe` | `.agents/skills/*/SKILL.md` | `.vibe/AGENTS.md` | None | `.vibe/config.d/agent-surface.toml` (user only) |
| `vscode` (home-only) | `.agents/skills/*/SKILL.md` | `<Code/User>/prompts/agent-surface.instructions.md` | None | `<Code/User>/mcp.json` |
| `zed` | `.agents/skills/*/SKILL.md` | `.config/zed/AGENTS.md` (Win: `AppData/Roaming/Zed`) | None | `.config/zed/settings.json` (project: `.zed/settings.json`) |

## Shared conventions

The installer marks manual workflows with `disable-model-invocation: true`. Codex also gets `allow_implicit_invocation: false` in `agents/openai.yaml`. Kimi Code uses `type: flow` and `disableModelInvocation: true`.

**Manual invocation depends on the host.** OpenCode 1.18.32, Junie and Hermes can show these workflows to the model. That includes `ops-nuke`, `ship-commit` and `ship-release` with `development`, and private workflows with `private` or `everything`. Keep workflows that require strict user-only access out of directories those hosts scan.

Subagents omit `tools`, `model`, and permission keys so they inherit the parent session everywhere except Kiro, which sets `tools: ["*"]`, an allow-all capability rule, and `skill://` resources. Claude Code, Codex, and Droid also receive the Synapse `PostToolUse` and `Stop` hooks. OpenCode 2 uses the server plugin described below. On other hosts with Synapse, use `memory_recall({ since })`.

Auggie, Crush, Junie, Oh My Pi and Mistral Vibe use project-root `AGENTS.md` for project installs. In Auggie and Oh My Pi, a project skill under `.claude/skills` can take precedence over a same-named one in `.agents/skills`.

Hosts that scan `.agents/skills` can see new files and updates there. That includes Codex even when omitted from `--target`. Preview the install with `--dry-run`. `SHARED_OUTPUT_UPDATE` names unselected targets whose manifests claim files the plan would change. Hosts without a manifest can still read the same files.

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
| `auggie` | Auggie 1.3.1 accepts context after tool calls but discards the continuation at Stop. Use `memory_recall` for updates. |
| `crush` | The command palette needs `user-invocable: true`. The installer adds it only in Crush’s own skills directory. Configure MCP in [crushrc](https://crush.charm.land/configuration/), which runs as Bash. |
| `hermes` | Hermes Agent uses `AppData/Local/hermes` on Windows. Trust project skills with `hermes skills trust <project>`. |
| `junie` | For isolated CLI tests, set both `HOME` and Java’s `-Duser.home` to the disposable home. Junie reads user configuration from the Java home. |
| `omp` | Oh My Pi keeps its built-in reviewer. Project agents go in `.omp/agents/`. |
| `openclaw` | Select the project as the agent workspace for project instructions. The installer accepts JSON with comments and trailing commas. Other JSON5 syntax requires manual conversion before merging. |
| `opencode` | In OpenCode 1, use `/skills` to insert `/ops-docs` even if slash completion shows no matches. Version 1.18.32 ignores `disable-model-invocation`. In OpenCode 2, type `@ops-docs` and pick the skill. Version 2.7.0 omits manual skills from the model’s automatic skill list. Treat `/name` references in workflow bodies as skill names. Only OpenCode 2 on POSIX loads the managed `plugins/agent-surface-synapse/server.js` when Synapse is selected. |
| `openhands` | Use Agent Canvas. Install at project scope for MCP. The project plugin anchors Synapse to the repository even when the backend starts elsewhere. A sandbox needs access to the configured MCP launchers and their runtimes. Canvas retains control of personal settings. Workflows trigger on `/name`. |
| `vibe` | Vibe loads fragments by server name. Your main `config.toml` takes precedence. |
| `crush`, `goose`, `opencode`, `pool`, `vscode`, `zed` | User installs write to default `~/.config/...` or `~/AppData/Roaming/...` paths and ignore `XDG_CONFIG_HOME`, `OPENCODE_CONFIG_DIR`, and redirected `%APPDATA%` (only Cline follows `%APPDATA%` on Windows). |
| `copilot`, `grok-build`, `kilo`, `kimi-code`, `pi`, `qwen-code`, `zed` | Project MCP configs (and on some hosts project skills/agents) load only in trusted folders (`grok --trust` on Grok Build; `qwen mcp approve <name>` on Qwen Code). Kilo ignores `disable-model-invocation: true` and scans `~/.claude/skills` and `~/.agents/skills` unless `KILO_DISABLE_EXTERNAL_SKILLS` is set. Kimi Code invokes workflows with `/skill:<name>` and shares `KIMI_CODE_HOME` across TUI, web, and IDE without cross-process locking (never open one session concurrently). |
| `trae`, `trae-cn`, `trae-cli` | IDE `User/mcp.json` merges only after the IDE creates its `User` directory. Co-installing `trae` and `trae-cn` can list global skills twice on CN `3.3.63`. |

## Planned and out of scope

Amp (`amp skills list --json`) and Warp (`oz agent run --skill …`) require sign-in for these checks. Both targets are pending a native session test.

Out-of-scope or retired targets (`antigravity`, `codex-plugin`, `gemini-cli`, `iflow-cli`, `roo-code`, `windsurf`, `xcode`) have no automatic cleanup; remove any leftover `~/.agent-surface/<target>-manifest.json` and its recorded files by hand.

VSCodium is an editor distribution. The retired `vscodium` target wrote editor profile files. Choose a target for the actual agent extension and remove any old `vscodium` manifest and its recorded files manually.
