// grimoire — row entities + mappers + the id codec + the canonical runtime schema
// (mirrors schema.sql). Pure: no node:sqlite, no fs, no Date.
import { z } from "zod";
import { CatalogType, SLUG_RE, type FileManifestEntry, type SkillFull, type SkillHit } from "./contract.js";

export const SCHEMA_VERSION = 7;

const HAS_HAN_RE = /\p{Script=Han}/u;
const CJK_HAN_RE = /\p{Script=Han}/gu;

/** Isolate Han characters with spaces so SQLite FTS5 unicode61 indexes CJK substrings and mixed CJK/ASCII boundaries. */
export function segmentCjkForFts(text: string): string {
  return HAS_HAN_RE.test(text) ? text.replace(CJK_HAN_RE, " $& ") : text;
}

// External id codec. id = "<pack>:<skillName>"; both segments are slugs (no ":"),
// so decId splits on the FIRST ":". Ids are content-independent → stable across rebuilds.
export const extId = (pack: string, name: string): string => `${pack}:${name}`;
export function decId(id: string): { pack: string; name: string } | null {
  const i = id.indexOf(":");
  if (i <= 0 || i === id.length - 1) return null;
  const pack = id.slice(0, i);
  const name = id.slice(i + 1);
  if (!SLUG_RE.test(pack) || !SLUG_RE.test(name)) return null;
  return { pack, name };
}

// Derived category = the leading token of the skill name (before the first "-"),
// mapped to a small fixed set; everything else → "other". Never authoritative.
export const CATEGORIES = new Set([
  "analyzing", "detecting", "conducting", "building", "configuring", "auditing",
  "collecting", "deploying", "implementing", "performing", "hunting", "exploiting",
  "reverse", "hardening", "investigating", "monitoring", "responding", "scanning",
  "testing", "writing", "creating", "designing", "managing", "reviewing",
  "arch", "boot", "ctf", "dev", "lint", "ops", "qa", "ship", "verify", "workflow",
]);
export const CATEGORY_ALIASES: ReadonlyMap<string, string> = new Map([["re", "reverse"], ["solve", "ctf"]]);

export function deriveCategory(name: string): { category: string; categorySource: "derived" } {
  const head = name.split("-", 1)[0] ?? "";
  const mapped = CATEGORY_ALIASES.get(head) ?? head;
  return { category: CATEGORIES.has(mapped) ? mapped : "other", categorySource: "derived" };
}

// Inlined so the compiled server needs no file lookup. Keep in sync with schema.sql.
export const SCHEMA_SQL = `
CREATE TABLE IF NOT EXISTS skills (
  id              TEXT PRIMARY KEY,
  pack            TEXT NOT NULL,
  name            TEXT NOT NULL,
  description     TEXT NOT NULL,
  type            TEXT NOT NULL DEFAULT 'skill' CHECK (type IN ('skill', 'mcp', 'tool')),
  body            TEXT NOT NULL,
  files_index     TEXT NOT NULL DEFAULT '',
  category        TEXT NOT NULL,
  category_source TEXT NOT NULL DEFAULT 'derived' CHECK (category_source IN ('derived')),
  UNIQUE (pack, name)
);
CREATE INDEX IF NOT EXISTS idx_skills_pack_category ON skills(pack, category);
CREATE TABLE IF NOT EXISTS skill_files (
  skill_id TEXT NOT NULL REFERENCES skills(id) ON DELETE CASCADE,
  rel_path TEXT NOT NULL,
  content  TEXT NOT NULL,
  size     INTEGER NOT NULL,
  PRIMARY KEY (skill_id, rel_path)
);
CREATE VIRTUAL TABLE IF NOT EXISTS skills_fts USING fts5(
  name, description, tags, body,
  content='',
  tokenize='porter unicode61'
);
CREATE VIRTUAL TABLE IF NOT EXISTS skills_files_fts USING fts5(
  files_index,
  content='',
  tokenize='porter unicode61'
);
CREATE TABLE IF NOT EXISTS index_meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);
`;

export interface SkillRow extends SkillHit {
  pack: string; name: string; body: string;
  files_index?: string;
  category: string; category_source: string;
}
export interface SkillFileRow { skill_id: string; rel_path: string; content: string; size: number }

const hitFields = z.object({ id: z.string(), description: z.string(), type: CatalogType });

export function rowToHit(r: unknown): SkillHit {
  return hitFields.parse(r);
}

export function rowToFull(
  r: SkillRow,
  files: FileManifestEntry[],
  manifestMeta?: { totalFiles: number; nextFilesOffset: number },
): SkillFull {
  return {
    ...rowToHit(r), pack: r.pack, name: r.name,
    bodyBytes: Buffer.byteLength(r.body, "utf8"),
    body: r.body,
    category: r.category, categorySource: "derived", files,
    ...(manifestMeta ? { totalFiles: manifestMeta.totalFiles, nextFilesOffset: manifestMeta.nextFilesOffset } : {}),
  };
}
