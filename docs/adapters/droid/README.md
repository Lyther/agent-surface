# Droid Adapter

Droid support targets Factory's current `.factory/` project/user surfaces.

## Outputs

- `skills/*/SKILL.md` -> `.agents/skills/<name>/SKILL.md`, the shared root Droid reads alongside `.factory/skills`
- `commands/*.md` -> `.factory/commands/<command>.md`
- `rules/*.md` -> `AGENTS.md` for project installs, `.factory/AGENTS.md` for user installs
- `subagents/*.md` -> `.factory/droids/<name>.md`
- first-party Synapse and Grimoire MCP wiring -> `.factory/mcp.json`
- optional external MCP wiring -> `.factory/mcp.json` only when explicitly requested
- optional external skill packs -> `.agents/skills/<skill>/...`

Canonical skills use Droid's automatic skill discovery. Available high-impact workflows stay commands.

Each command carries its source description as frontmatter, which Droid shows in its slash suggestions; without it Droid shows the body's first line. On Droid 0.244.0 (macOS arm64, user scope, `--category development`), `droid.list_commands` over `droid exec --input-format stream-jsonrpc` lists the five commands with their descriptions, where it listed each as `## OBJECTIVE` before. No message was sent to a model.

## External Packs

The Droid adapter wires selected optional upstream projects instead of leaving their submodules inert:

- `synapse` and `grimoire` are rendered by default as the first-party local MCP servers.
- External packs are copied into `.agents/skills/` by category: `archify` with `--category external`. Specialist first-party skills (`packs/agent-surface/skills/`) and Grimoire-served external `source-pack` catalogs (`sanyuan-skills`, `diagram-design`, `no-ai-slop`, `open-code-review`, `supabase-agent-skills`, `vercel-agent-skills`, `impeccable`, `anthropics-skills`, `playwright-cli`, `getsentry-skills`, `cloudflare-skills`, `docker-skills`, `codex-redteam-mode`, `rev-skills`, `hack-skills`) are served on demand via Grimoire (`grimoire`) rather than emitted into Droid skill roots by default. The general sync copies no external skill packs.

The adapter does not copy whole upstream repositories into Droid output. It copies native skill directories and the MCP registration needed for Droid to use them.

Generated droids list no tools and no model, so each runs with all tools on the parent's model. The explorer and worker are not generated: a custom droid replaces Droid's same-named built-in, which runs on the light or medium subagent model, with one on the parent's model.

External skill directories are optional: they render only when the corresponding `external/*` submodule checkout is present.
