# grimoire

Read-only stdio MCP server (contract `v2.2.0`, schema `v7`, Node `>= 22.17`, `node:sqlite`) that serves large Agent-Skill packs on demand from a local SQLite FTS5 index (`~/.grimoire/index.sqlite`, override via `GRIMOIRE_DIR`), keeping large catalogs out of startup context.

## Build, install, and test

```sh
npm run install:grimoire        # compile, link grimoire-server + grimoire-index into ~/.local/bin, build index
npm --prefix mcps/grimoire test # contract, indexer, store, server, and retrieval-floor suites
```

`agent-surface install` wires `~/.local/bin/grimoire-server` in [supported MCP scopes](../../docs/targets.md). It rebuilds the server and its index when the server's sources or the served packs changed after the last build.

## Served packs

`src/served-packs.ts` indexes every `kind: "source-pack"` entry with `served_by: ["grimoire"]` in `src/registry/optional-services.json`: the first-party `agent-surface-specialists` pack (16 skills under `mcps/grimoire/skills/`) plus 13 external submodules (`about-security`, `anthropics-skills`, `cloudflare-skills`, `diagram-design`, `docker-skills`, `getsentry-skills`, required `hack-skills`, `impeccable`, `open-code-review`, `playwright-cli`, required `rev-skills`, `supabase-agent-skills`, and `vercel-agent-skills`).

A full git checkout with initialized submodules indexes all 14 packs. The private npm tarball (`.npmignore`) bundles `agent-surface-specialists` plus 4 external packs (`diagram-design`, `hack-skills`, `open-code-review`, `rev-skills`).

## Catalog types

Grimoire classifies each indexed document as `skill` (the default), `mcp` (an MCP server list), or `tool` (a tool list). To classify a list, add a field to its `SKILL.md` frontmatter.

```yaml
metadata:
  grimoire-type: mcp
```

An invalid explicit type stops the build and leaves the previous index intact. A document retains its canonical ID and derived topic category. A list and its companion files form one read-only entry. Grimoire never installs or launches listed software.

The installer also indexes any local `mcps/grimoire/private-skills/` overlay under the `agent-surface-private` pack. Git and npm exclude that directory. A checkout without the overlay may have no MCP or tool lists. The indexer reports the number of documents of each type after a successful build.

## Tools and contract

Both tools set `readOnlyHint: true` and never mutate state. Machine-readable Zod schemas and limits live in `src/contract.ts`; SQLite DDL lives in [schema.sql](schema.sql).

Every response returns typed `structuredContent` plus a pure JSON mirror in `content[0].text`. Non-empty `grimoire_search` responses append a hint to read the full entry and its file manifest in `content[1].text`.

The first line of the server instructions fits within 250 characters. It tells the agent to open a known specialist directly with `grimoire_get`, or to use short English keywords and product names with `grimoire_search`, check the description and open a fitting match. On a miss, the agent can retry in the source language. Some hosts defer the tool definitions, so the [native rule](../../rules/tool.md) also names Grimoire as the place to look when no native skill fits.

The next line summarizes topics from `index.sqlite` when available. First-party domains precede sorted external pack labels. The private overlay stays out of the summary. Only topics that fit within the 4,096-character instruction budget appear. Browse without a query for the complete index.

### `grimoire_search`

```ts
grimoire_search({
  query?: string,    // 1..512 chars; omit to browse
  k?: number,        // 1..50, default 8
  type?: "skill" | "mcp" | "tool", // search or browse, all types by default
  pack?: string,     // slug: ^[a-z0-9][a-z0-9-]*$
  category?: string, // browse-only; aliases: re -> reverse, solve -> ctf
  cursor?: string,   // browse-only opaque base64url token
})
```

Each hit and full `grimoire_get` entry includes its `type`. For example, `grimoire_search({ type: "mcp" })` browses MCP lists, and `grimoire_search({ query: "editor", type: "tool" })` searches tool lists. Repeat the same filters when following a cursor.

With `query`, Grimoire tokenizes on whitespace, NUL, and ASCII/CJK punctuation, segments Han characters for CJK substring and mixed CJK/ASCII matching, drops common English filler words (keeping all-caps tokens), and `OR`-joins terms across two BM25 tiers: `skills_fts(name, description, tags, body)` weighted `(20.0, 8.0, 3.0, 0.25)` above `skills_files_fts(files_index)` (`* 0.5`). An exact unique bare skill slug boosts to rank 1. Passing `category` or `cursor` with `query` returns `INVALID_INPUT`.

Without `query`, Grimoire browses in deterministic canonical `id` order (`<pack>:<skillName>`) with optional `type`, `pack` and derived `category` filters. Pages cap at `8,192` serialized bytes (`BROWSE_MAX_BYTES`) and continue via `nextCursor`.

### `grimoire_get`

```ts
grimoire_get({
  id: string,           // unique bare "<skillName>" or canonical "<pack>:<skillName>"
  path?: string,        // 1..1024 chars; exact manifest path (<= 256 KiB inline)
  paths?: string[],     // 1..20 unique paths, <= 256 KiB combined
  offset?: number,      // integer >= 0 on a UTF-8 char boundary (8 KiB window slice)
  filesOffset?: number, // integer >= 0; paginates oversized inline manifests (> 2048 B)
})
```

Passing `id` alone returns `bodyBytes`, verbatim `body`, derived `category`, and an inline file manifest (paged via `filesOffset` when over `2,048` bytes). Incompatible option pairs (`path` + `paths`, `paths` + `offset`, or `filesOffset` with `path`/`paths`/`offset`), ambiguous bare names, inline payloads over `256 KiB` without `offset`, and mid-codepoint offsets return `INVALID_INPUT`. Unknown IDs or paths absent from the skill's manifest return `NOT_FOUND`.

### Error channels

Strict Zod validation rejects bad types or unknown keys before handlers run (`isError: true`, JSON-RPC `-32602`). Handler errors return `isError: false` with `{ status, hint }`, where `status` is `INDEX_MISSING`, `INDEX_STALE`, `NOT_FOUND`, or `INVALID_INPUT`. Index checks run first; `INDEX_STALE` triggers when the file is unreadable or `index_meta.schema_version != 7`.

## Indexing and security invariants

`grimoire-index` is the sole writer and is never imported by `grimoire-server`. It builds `index.sqlite.tmp.<pid>` (mode `0600`) and publishes with one atomic `renameSync`, leaving any existing index intact if a build fails. At runtime, `Store` opens `index.sqlite` read-only, never touches the filesystem during `grimoire_get`, and reopens automatically when `dev:ino:size:mtimeNs` changes.

Symlinked directories and symbolic `SKILL.md` files are skipped; non-UTF-8 supporting files are omitted from `skill_files` and manifests. `npm --prefix mcps/grimoire test` enforces retrieval floors (`test/eval.test.ts`: fixture `hit@5 == 1.0`, `hack-skills` `hit@5 >= 0.85` / `MRR >= 0.75`, cross-pack held-out `useful@5 >= 0.85` / `direct@5 >= 0.80`) and keeps every first-party `grimoire_get` payload `<= 11,500` bytes.
