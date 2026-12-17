# Grimoire Architecture

Grimoire is a read-only, stateless stdio MCP server (contract `v2.1.0`, schema `v5`) that serves large Agent-Skill packs on demand. The server reads one self-contained `node:sqlite` FTS5 index built at install time from checked-out skill packs and exposes two local tools (`grimoire_search`, `grimoire_get`) without a background daemon, network access, code execution, or embeddings.

Tool schemas, DTOs, limits, and error codes live in [api-contract.md](api-contract.md) (mirrored by `src/contract.ts`). Physical DDL lives in [schema.sql](schema.sql) (mirrored by `src/model.ts`).

## Source tree and dependencies

```text
mcps/grimoire/
  skills/            27 first-party specialist skills (pack: agent-surface-specialists)
  src/
    contract.ts      Zod tool inputs, DTOs, limits, status codes, buildServerInstructions (pure)
    model.ts         SCHEMA_SQL (v5), id codec, row mappers, deriveCategory + CATEGORY_ALIASES (pure)
    namespace.ts     GRIMOIRE_DIR or ~/.grimoire -> index.sqlite
    store.ts         Read-only SQLite reader: two-tier BM25 search, browse, get, stat-identity reopen
    tools.ts         2 tool definitions (grimoire_search, grimoire_get) and store dispatch
    server.ts        Stdio MCP server (bin: grimoire-server)
    indexer.ts       Build-time writer (bin: grimoire-index); not imported by server
    served-packs.ts  Reads served_by: ["grimoire"] packs from src/registry/optional-services.json
  schema.sql         Canonical DDL mirror of model.ts SCHEMA_SQL
  install.mjs        Compiles, links shims into ~/.local/bin, and invokes served-packs -> indexer
  test/              contract, model, indexer, store, server, packaging, served-packs, eval, acceptance
```

Runtime dependency direction is one-way: `server -> tools -> store -> model -> contract` (with `store` reading `namespace`). Build-time `indexer` (`served-packs -> indexer -> model, contract, namespace`) is the only writer and is never imported by `server`.

## Data model and storage invariants

`~/.grimoire/index.sqlite` (mode `0600`) is a derived build artifact, never migrated in place. Its tables and virtual tables are defined in [schema.sql](schema.sql): `skills`, `skill_files` (`ON DELETE CASCADE`), `index_meta` (`schema_version`), `skills_fts`, and `skills_files_fts`.

- **External-content FTS5 column parity**: `skills` is a standard rowid table. The FTS5 columns `name`, `description`, and `body` on `skills_fts` and `files_index` on `skills_files_fts` must match the exact column names on `skills`, because external-content FTS5 resolves originals via `SELECT <col> FROM skills WHERE rowid=?`. Because the index is write-once, `indexer.ts` populates both FTS tables directly without sync triggers.
- **Stable IDs**: `extId(pack, name)` formats `<pack>:<skillName>` and `decId(id)` splits on the first `:`. Both segments must match `^[a-z0-9][a-z0-9-]*$`. IDs are content-independent and stay stable across rebuilds.
- **Derived categories**: `deriveCategory(name)` maps the leading `-`-delimited token of the skill name through `CATEGORY_ALIASES` (`re -> reverse`, `solve -> ctf`) against the fixed set below; unmatched tokens map to `other`. Every row records `category_source = 'derived'` because packs ship no authoritative taxonomy.

| Group | Tokens |
|---|---|
| First-party prefixes | `arch`, `boot`, `ctf`, `dev`, `lint`, `ops`, `qa`, `ship`, `verify`, `workflow` |
| Action & security verbs | `analyzing`, `auditing`, `building`, `collecting`, `conducting`, `configuring`, `creating`, `deploying`, `designing`, `detecting`, `exploiting`, `hardening`, `hunting`, `implementing`, `investigating`, `managing`, `monitoring`, `performing`, `responding`, `reverse`, `reviewing`, `scanning`, `testing`, `writing` |

- **Symlink refusal**: `findSkillDirs` skips `.git` and directory symlinks (`Dirent.isDirectory()` is false for symlinks), `listSupportingFiles` collects only regular files, and `lstatSync` skips any symbolic `SKILL.md` (`reason: "symbolic SKILL.md"`). Non-UTF-8 supporting files are omitted from `skill_files`, manifests, and `files_index`.
- **Atomic publish and reopen**: `buildIndex` writes `index.sqlite.tmp.<pid>`, sets mode `0600` (`chmodSync`), and publishes with a single `renameSync` over `index.sqlite`. Any build error removes the temp file and leaves the prior index byte-identical. At runtime, `Store` caches a read-only handle keyed by `dev:ino:size:mtimeNs` (`statSync(..., { bigint: true })`) and reopens automatically when the file is replaced.
- **Staleness checks**: `store.indexStatus()` checks only file presence (`INDEX_MISSING`), readability, and `index_meta.schema_version === 5` (`INDEX_STALE`). It holds no repo dependency and compares no git pins or working-tree hashes.

## Retrieval and evaluation gates

Keyword search tokenizes `query` on whitespace and `/ , ; |`, drops common English filler words while keeping all-caps identifiers (such as `CAN` or `IT`), and `OR`-joins terms so an unmatched word never discards a candidate.

- **Primary tier (`skills_fts`)**: scores `(name, description, body)` with `-bm25(skills_fts, 20.0, 8.0, 0.25)`.
- **Secondary tier (`skills_files_fts`)**: indexes supporting-file paths and ATX H1-H3 Markdown headings outside fenced code blocks (capped at 4,096 chars), scored as `-bm25(skills_files_fts) * 0.5`. Primary hits always rank above files-only hits (`main_hit DESC, score DESC, file_score DESC, s.id ASC`), keeping large companion trees from diluting `SKILL.md` length normalization.
- **Exact bare-name boost**: When the trimmed lowercase query is a valid slug matching exactly one indexed skill name (within `pack` if filtered), that skill is promoted to rank 1.
- **CI retrieval floors** (`test/eval.test.ts`):
  - Fixture queries: `hit@5 == 1.0`, `MRR >= 0.8`, no negative ranked first.
  - Real `hack-skills` pack (30 reviewed queries): `HIT5_FLOOR = 0.85`, `MRR_FLOOR = 0.75` (baseline: hit@1 23/30, hit@5 0.967, MRR 0.836).
  - Sentence-shaped reworded queries (7 cases): all in top-5, `>= 4` at rank 1.
  - Cross-pack regression suite (`test/fixtures/queries/held-out.json`, 52 cases across all served packs): `useful@5 >= 0.85` and `direct@5 >= 0.80` on covered cases (see [skill-evaluation.md](../../docs/contracts/skill-evaluation.md) for evaluation rules).
  - First-party single-call budget: every `agent-surface-specialists` `grimoire_get` response must serialize to `<= 11,500` bytes.
  - Expected skips: `EXPECTED_SKIPS` is empty (`[]`), so any broken frontmatter or unexpected skip fails CI without pinning total skill counts across submodule updates.

## Distribution and check invariants

`src/registry/optional-services.json` registers `grimoire` as a required `first_party` stdio MCP (`~/.local/bin/grimoire-server`), wired across all 23 MCP-capable targets. Each served pack sets `served_by: ["grimoire"]` (plus optional `index_root`, `include_skills`, and `exclude_skills`).

`npm run check` (`src/compiler/check.mjs`) enforces:

- `checkServedBy`: `served_by` must be non-empty and name only `first_party: true` `kind: "mcp"` services; each served pack must be `kind: "source-pack"`, declare no `skill_roots`, and not collide with any native `skill-pack` or `behavior-pack` catalog; a `commit` pin is required whenever `first_party !== true`.
- Unique procedure names across first-party `skills/`, `commands/`, and `mcps/grimoire/skills/`.

First-party `mcps/grimoire/skills/` is tracked directly in-repo. External packs live as Git submodules under `external/`, where each pack's `LICENSE` stays in its checkout; `.npmignore` includes 4 external Grimoire packs (`diagram-design`, `hack-skills`, `open-code-review`, `rev-skills`) in the private npm tarball alongside `mcps/grimoire/skills/`.

## Security and guardrails

- `Store` opens `index.sqlite` read-only and never writes; `grimoire_get` reads only database rows and never touches the filesystem.
- External packs are reviewed before registration. Tool results return `structuredContent` plus a pure JSON mirror in `content[0].text` (with `SEARCH_GET_HINT` in `content[1].text` on non-empty search hits), with no source or license metadata appended.
- Server instructions and tool descriptions require checking each hit against the task and abstaining when none fits.
- Out of scope: runtime writes in `Store`, mirroring served packs into native skill catalogs, network fetches, or skill execution.

## Open revisit triggers

- **Hybrid or embedding retrieval**: build only if a CI retrieval floor fails or paraphrase misses justify the dependency and index cost.
- **`resource_link` tool outputs**: adopt only after MCP host support stabilizes across supported targets.
- **Binary supporting files**: omitted by design because `grimoire_get` serves UTF-8 text; revisit only if a served skill requires images or archives through Grimoire.
- **Stale index after pin bump**: `indexStatus()` checks only schema version, so operators must rerun `npm run install:grimoire` after pulling submodule updates; revisit if missed rebuilds cause recurring retrieval failures.
