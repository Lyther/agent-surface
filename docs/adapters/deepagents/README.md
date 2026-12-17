# Deep Agents Code

Target for Deep Agents Code (`dcode`, PyPI [`deepagents-code`](https://pypi.org/project/deepagents-code/)); unrelated to deprecated `deepagents-cli` or `mda`. Supports user (`~/.deepagents/<agent>/`, where `<agent>` defaults to `agent` and can be set with `--agent <name>`) and project (`.deepagents/`) scopes. See [docs/reference/targets.md](../../reference/targets.md) for category selection and shared MCP/external-pack rules.

## Outputs

- **Skills & explicit commands** (`skills/` and `commands/`; explicit commands set `disable-model-invocation: true`): `~/.deepagents/<agent>/skills/<name>/SKILL.md` (user), `.deepagents/skills/<name>/SKILL.md` (project)
- **Rules**: `~/.deepagents/<agent>/AGENTS.md` (user), `.deepagents/AGENTS.md` (project; leaves repo-root `AGENTS.md` user-owned)
- **Subagents** (6 roles): `~/.deepagents/<agent>/agents/<name>/AGENTS.md` (user), `.deepagents/agents/<name>/AGENTS.md` (project)
- **MCP merge** (`mcpServers`): `~/.deepagents/.mcp.json` (user), `.deepagents/.mcp.json` (project; installs not rooted at `$HOME` set `SYNAPSE_ROOTS="ignore"` on `synapse`)

## Runtime notes

- Subagent files accept `name`, `description`, optional `model`, and prompt body with no per-subagent tool allowlist, so every role inherits session tools. Enforcement of `disable-model-invocation: true` remains unproven.
- `dcode` mounts MCP servers through FastMCP's proxy, which advertises MCP roots it cannot serve outside a request. Project installs add `SYNAPSE_ROOTS="ignore"` because `dcode` starts trusted project servers in the session directory; user-level servers start in `dcode`'s server work directory, so user-scope Synapse fails closed and does not connect (use a project install for Synapse).

## Qualification & references

- `dcode` `0.1.86` (macOS arm64, 2026-10-19, `get_mcp_tools`): project config connected Synapse (7 tools) and Grimoire (4 tools under Grimoire v1; live Grimoire v2.1 exposes 2 tools), while user config connected only Grimoire.
- [Deep Agents Code overview](https://docs.langchain.com/oss/python/deepagents/code/overview) · [Data locations](https://docs.langchain.com/oss/python/deepagents/code/data-locations) · [MCP tools](https://docs.langchain.com/oss/python/deepagents/code/mcp-tools)
