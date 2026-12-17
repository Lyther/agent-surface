# Grimoire API Contract (`v2.1.0`)

Canonical tool, DTO, status, and limit specification for the Grimoire stdio MCP server (`@modelcontextprotocol/sdk`). `src/contract.ts` (Zod) is the machine-readable mirror; `src/tools.ts` registers the tools; `src/store.ts` produces the DTOs.

`InitializeResult` advertises `name: "grimoire"`, `version: CONTRACT_VERSION` (`"2.1.0"`), and dynamic `instructions` whose first line (`<= 250` chars) lists `agent-surface-specialists` domains first, followed by alphabetically sorted installed external pack labels (`-(?:agent-)?skills$` trimmed).

## Conventions

- Both tools set `annotations: { readOnlyHint: true }` and never mutate state.
- Every response returns typed `structuredContent` plus a pure JSON text mirror in `content[0].text`. Non-empty `grimoire_search` responses append `SEARCH_GET_HINT` (`Call grimoire_get(id) to get full procedures.`) as `content[1].text` so text-only callers can always parse `content[0].text` as JSON.
- Two distinct error channels apply:
  - **Protocol schema errors**: strict Zod objects (`additionalProperties: false`) reject wrong types, missing required fields, unknown keys, or out-of-range values before reaching handlers (`isError: true`, JSON-RPC `-32602`).
  - **Semantic statuses**: handler results always carry `status: "ok" | "INDEX_MISSING" | "INDEX_STALE" | "NOT_FOUND" | "INVALID_INPUT"` with `isError: false`. Non-`ok` responses return `{ status, hint }` only.
- `SKILL.md` bodies are served verbatim after frontmatter separation; supporting files are served byte-for-byte as indexed UTF-8 text.

## Shared types

```ts
type SkillId  = string; // "<pack>:<skillName>", both slugs: ^[a-z0-9][a-z0-9-]*$
type SkillRef = string; // unique bare "<skillName>" or canonical "<pack>:<skillName>"
type Status   = "ok" | "INDEX_MISSING" | "INDEX_STALE" | "NOT_FOUND" | "INVALID_INPUT";

interface FileManifestEntry { path: string; size: number /* UTF-8 bytes */ }
interface FileEntry         { path: string; content: string; size: number /* UTF-8 bytes */ }
interface SkillHit          { id: SkillId; description: string /* full, <= 1024 chars */ }

interface SkillFull {
  id: SkillId;
  pack: string;
  name: string;
  description: string;
  bodyBytes: number;
  body: string;
  category: string;
  categorySource: "derived";
  files: FileManifestEntry[]; // inline preview <= 2048 B; full list for small skills
  totalFiles?: number;        // present only when inline manifest is paged
  nextFilesOffset?: number;   // pass to grimoire_get({ id, filesOffset }) for next page
}

interface WindowSlice {
  id: SkillId;
  path?: string;       // present when slicing a supporting file
  size: number;        // total UTF-8 byte length of full body or file
  offset: number;      // starting UTF-8 byte offset of this slice
  content: string;     // <= 8192-byte UTF-8-safe slice
  nextOffset?: number; // present while more bytes remain
}

interface ManifestSlice {
  id: SkillId;
  totalFiles: number;
  filesOffset: number;
  files: FileManifestEntry[]; // bounded to 8192 bytes serialized
  nextFilesOffset?: number;
}
```

## Tools

### `grimoire_search`

```ts
grimoire_search(input: {
  query?: string;    // 1..512 chars; omit to browse
  k?: number;        // integer 1..50, default 8
  pack?: string;     // slug matching ^[a-z0-9][a-z0-9-]*$
  category?: string; // 1..64 chars, browse-only; aliases: re -> reverse, solve -> ctf
  cursor?: string;   // non-empty opaque base64url token, browse-only
}) -> { status: "ok"; hits: SkillHit[]; nextCursor?: string } | { status; hint }
```

- **Keyword mode** (`query` provided): two-tier BM25 over `skills_fts(20.0, 8.0, 0.25)` and `skills_files_fts(files_index)` (`* 0.5`), with exact bare-name rank-1 boost when a slug matches one skill. Filler words are dropped (all-caps words kept); whitespace and `/ , ; |` split terms. Passing `category` or `cursor` with `query` returns `INVALID_INPUT`.
- **Browse mode** (`query` omitted): deterministic canonical `id` order with optional `pack` and derived `category` filters (`CATEGORY_ALIASES`: `re -> reverse`, `solve -> ctf`). Every page fits inside `8,192` bytes serialized, advancing `nextCursor` from the last emitted hit so pagination never drops entries.

### `grimoire_get`

```ts
grimoire_get(input: {
  id: SkillRef;         // unique bare "<skillName>" or canonical "<pack>:<skillName>"
  path?: string;        // 1..1024 chars; exact manifest path
  paths?: string[];     // 1..20 entries (each 1..1024 chars), deduped, <= 256 KiB combined
  offset?: number;      // integer >= 0 on a valid UTF-8 character boundary
  filesOffset?: number; // integer >= 0; 0-based manifest entry offset
})
  -> { status: "ok"; skill: SkillFull }      // id alone
   | { status: "ok"; file: FileEntry }       // id + path (<= 256 KiB inline)
   | { status: "ok"; files: FileEntry[] }    // id + paths (1..20, <= 256 KiB combined)
   | ({ status: "ok" } & WindowSlice)        // id + offset (body) or id + path + offset (file)
   | ({ status: "ok" } & ManifestSlice)      // id + filesOffset (manifest pagination)
   | { status; hint }
```

- Ambiguous bare skill names return `INVALID_INPUT` listing every matching canonical `id`.
- Any `path` absent from the skill's indexed manifest (including traversal or absolute paths) returns `NOT_FOUND`.
- Incompatible combinations (`path` + `paths`, `paths` + `offset`, or `filesOffset` with `path`/`paths`/`offset`), inline files exceeding `256 KiB` without `offset`, mid-codepoint `offset`, and out-of-range `filesOffset` return `INVALID_INPUT`.

## Error semantics

`INDEX_MISSING` and `INDEX_STALE` are checked first on every call and take precedence over all other statuses.

| Status | Trigger | Example `hint` |
|---|---|---|
| `INDEX_MISSING` | `~/.grimoire/index.sqlite` does not exist | `index not built; run: npm run install:grimoire` |
| `INDEX_STALE` | Index unreadable or `index_meta.schema_version != 5` | `schema changed; run: npm run install:grimoire` |
| `NOT_FOUND` | Unknown `id`, or `path` not in skill manifest | `path not in skill manifest; call grimoire_get first` |
| `INVALID_INPUT` | Semantic error past schema validation | `ambiguous skill name "x"; choose one of: ...` |

## Examples

```jsonc
// grimoire_search (keyword)
-> { "query": "jwt claim trust header spoofing", "k": 3 }
<- {
  "status": "ok",
  "hits": [
    {
      "id": "hack-skills:api-auth-and-jwt-abuse",
      "description": "API authentication and JWT abuse playbook. Use when testing bearer tokens, API keys, claim trust, header spoofing, rate limits, and API auth boundary weaknesses."
    }
  ]
}

// grimoire_search (browse with category alias)
-> { "pack": "rev-skills", "category": "re" }
<- { "status": "ok", "hits": [ /* ... */ ], "nextCursor": "..." }

// grimoire_get (complete SkillFull; totalFiles and nextFilesOffset appear only when inline manifest > 2048 B)
-> { "id": "ship-artifact" }
<- {
  "status": "ok",
  "skill": {
    "id": "agent-surface-specialists:ship-artifact",
    "pack": "agent-surface-specialists",
    "name": "ship-artifact",
    "description": "Use when packaging immutable release artifacts, container images, checksums, SBOMs, or provenance manifests.",
    "bodyBytes": 8469,
    "body": "## Objective\n...",
    "category": "ship",
    "categorySource": "derived",
    "files": []
  }
}

// grimoire_get (single supporting file)
-> { "id": "agent-surface-specialists:ops-pentest-report", "path": "references/finding-record.md" }
<- { "status": "ok", "file": { "path": "references/finding-record.md", "content": "...", "size": 4505 } }

// grimoire_get (UTF-8-safe 8 KiB file slice)
-> { "id": "impeccable", "path": "reference/live.md", "offset": 0 }
<- { "status": "ok", "id": "impeccable:impeccable", "path": "reference/live.md", "size": 42242, "offset": 0, "content": "...", "nextOffset": 8192 }

// grimoire_get (paginated manifest)
-> { "id": "diagram-design", "filesOffset": 36 }
<- { "status": "ok", "id": "diagram-design:diagram-design", "totalFiles": 335, "filesOffset": 36, "files": [ /* ... */ ], "nextFilesOffset": 170 }
```

## Limits and versioning

- `query`: `1..512` chars; `k`: `1..50` (default `8`); `category`: `1..64` chars; `path`: `1..1024` chars.
- `BROWSE_MAX_BYTES = 8192`; `WINDOW_BYTES = 8192`; `MANIFEST_INLINE_MAX_BYTES = 2048`.
- `DESCRIPTION_MAX = 1024` chars; `FILES_INDEX_MAX = 4096` chars.
- Supporting-file inline fetch: `1..20` unique paths (`FILE_GET_MAX_PATHS`), `<= 262144` bytes (`256 KiB`, `FILE_GET_MAX_BYTES`) combined.
- Versioning: additive optional fields or new tools bump minor `CONTRACT_VERSION`; removing or renaming tools/fields or tightening types bumps major.
