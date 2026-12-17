# GitHub Copilot

Native target for GitHub Copilot CLI in default `~/.copilot` (`COPILOT_HOME` is not followed) and project `.github/`. User installs also write the shared VS Code Local-agent profile instruction file (Copilot Agent Host reads `~/.copilot/copilot-instructions.md` and is unqualified here). See [docs/reference/targets.md](../../reference/targets.md) for category selection and shared MCP/external-pack rules.

## Outputs

- **Skills & explicit commands** (`disable-model-invocation: true`, invoked as `/<name>`): `~/.copilot/skills/<name>/SKILL.md` (user), `.github/skills/<name>/SKILL.md` (project)
- **Custom agents** (6 roles): `~/.copilot/agents/<name>.agent.md` (user), `.github/agents/<name>.agent.md` (project)
- **Instructions**: `~/.copilot/copilot-instructions.md` and VS Code user `prompts/agent-surface.instructions.md` (`applyTo: "**"`, shared with `vscode`) at user scope; `.github/copilot-instructions.md` at project scope
- **MCP merge** (`mcpServers` entries with `"type": "stdio"`): `~/.copilot/mcp-config.json` (user), `.mcp.json` (project)

## Runtime notes

- Project `.mcp.json` loads only after the folder is trusted in `~/.copilot/config.json` (`trustedFolders`).
- Custom agents omit `tools`, which Copilot treats as enabling every available tool.
- Copilot CLI has no persistent allow-all config key; headless autonomous runs must pass `--allow-all` (or `COPILOT_ALLOW_ALL=true`).

## Qualification & references

- Copilot CLI `1.0.98`: `copilot mcp list` printed `No MCP servers configured.` for a project `.mcp.json` until the folder was added to `trustedFolders` in `~/.copilot/config.json`.
- [CLI configuration directories](https://docs.github.com/en/copilot/reference/copilot-cli-reference/cli-config-dir-reference) · [Custom agents](https://docs.github.com/en/copilot/how-tos/copilot-cli/use-copilot-cli/invoke-custom-agents)
