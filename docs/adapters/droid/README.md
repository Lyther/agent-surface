# Factory Droid

Native target for Factory Droid at user (`~`) and project (`.`) scopes. See [docs/reference/targets.md](../../reference/targets.md) for category selection and shared MCP/external-pack rules.

## Outputs

- **Skills & explicit commands** (`disable-model-invocation: true`): `~/.agents/skills/<name>/SKILL.md` (user), `.agents/skills/<name>/SKILL.md` (project)
- **Rules**: `~/.factory/AGENTS.md` (user), `AGENTS.md` (project)
- **Custom droids** (4 roles: `researcher`, `reviewer`, `specifier`, `verifier`): `~/.factory/droids/<name>.md` (user), `.factory/droids/<name>.md` (project)
- **MCP merge** (`mcpServers`): `~/.factory/mcp.json` (user), `.factory/mcp.json` (project)
- **Synapse hook merge**: `~/.factory/hooks.json` / `.factory/hooks.json` (top-level `PostToolUse`), or `~/.factory/settings.json` / `.factory/settings.json` (`hooks.PostToolUse`) when `settings.json` already defines `hooks` and `hooks.json` is absent

## Runtime notes

- Droid reads `.agents/skills` alongside `.factory/skills` and deduplicates by name, so `agent-surface` writes to the shared `.agents/skills` root and retires earlier managed `.factory/skills` copies on upgrade.
- Only 4 custom droids are generated: `explorer` and `worker` are excluded so Droid keeps its built-in `explorer` (light model) and `worker` (medium model). Generated droids omit `tools` and `model`, inheriting all session tools on the parent model.
- External skill directories render only when their `external/*` submodule checkout is present.

## Qualification & references

- Droid `1.6.0` (2026-11-07): passed headless Synapse `PostToolUse` hook acceptance (`droid exec`; see [mcps/synapse/README.md](../../../mcps/synapse/README.md)).
- Droid `1.12.1` (2026-11-15): resolver inspection confirmed built-in `explorer` and `worker` route to light/medium subagent models while custom droids use the parent model.
- Droid `1.28.0`: binary inspection confirmed Droid parses `disable-model-invocation` into `disableModelInvocation` and filters flagged skills out of model-invocable lists.
- [Factory documentation](https://docs.factory.ai/)
