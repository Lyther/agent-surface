# Cline

Native target for Cline CLI and IDE extensions (VS Code, Cursor, Devin Desktop) at user and project scopes (`--dest` relocates relative paths). See [docs/reference/targets.md](../../reference/targets.md) for category selection and shared MCP/external-pack rules.

## Outputs

- **Skills & `/<name>` explicit commands** (`commands/*/SKILL.md` and `commands/*.md` rendered with `disable-model-invocation: true`, plus external skills): `~/.cline/skills/<name>/SKILL.md` (user), `.cline/skills/<name>/SKILL.md` (project)
- **Rules**: `~/Documents/Cline/Rules/agent-surface.md` (user; plus relocated OS `Documents` / OneDrive handling below), `.clinerules/agent-surface.md` (project)
- **Configured Agents** (6 roles, YAML): `~/.cline/agents/<name>.yaml` (user), `.cline/agents/<name>.yaml` (project)
- **Project ignore**: `.clineignore` (project only; deprecated upstream, kept until Cline ships a replacement)
- **MCP merge** (user scope only): shared `~/.cline/data/settings/cline_mcp_settings.json` plus per-IDE `globalStorage/saoudrizwan.claude-dev/settings/cline_mcp_settings.json` for VS Code, Cursor, and Devin Desktop where Cline is installed

## Runtime notes

- **Relocated `Documents` rules**: Cline CLI and the SDK extension (4.1+) read `~/Documents/Cline/Rules`, while the pre-SDK extension (3.x and most 4.x) reads the OS `Documents` folder (`MyDocuments` on Windows, `xdg-user-dir DOCUMENTS` on Linux).
- When OS `Documents` lives elsewhere under `$HOME`, user installs write both copies, or only the relocated copy when it is `$HOME` or a OneDrive `Documents` folder that the SDK also scans, preventing double-loading. Folders outside `$HOME` emit `DOCUMENTS_OUTSIDE_HOME` with no second copy; if `Documents` moves between installs, the old managed copy is retired once the replacement writes.
- **Shared vs IDE MCP routes**: Only the CLI and SDK extension read `~/.cline/data/settings/cline_mcp_settings.json`; pre-SDK extensions read their IDE's `globalStorage`. The installer merges into an IDE route only when `~/.vscode/extensions`, `~/.cursor/extensions`, or `~/.devin/extensions` contains an active `saoudrizwan.claude-dev-*` folder (custom extension directories are not detected).
- On Windows, scope-derived installs honor `%APPDATA%`; explicit `--dest` installs relocate `AppData/Roaming`.
- **Configured Agents vs built-in delegation**: `.cline/agents/*.yaml` files omit `tools`, so Cline grants every built-in tool. Cline's built-in `spawn_agent` tool is runtime behavior needing no config file. Hooks, plugins, cron schedules, connectors, provider settings, and agent-team state stay user- or runtime-owned and are not generated.
- Do not launch Cline qualification probes from inside an active Cline session, because the nested process inherits hub state.

## Qualification & references

- Cline CLI `3.0.46` (2026-07-25): called Synapse (`lock_list`) and Grimoire (`grimoire_search`) through the generated MCP config under auto-approval. Running Cursor extension hosts reloaded the globalStorage MCP config, though extension-originated tool calls remain untested.
- [Cline config](https://docs.cline.bot/getting-started/config) · [Cline rules](https://docs.cline.bot/customization/cline-rules) · [Cline skills](https://docs.cline.bot/customization/skills) · [Cline subagents](https://docs.cline.bot/features/subagents)
