// grimoire — the only runtime seam. Read-only reader over the self-contained index.
// Never writes (all writes live in indexer, build-time). Every public method first
// checks index health and returns INDEX_MISSING/INDEX_STALE instead of throwing.
import { existsSync, statSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import {
  LIMITS, SLUG_RE, type FileEntry, type FileManifestEntry, type GetArgs, type GetResult, type SearchArgs,
  type SearchResult, type SkillHit, type StatusError, type WindowSlice,
} from "./contract.js";
import { CATEGORY_ALIASES, SCHEMA_VERSION, decId, rowToFull, rowToHit, type SkillRow } from "./model.js";
import { resolvePaths, type GrimoirePaths } from "./namespace.js";

const REBUILD = "run: npm run install:grimoire";

// Words carrying no retrieval signal. They are dropped before the query is built so they
// cannot lend rank to a skill that matches nothing else; a query made only of them keeps them.
const FILLER = new Set(["a", "an", "the", "and", "or", "for", "to", "of", "in", "on", "with", "my", "me", "i", "it", "its",
  "is", "am", "are", "was", "were", "be", "been", "do", "does", "did", "how", "what", "when", "which", "who", "why",
  "by", "at", "from", "as", "that", "this", "these", "those", "there", "their", "any", "some", "into", "over", "about",
  "can", "could", "should", "would", "will", "want", "need", "please", "help", "up", "so", "if", "then", "than"]);
// "out" and "off" stay searchable on purpose: dropping them collapses a spaced technique name
// such as "out of band" or "off by one" to one weak word, and both appear in indexed skills.

const TERM_SPLIT = /[\s\0/,;|\u3000\u3001\u3002\uff0c\uff1b\uff1a\uff1f\uff01\uff08\uff09\u3010\u3011\u300a\u300b\u201c\u201d\u2018\u2019]+/;
const HAS_HAN_RE = /\p{Script=Han}/u;
const HAN_OR_OTHER_RE = /\p{Script=Han}+|[^\p{Script=Han}]+/gu;
// An all-caps word is a name, not filler, even when its lowercase form is: "CAN" bus, "IT" forensics.
const isFiller = (t: string): boolean =>
  FILLER.has(t.toLowerCase()) && !(t.length > 1 && t === t.toUpperCase() && t !== t.toLowerCase());

export const ftsQuery = (q: string): string => {
  const chunks = q.split(TERM_SPLIT).map((t) => t.replace(/"/g, "")).filter(Boolean);
  if (!HAS_HAN_RE.test(q)) {
    const kept = chunks.filter((t) => !isFiller(t));
    return (kept.length ? kept : chunks).map((t) => `"${t}"`).join(" OR ") || '""';
  }
  const nonHanAll: string[] = [];
  const hanTerms: string[] = [];
  const seenHan = new Set<string>();
  const addHan = (term: string): void => {
    if (term && !seenHan.has(term)) {
      seenHan.add(term);
      hanTerms.push(term);
    }
  };
  for (const chunk of chunks) {
    for (const part of chunk.match(HAN_OR_OTHER_RE) ?? []) {
      if (HAS_HAN_RE.test(part)) {
        const chars = [...part];
        if (chars.length === 1) {
          addHan(chars[0]!);
        } else if (chars.length === 2) {
          addHan(`${chars[0]} ${chars[1]}`);
        } else {
          if (chars.length <= 8) addHan(chars.join(" "));
          for (let i = 0; i < chars.length - 1; i++) {
            addHan(`${chars[i]} ${chars[i + 1]}`);
          }
        }
      } else {
        const cleaned = part.trim();
        if (cleaned) nonHanAll.push(cleaned);
      }
    }
  }
  const nonHanKept = nonHanAll.filter((t) => !isFiller(t));
  const nonHanFinal = (nonHanKept.length > 0 || hanTerms.length > 0) ? nonHanKept : nonHanAll;
  const terms: string[] = [];
  const emitted = new Set<string>();
  for (const t of [...nonHanFinal, ...hanTerms]) {
    if (!emitted.has(t)) {
      emitted.add(t);
      terms.push(t);
    }
  }
  return terms.map((t) => `"${t}"`).join(" OR ") || '""';
};

const encodeCursor = (id: string): string => Buffer.from(id, "utf8").toString("base64url");
function decodeCursor(c: string): string | null {
  if (!c || !/^[A-Za-z0-9_-]+$/.test(c)) return null;
  const decoded = Buffer.from(c, "base64url").toString("utf8");
  if (!decoded || encodeCursor(decoded) !== c || !decId(decoded)) return null;
  return decoded;
}

// Keep serialized hit pages strictly inside BROWSE_MAX_BYTES so clients with ~12 KB MCP tool budgets
// never middle-truncate results and silently drop entries before nextCursor. Measures the exact JSON
// envelope + encoded nextCursor for each candidate page, and always emits at least one complete hit
// so pagination is guaranteed to make forward progress.
function fitHitsBudget(candidates: readonly SkillHit[], maxCount: number, allowCursor: boolean): SkillHit[] {
  const page: SkillHit[] = [];
  const capCount = Math.max(1, Math.min(maxCount, LIMITS.K_MAX));
  const baseOverhead = Buffer.byteLength('{"status":"ok","hits":[]}', "utf8");
  let hitsBytes = 0;
  for (let i = 0; i < candidates.length && page.length < capCount; i++) {
    const hit = candidates[i]!;
    const itemBytes = Buffer.byteLength(JSON.stringify(hit), "utf8") + (page.length > 0 ? 1 : 0);
    const nextCount = page.length + 1;
    const willHaveCursor = allowCursor && candidates.length > nextCount;
    const cursorBytes = willHaveCursor
      ? Buffer.byteLength(`,"nextCursor":${JSON.stringify(encodeCursor(hit.id))}`, "utf8")
      : 0;
    if (page.length > 0 && baseOverhead + hitsBytes + itemBytes + cursorBytes > LIMITS.BROWSE_MAX_BYTES) break;
    page.push(hit);
    hitsBytes += itemBytes;
  }
  return page;
}

function fitManifestBudget(
  entries: readonly FileManifestEntry[],
  startIndex: number,
  maxBytes: number,
): { files: FileManifestEntry[]; nextFilesOffset?: number } {
  const files: FileManifestEntry[] = [];
  let usedBytes = 2; // []
  for (let i = startIndex; i < entries.length; i++) {
    const entry = entries[i]!;
    const itemBytes = Buffer.byteLength(JSON.stringify(entry), "utf8") + (files.length > 0 ? 1 : 0);
    if (files.length > 0 && usedBytes + itemBytes > maxBytes) {
      return { files, nextFilesOffset: i };
    }
    files.push(entry);
    usedBytes += itemBytes;
  }
  return { files };
}

function sliceUtf8(content: string, offset: number): Omit<WindowSlice, "id" | "path"> | StatusError {
  const buf = Buffer.from(content, "utf8");
  if (!Number.isInteger(offset) || offset < 0 || offset > buf.length || (offset < buf.length && (buf[offset]! & 0xc0) === 0x80)) {
    return { status: "INVALID_INPUT", hint: "offset must start on a valid UTF-8 character boundary within the content" };
  }
  let end = Math.min(offset + LIMITS.WINDOW_BYTES, buf.length);
  while (end < buf.length && (buf[end]! & 0xc0) === 0x80) end--;
  if (end === offset && offset < buf.length) {
    end = offset + 1;
    while (end < buf.length && (buf[end]! & 0xc0) === 0x80) end++;
  }
  return {
    size: buf.length,
    offset,
    content: buf.subarray(offset, end).toString("utf8"),
    ...(end < buf.length ? { nextOffset: end } : {}),
  };
}

export class Store {
  private paths: GrimoirePaths;
  private _db: DatabaseSync | null = null;
  private _dbIdentity: string | null = null;

  constructor(opts?: { dir?: string }) {
    this.paths = resolvePaths(opts?.dir);
  }

  private db(): DatabaseSync {
    const stat = statSync(this.paths.indexPath, { bigint: true });
    const identity = `${stat.dev}:${stat.ino}:${stat.size}:${stat.mtimeNs}`;
    if (this._db && this._dbIdentity !== identity) this.close();
    if (!this._db) {
      this._db = new DatabaseSync(this.paths.indexPath, { readOnly: true });
      this._db.exec("PRAGMA busy_timeout=2000");
      this._dbIdentity = identity;
    }
    return this._db;
  }

  close(): void { this._db?.close(); this._db = null; this._dbIdentity = null; }

  /** Distinct pack ids currently present in index.sqlite, or [] when missing/stale. */
  indexedPacks(): string[] {
    const db = this.readyDb();
    if ("status" in db) return [];
    try {
      const rows = db.prepare("SELECT DISTINCT pack FROM skills ORDER BY pack").all() as unknown as { pack: string }[];
      return rows.map((r) => r.pack);
    } finally {
      if (process.platform === "win32") this.close();
    }
  }

  private metaGet(db: DatabaseSync, key: string): string | undefined {
    const row = db.prepare("SELECT value FROM index_meta WHERE key=?").get(key) as { value: string } | undefined;
    return row?.value;
  }

  /** INDEX_MISSING without the file; INDEX_STALE when it cannot be opened or its schema is not this build's. */
  indexStatus(): StatusError | { status: "ok" } {
    if (!existsSync(this.paths.indexPath)) {
      return { status: "INDEX_MISSING", hint: `index not built; ${REBUILD}` };
    }
    let schemaVersion: number;
    try { schemaVersion = Number(this.metaGet(this.db(), "schema_version")); }
    catch { this.close(); return { status: "INDEX_STALE", hint: `index unreadable; ${REBUILD}` }; }
    if (schemaVersion !== SCHEMA_VERSION) {
      return { status: "INDEX_STALE", hint: `schema changed; ${REBUILD}` };
    }
    return { status: "ok" };
  }

  private readyDb(): DatabaseSync | StatusError {
    const s = this.indexStatus();
    if (s.status !== "ok") return s;
    return this._db ?? { status: "INDEX_STALE", hint: `index unreadable; ${REBUILD}` };
  }

  private resolveSkillId(db: DatabaseSync, idOrName: string): { id: string } | StatusError {
    if (idOrName.includes(":")) {
      if (!decId(idOrName)) return { status: "INVALID_INPUT", hint: 'id must be "<skillName>" or "<pack>:<skillName>"' };
      const exact = db.prepare("SELECT id FROM skills WHERE id=?").get(idOrName) as { id: string } | undefined;
      if (!exact) return { status: "NOT_FOUND", hint: "unknown skill id" };
      return exact;
    }
    if (!SLUG_RE.test(idOrName)) {
      return { status: "INVALID_INPUT", hint: 'id must be "<skillName>" or "<pack>:<skillName>"' };
    }
    const matches = db.prepare("SELECT id FROM skills WHERE name=? ORDER BY id").all(idOrName) as unknown as { id: string }[];
    if (matches.length === 0) return { status: "NOT_FOUND", hint: "unknown skill id" };
    if (matches.length > 1) {
      return {
        status: "INVALID_INPUT",
        hint: `ambiguous skill name "${idOrName}"; choose one of: ${matches.map((m) => m.id).join(", ")}`,
      };
    }
    return matches[0]!;
  }

  search(args: SearchArgs = {}): SearchResult {
    try {
      return this.searchLoaded(args);
    } finally {
      if (process.platform === "win32") this.close();
    }
  }

  private searchLoaded(args: SearchArgs = {}): SearchResult {
    const db = this.readyDb();
    if ("status" in db) return db;
    const requestedK = args.k ?? LIMITS.K_DEFAULT;
    if (!Number.isInteger(requestedK) || requestedK < LIMITS.K_MIN || requestedK > LIMITS.K_MAX) {
      return { status: "INVALID_INPUT", hint: `k must be an integer between ${LIMITS.K_MIN} and ${LIMITS.K_MAX}` };
    }

    // Apply the same filters before ranking, exact-name disambiguation and pagination.
    const filters: string[] = [];
    const values: string[] = [];
    if (args.pack !== undefined) { filters.push("s.pack = ?"); values.push(args.pack); }
    if (args.type !== undefined) { filters.push("s.type = ?"); values.push(args.type); }

    // Browse mode when query is omitted: deterministic canonical id ordering + cursor pagination.
    if (args.query === undefined) {
      let after = "";
      if (args.cursor !== undefined) {
        const d = decodeCursor(args.cursor);
        if (d === null) return { status: "INVALID_INPUT", hint: "cursor is not a valid grimoire_search cursor" };
        after = d;
      }
      const mappedCategory = args.category === undefined ? undefined : (CATEGORY_ALIASES.get(args.category) ?? args.category);
      if (mappedCategory) { filters.push("s.category = ?"); values.push(mappedCategory); }
      filters.push("s.id > ?");
      const rows = db.prepare(
        `SELECT id, description, type FROM skills s WHERE ${filters.join(" AND ")} ORDER BY id ASC LIMIT ?`,
      ).all(...values, after, requestedK + 1);
      const candidates = rows.map(rowToHit);
      const page = fitHitsBudget(candidates, requestedK, true);
      const hasMore = rows.length > page.length;
      const last = page[page.length - 1];
      return {
        status: "ok",
        hits: page,
        ...(hasMore && last ? { nextCursor: encodeCursor(last.id) } : {}),
      };
    }

    if (args.cursor !== undefined || args.category !== undefined) {
      return { status: "INVALID_INPUT", hint: "cursor and category apply only when browsing without query" };
    }

    const fts = ftsQuery(args.query);
    const where = filters.length ? `WHERE ${filters.join(" AND ")}` : "";
    // Preserve exact SQLite FTS5 BM25 weights (20.0, 8.0, 3.0, 0.25): FTS5 multiplies phrase frequency
    // before nonlinear saturation, so scaling weights uniformly alters saturation and rankings.
    const rows = db.prepare(
      `WITH main AS (
         SELECT rowid, -bm25(skills_fts, 20.0, 8.0, 3.0, 0.25) AS score
         FROM skills_fts WHERE skills_fts MATCH ?
       ),
       files AS (
         SELECT rowid, -bm25(skills_files_fts) AS score
         FROM skills_files_fts WHERE skills_files_fts MATCH ?
       ),
       candidates AS (
         SELECT rowid FROM main
         UNION
         SELECT rowid FROM files
       )
       SELECT s.id, s.description, s.type,
              CASE WHEN m.rowid IS NOT NULL THEN 1 ELSE 0 END AS main_hit,
              CASE WHEN m.rowid IS NOT NULL THEN m.score ELSE f.score * 0.5 END AS score,
              COALESCE(f.score, 0.0) AS file_score
       FROM candidates c
       JOIN skills s ON s.rowid = c.rowid
       LEFT JOIN main m ON m.rowid = c.rowid
       LEFT JOIN files f ON f.rowid = c.rowid
       ${where}
       ORDER BY main_hit DESC, score DESC, file_score DESC, s.id ASC
       LIMIT ?`,
    ).all(fts, fts, ...values, requestedK);

    const combined: SkillHit[] = [];
    const seen = new Set<string>();
    const trimmed = args.query.trim().toLowerCase();
    if (SLUG_RE.test(trimmed)) {
      const exactRows = db.prepare(
        `SELECT id, description, type FROM skills s WHERE ${[...filters, "s.name = ?"].join(" AND ")} LIMIT 2`,
      ).all(...values, trimmed);
      if (exactRows.length === 1) {
        const hit = rowToHit(exactRows[0]);
        combined.push(hit);
        seen.add(hit.id);
      }
    }
    for (const row of rows) {
      const hit = rowToHit(row);
      if (seen.has(hit.id)) continue;
      seen.add(hit.id);
      combined.push(hit);
    }

    return { status: "ok", hits: fitHitsBudget(combined, requestedK, false) };
  }

  get(args: GetArgs): GetResult {
    try {
      return this.getLoaded(args);
    } finally {
      if (process.platform === "win32") this.close();
    }
  }

  private getLoaded(args: GetArgs): GetResult {
    const db = this.readyDb();
    if ("status" in db) return db;

    if (args.filesOffset !== undefined && (args.path !== undefined || args.paths !== undefined || args.offset !== undefined)) {
      return { status: "INVALID_INPUT", hint: "filesOffset cannot be combined with path, paths, or offset" };
    }
    if (args.path !== undefined && args.paths !== undefined) {
      return { status: "INVALID_INPUT", hint: "provide at most one of path or paths" };
    }
    if (args.paths !== undefined && args.offset !== undefined) {
      return { status: "INVALID_INPUT", hint: "offset applies to a skill body or a single path, not batch paths" };
    }

    const resolved = this.resolveSkillId(db, args.id);
    if ("status" in resolved) return resolved;
    const id = resolved.id;

    // Paginated supporting-file manifest fetch (for skills with large file trees)
    if (args.filesOffset !== undefined) {
      const allFiles = (db.prepare("SELECT rel_path, size FROM skill_files WHERE skill_id=? ORDER BY rel_path")
        .all(id) as unknown as { rel_path: string; size: number }[])
        .map((f) => ({ path: f.rel_path, size: f.size }));
      if (!Number.isInteger(args.filesOffset) || args.filesOffset < 0 || (allFiles.length === 0 ? args.filesOffset > 0 : args.filesOffset >= allFiles.length)) {
        return { status: "INVALID_INPUT", hint: "filesOffset out of range" };
      }
      if (allFiles.length === 0) {
        return { status: "ok", id, totalFiles: 0, filesOffset: 0, files: [] };
      }
      const envelopeBytes = Buffer.byteLength(
        JSON.stringify({ status: "ok", id, totalFiles: allFiles.length, filesOffset: args.filesOffset, files: [], nextFilesOffset: allFiles.length }),
        "utf8",
      );
      const { files, nextFilesOffset } = fitManifestBudget(allFiles, args.filesOffset, Math.max(256, LIMITS.BROWSE_MAX_BYTES - envelopeBytes + 2));
      return {
        status: "ok",
        id,
        totalFiles: allFiles.length,
        filesOffset: args.filesOffset,
        files,
        ...(nextFilesOffset !== undefined ? { nextFilesOffset } : {}),
      };
    }

    // Batch supporting-file fetch
    if (args.paths !== undefined) {
      const unique = [...new Set(args.paths)];
      if (unique.length === 0 || unique.length > LIMITS.FILE_GET_MAX_PATHS) {
        return { status: "INVALID_INPUT", hint: `paths must list 1..${LIMITS.FILE_GET_MAX_PATHS} entries` };
      }
      const stmt = db.prepare("SELECT content, size FROM skill_files WHERE skill_id=? AND rel_path=?");
      const files: FileEntry[] = [];
      let totalBytes = 0;
      for (const rel of unique) {
        const row = stmt.get(id, rel) as unknown as { content: string; size: number } | undefined;
        if (!row) return { status: "NOT_FOUND", hint: `path not in skill manifest: ${rel}; call grimoire_get first` };
        totalBytes += row.size;
        if (totalBytes > LIMITS.FILE_GET_MAX_BYTES) {
          return {
            status: "INVALID_INPUT",
            hint: `requested files exceed ${LIMITS.FILE_GET_MAX_BYTES} bytes; fetch fewer files per call or pass path + offset: 0`,
          };
        }
        files.push({ path: rel, content: row.content, size: row.size });
      }
      return { status: "ok", files };
    }

    // Single supporting-file fetch (full <= 256 KiB, or 8 KiB UTF-8 slice when offset is given)
    if (args.path !== undefined) {
      const row = db.prepare("SELECT content, size FROM skill_files WHERE skill_id=? AND rel_path=?")
        .get(id, args.path) as unknown as { content: string; size: number } | undefined;
      if (!row) return { status: "NOT_FOUND", hint: "path not in skill manifest; call grimoire_get first" };
      if (args.offset !== undefined) {
        const sliced = sliceUtf8(row.content, args.offset);
        if ("status" in sliced) return sliced;
        return { status: "ok", id, path: args.path, ...sliced };
      }
      if (row.size > LIMITS.FILE_GET_MAX_BYTES) {
        return {
          status: "INVALID_INPUT",
          hint: `file exceeds ${LIMITS.FILE_GET_MAX_BYTES} bytes (${row.size} bytes); pass offset: 0 to read in ${LIMITS.WINDOW_BYTES}-byte UTF-8 slices`,
        };
      }
      return { status: "ok", file: { path: args.path, content: row.content, size: row.size } };
    }

    // Full skill body + manifest, or 8 KiB UTF-8 body slice when offset is given
    const row = db.prepare("SELECT * FROM skills WHERE id=?").get(id) as unknown as SkillRow | undefined;
    if (!row) return { status: "NOT_FOUND", hint: "unknown skill id" };
    if (args.offset !== undefined) {
      const sliced = sliceUtf8(row.body, args.offset);
      if ("status" in sliced) return sliced;
      return { status: "ok", id, ...sliced };
    }
    const allFiles = (db.prepare("SELECT rel_path, size FROM skill_files WHERE skill_id=? ORDER BY rel_path")
      .all(id) as unknown as { rel_path: string; size: number }[])
      .map((f) => ({ path: f.rel_path, size: f.size }));
    const { files, nextFilesOffset } = fitManifestBudget(allFiles, 0, LIMITS.MANIFEST_INLINE_MAX_BYTES);
    const manifestMeta = nextFilesOffset !== undefined ? { totalFiles: allFiles.length, nextFilesOffset } : undefined;
    return { status: "ok", skill: rowToFull(row, files, manifestMeta) };
  }
}
