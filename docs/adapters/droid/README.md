# Droid Adapter

Droid support targets Factory's current `.factory/` project/user surfaces.

## Outputs

- `skills/*/SKILL.md`, `commands/*.md`, and `commands/*/SKILL.md` -> `.agents/skills/<name>/SKILL.md`, the shared root Droid reads alongside `.factory/skills` (manual commands set `disable-model-invocation: true`)
- `rules/*.md` -> `AGENTS.md` for project installs, `.factory/AGENTS.md` for user installs
- `subagents/*.md` -> `.factory/droids/<name>.md`
- first-party Synapse and Grimoire MCP wiring -> `.factory/mcp.json`
- optional external MCP wiring -> `.factory/mcp.json` only when explicitly requested
- optional external skill packs -> `.agents/skills/<skill>/...`

Canonical skills and explicit-only manual commands share `.agents/skills/<name>/SKILL.md`, with manual commands carrying `disable-model-invocation: true` (historical pre-unification checks verified descriptions on `.factory/commands` with Droid `0.244.0`). Binary inspection of Droid 1.28.0 confirms it parses `disable-model-invocation` into `disableModelInvocation` and filters flagged skills out of model-invocable skill lists.

## External Packs

The Droid adapter wires selected optional upstream projects instead of leaving their submodules inert:

- `synapse` and `grimoire` are rendered by default as the first-party local MCP servers.
- External packs are copied into `.agents/skills/` by category: `archify` and `sanyuan-skills` (excluding `code-review-expert`) with `--category external`, and `no-ai-slop` with `--category development`. Specialist first-party skills (`packs/agent-surface/skills/`) and Grimoire-served external `source-pack` catalogs (`diagram-design`, `open-code-review`, `supabase-agent-skills`, `vercel-agent-skills`, `impeccable`, `anthropics-skills`, `playwright-cli`, `getsentry-skills`, `cloudflare-skills`, `docker-skills`, `rev-skills`, `hack-skills`) are served on demand via Grimoire (`grimoire`) rather than emitted into Droid skill roots by default. The general sync copies no external skill packs.

The adapter does not copy whole upstream repositories into Droid output. It copies native skill directories and the MCP registration needed for Droid to use them.

Generated droids list no tools and no model, so each runs with all tools on the parent's model. The explorer and worker are not generated: a custom droid replaces Droid's same-named built-in, which runs on the light or medium subagent model, with one on the parent's model.

External skill directories are optional: they render only when the corresponding `external/*` submodule checkout is present.
