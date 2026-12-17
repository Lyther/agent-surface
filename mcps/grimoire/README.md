# grimoire

Read-only stdio MCP server that serves large Agent-Skill packs on demand from a local SQLite FTS5 index, keeping large catalogs out of startup context.

- **Docs**: [architecture.md](architecture.md) · [api-contract.md](api-contract.md)
- **Runtime**: TypeScript, `@modelcontextprotocol/sdk` (`>=1.24.0 <2`), `node:sqlite`, `zod`, `yaml`; Node `>=22.17.0`.
- **Index**: `~/.grimoire/index.sqlite` (schema v5, mode `0600`; override directory with `GRIMOIRE_DIR`).

## Served packs

Grimoire indexes every `kind: "source-pack"` entry configured with `served_by: ["grimoire"]` in `src/registry/optional-services.json`:

- **First-party (1 pack)**: `agent-surface-specialists` (27 skills under `mcps/grimoire/skills/`).
- **External submodules (12 packs)**: `rev-skills`, `hack-skills`, `open-code-review`, `diagram-design`, `supabase-agent-skills`, `vercel-agent-skills`, `impeccable`, `anthropics-skills`, `playwright-cli`, `getsentry-skills`, `cloudflare-skills`, and `docker-skills`.

A full Git checkout with initialized submodules indexes all 13 packs. The private npm tarball (`.npmignore`) bundles `agent-surface-specialists` plus 4 external packs (`diagram-design`, `hack-skills`, `open-code-review`, `rev-skills`), so tarball installs expose a smaller catalog.

## Tools

All tools are read-only (`readOnlyHint: true`). See [api-contract.md](api-contract.md) for schemas, limits, and error codes.

| Tool | Role |
|---|---|
| `grimoire_search` | Two-tier BM25 keyword search (with exact bare-name rank-1 boost) or cursor-paginated browse when `query` is omitted. |
| `grimoire_get` | Fetch one skill body (`bodyBytes`) + bounded manifest, paginate large manifests (`filesOffset`), read supporting UTF-8 files (`path` / `paths`), or read UTF-8-safe 8 KiB slices (`offset`). |

Every response returns typed `structuredContent` plus a pure JSON mirror in `content[0].text`. Non-empty `grimoire_search` responses append `SEARCH_GET_HINT` (`Call grimoire_get(id) to get full procedures.`) as `content[1].text` so text-only callers can still parse `content[0].text` directly.

Server `instructions` line 1 (`<= 250` chars) dynamically lists `agent-surface-specialists` domains first, followed by installed external pack labels (`-(?:agent-)?skills$` trimmed) read from `index.sqlite`.

Non-UTF-8 supporting files (such as images or archives) stay out of the index and skill manifests. Missing or unreadable/outdated indexes return `INDEX_MISSING` or `INDEX_STALE` with a rebuild hint.

## Build, install, and test

```sh
# From repo root: compile, link grimoire-server + grimoire-index into ~/.local/bin, and build ~/.grimoire/index.sqlite
npm run install:grimoire

# Run the Grimoire test and retrieval-eval suite
npm --prefix mcps/grimoire test
```

Point any MCP host at the stdio launcher `~/.local/bin/grimoire-server` (wired automatically across all 23 MCP-capable targets by `agent-surface install`). Rerun `npm run install:grimoire` after updating submodules or changing schema version; the indexer writes a temp file and publishes it with one atomic rename, leaving any existing index intact if a build fails.
