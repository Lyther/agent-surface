// grimoire MCP — FROZEN tool contract (v2.2.0). Source of truth for tool I/O, DTOs,
// the error model, limits, and the id grammar. Pure: imports only zod, no storage/transport.
// See mcps/grimoire/README.md for human-readable tool and limit notes.
import { z } from "zod";

export const CONTRACT_VERSION = "2.2.0";
export const CatalogType = z.enum(["skill", "mcp", "tool"]);
export type CatalogType = z.infer<typeof CatalogType>;

// ---- limits (validate-early) -----------------------------------------------
export const LIMITS = {
  QUERY_MIN: 1,
  QUERY_MAX: 512,
  K_MIN: 1,
  K_MAX: 50,
  K_DEFAULT: 8,
  BROWSE_MAX_BYTES: 8192,
  WINDOW_BYTES: 8192,
  MANIFEST_INLINE_MAX_BYTES: 2048,
  PATH_MAX: 1024,
  FILE_GET_MAX_PATHS: 20,
  FILE_GET_MAX_BYTES: 256 * 1024,
  DESCRIPTION_MAX: 1024,
  TAGS_MAX: 1024,
  FILES_INDEX_MAX: 4096,
} as const;

// ---- id grammar (both segments are Agent-Skills slugs) ---------------------
// Canonical id = "<pack>:<skillName>"; grimoire_get also resolves unique bare "<skillName>".
export const SLUG_RE = /^[a-z0-9][a-z0-9-]*$/;
export const SKILL_ID_RE = /^[a-z0-9][a-z0-9-]*:[a-z0-9][a-z0-9-]*$/;
export const SKILL_REF_RE = /^[a-z0-9][a-z0-9-]*(?::[a-z0-9][a-z0-9-]*)?$/;

// ---- status / error model --------------------------------------------------
export const STATUSES = ["ok", "INDEX_MISSING", "INDEX_STALE", "NOT_FOUND", "INVALID_INPUT"] as const;
export type Status = (typeof STATUSES)[number];
export type ErrorStatus = Exclude<Status, "ok">;
export interface StatusError { status: ErrorStatus; hint: string }

// ---- result DTOs (mapped from rows; never raw rows) ------------------------
export interface FileManifestEntry { path: string; size: number }
export interface FileEntry { path: string; content: string; size: number }
export interface SkillHit { id: string; description: string; type: CatalogType }
export interface SkillFull extends SkillHit {
  pack: string; name: string;
  bodyBytes: number; body: string;
  category: string; categorySource: "derived";
  files: FileManifestEntry[];
  totalFiles?: number;
  nextFilesOffset?: number;
}
export interface WindowSlice {
  id: string;
  path?: string;
  size: number;
  offset: number;
  content: string;
  nextOffset?: number;
}
export interface ManifestSlice {
  id: string;
  totalFiles: number;
  filesOffset: number;
  files: FileManifestEntry[];
  nextFilesOffset?: number;
}

// ---- tool result unions (the typed `structuredContent`) --------------------
export type SearchResult = { status: "ok"; hits: SkillHit[]; nextCursor?: string } | StatusError;
export type GetSkillResult = { status: "ok"; skill: SkillFull } | StatusError;
export type SingleFileGetResult = { status: "ok"; file: FileEntry } | StatusError;
export type BatchFileGetResult = { status: "ok"; files: FileEntry[] } | StatusError;
export type WindowGetResult = ({ status: "ok" } & WindowSlice) | StatusError;
export type ManifestGetResult = ({ status: "ok" } & ManifestSlice) | StatusError;
export type GetResult = GetSkillResult | SingleFileGetResult | BatchFileGetResult | WindowGetResult | ManifestGetResult;

// ===========================================================================
// TOOL INPUTS (zod). Complete strict Zod objects are registered with McpServer,
// which advertises additionalProperties: false and rejects schema-invalid args
// (including unknown fields) as protocol invalid params.
// ===========================================================================
export const SearchInput = z.object({
  query: z.string().min(LIMITS.QUERY_MIN).max(LIMITS.QUERY_MAX).optional()
    .describe("What you need to do, in technical keywords (English or Chinese tool/technique/target/artifact), e.g. \"detect cobalt strike beacon in pcap\". Lexical match over skill name, description, tags, body, and indexed supporting-file paths/headings (exact bare skill names rank first). Omit query to browse indexed skills with cursor pagination."),
  k: z.number().int().min(LIMITS.K_MIN).max(LIMITS.K_MAX).optional()
    .describe(`Max hits to return (default ${LIMITS.K_DEFAULT}, max ${LIMITS.K_MAX}). Larger k values act as an upper bound within the ${LIMITS.BROWSE_MAX_BYTES}-byte response budget so paginated browsing never drops entries.`),
  pack: z.string().regex(SLUG_RE).optional()
    .describe("Optional pack filter (e.g. \"agent-surface-specialists\", \"hack-skills\"). Omit to search or browse all installed packs."),
  type: CatalogType.optional()
    .describe("Filter search or browse by entry type. Choose skill for procedures, mcp for MCP server lists, or tool for tool lists. Omit for all types. Lists are read-only references."),
  category: z.string().min(1).max(64).optional()
    .describe("Browse-only (omit query): optional derived category (leading name token, with aliases: re→reverse, solve→ctf). Categories are derived, not authoritative."),
  cursor: z.string().min(1).optional()
    .describe("Browse-only (omit query): opaque nextCursor returned by a previous browse response."),
}).strict();

export const GetInput = z.object({
  id: z.string().regex(SKILL_REF_RE)
    .describe("Unique bare skill name (e.g. \"ship-artifact\") or canonical \"<pack>:<skillName>\" id from grimoire_search. Returns the full SKILL.md body (with bodyBytes) and supporting-file manifest when path/paths/offset are omitted."),
  path: z.string().min(1).max(LIMITS.PATH_MAX).optional()
    .describe("Optional single supporting-file path EXACTLY as listed in the skill's files manifest, e.g. \"references/iocs.md\". Provide at most one of path or paths."),
  paths: z.array(z.string().min(1).max(LIMITS.PATH_MAX)).min(1).max(LIMITS.FILE_GET_MAX_PATHS).optional()
    .describe(`Optional batch list of 1..${LIMITS.FILE_GET_MAX_PATHS} supporting-file paths from the skill's files manifest (combined size <= ${LIMITS.FILE_GET_MAX_BYTES} bytes). Cannot be combined with path or offset.`),
  offset: z.number().int().nonnegative().optional()
    .describe(`Optional UTF-8 byte offset to read an ${LIMITS.WINDOW_BYTES}-byte slice of a skill body (when path is omitted) or a single supporting file (when path is given). If a response has malformed JSON, a client truncation marker, or a body shorter than bodyBytes, restart at offset: 0 and follow nextOffset until omitted so no instructions are missed.`),
  filesOffset: z.number().int().nonnegative().optional()
    .describe(`Optional 0-based manifest entry offset to paginate a skill's supporting-file list within ${LIMITS.BROWSE_MAX_BYTES} bytes (pass filesOffset: 0 if a truncated full response omitted the manifest, or follow skill.nextFilesOffset). Cannot be combined with path, paths, or offset.`),
}).strict();

export type SearchArgs = z.infer<typeof SearchInput>;
export type GetArgs = z.infer<typeof GetInput>;

// ---- tool descriptions (the manual; when / what) --------------------------
export const TOOL_DESCRIPTIONS: Record<string, string> = {
  grimoire_search:
    "Search or browse this skill index of procedures, MCP server lists and tool lists that are not in your native skill list. Call it before improvising a procedure for formal workflow orchestration/roles, release artifacts/CI/CD/deployment/readiness proof, PR feedback loops, database migrations, perf/fuzz verification, language linting, code audits, security analysis, forensics, reverse engineering, malware, incident response, red-team, CTF, or vulnerability research. Installed packs decide the rest of its coverage, which may include frontend frameworks, web performance, accessibility, diagrams, and code review; omit query (optionally filtering by type, pack or category and following nextCursor) to browse what this installation indexes. Query with a few technical English keywords, then call grimoire_get on an id that covers the task and use that skill's procedure. Hits are the index's closest lexical matches, ranked, never a judgement that one fits: read each id and full description against your task, and proceed without a skill when none of them covers it. Skip routine coding that needs no playbook, such as a local edit in code you already understand, and tasks a native skill already covers.",
  grimoire_get:
    "Read one skill, reference list or supporting file by unique bare name or canonical \"<pack>:<skillName>\" id. Call with id alone to load the full SKILL.md body (with bodyBytes) and supporting-file manifest (large manifests include totalFiles and nextFilesOffset; pass filesOffset to page through the rest). Pass path or paths to fetch supporting files listed in the manifest (up to 256 KiB inline). If a full response arrives with malformed JSON, a client truncation marker, or a body shorter than bodyBytes—or if a file exceeds 256 KiB—restart with offset: 0 (with path for a file, or without path for the skill body) and keep calling with offset: nextOffset until nextOffset is omitted so no closing rules or instructions are missed; call with filesOffset: 0 whenever you need the supporting-file manifest independently. Apply the loaded skill's procedure to the current task.",
};

export const TOOLS = ["grimoire_search", "grimoire_get"] as const;
export type ToolName = (typeof TOOLS)[number];

export const SEARCH_GET_HINT = "Call grimoire_get(id) to read the full entry and its file manifest.";

const CODEX_INSTRUCTIONS_LINE1_MAX = 250;
export const FIRST_PARTY_PACK = "agent-surface-specialists";
export const PRIVATE_PACK = "agent-surface-private";
export const FIRST_PARTY_DOMAINS: readonly string[] = [
  "workflow", "ship", "PR", "migrate", "perf", "lint", "audit",
];
const FALLBACK_DOMAINS: readonly string[] = [
  ...FIRST_PARTY_DOMAINS, "security", "reverse engineering", "frontend",
];

/** Strip common trailing package suffixes so external pack slugs stay concise in line 1. */
export function formatPackLabel(packId: string): string {
  return packId.replace(/-(?:agent-)?skills$/, "");
}

function domainLine(packs?: readonly string[]): string {
  const prefix = "Before improvising (";
  const suffix = "): call grimoire_search (not in native skills).";
  const budget = CODEX_INSTRUCTIONS_LINE1_MAX - prefix.length - suffix.length;

  let candidates: string[];
  if (!packs || packs.length === 0) {
    candidates = [...FALLBACK_DOMAINS];
  } else {
    const unique = [...new Set(packs)];
    candidates = [];
    const seen = new Set<string>();
    const push = (label: string): void => {
      if (label && !seen.has(label)) {
        seen.add(label);
        candidates.push(label);
      }
    };
    if (unique.includes(FIRST_PARTY_PACK)) {
      for (const domain of FIRST_PARTY_DOMAINS) push(domain);
    }
    const externals = unique.filter((id) => id !== FIRST_PARTY_PACK && id !== PRIVATE_PACK).sort();
    for (const id of externals) push(formatPackLabel(id));
  }

  const chosen: string[] = [];
  let used = 0;
  for (const label of candidates) {
    const nextLen = chosen.length === 0 ? label.length : used + 2 + label.length;
    if (nextLen > budget) continue;
    chosen.push(label);
    used = nextLen;
  }
  const domains = chosen.length > 0 ? chosen.join(", ") : "specialist domains";
  return `${prefix}${domains}${suffix}`;
}

const INSTRUCTIONS_BODY =
  "Grimoire is an MCP server serving an on-demand skill index of useful Agent Skills across first-party specialists and reviewed external packs. First-party specialists cover formal workflow orchestration/roles, artifact/CI/deploy/readiness verification, PR iteration, database migrations, perf/fuzz verification, language linting, and code audits; installed packs decide the rest of its coverage; call grimoire_search without query (optionally filtered by type, pack or category, following nextCursor) to browse what this installation indexes. Skip routine coding that needs no playbook and tasks a native skill already covers. Read each hit's id and full description against your task: hits are the index's closest lexical matches, never a judgement that one fits, so call grimoire_get and use the selected skill only when a hit covers the task, and otherwise proceed without a skill. When you already know a skill's name or canonical id, call grimoire_get directly; pass path or paths for supporting files listed in its manifest, follow nextFilesOffset (or pass filesOffset: 0) to inspect large or truncated manifests, and if a full response has malformed JSON, a client truncation marker, or a body shorter than bodyBytes (or a file exceeds 256 KiB), restart at offset: 0 and follow nextOffset until omitted so no instructions are missed. If a tool returns status INDEX_MISSING or INDEX_STALE, the index needs building: tell the user to run `npm run install:grimoire` in the agent-surface checkout.";

export function buildServerInstructions(packs?: readonly string[]): string {
  return `${domainLine(packs)}\n${INSTRUCTIONS_BODY}`;
}

// ---- server instructions (reaches the model; first line is the codex summary; total ≤ 4096) -----------------
export const SERVER_INSTRUCTIONS = buildServerInstructions();
