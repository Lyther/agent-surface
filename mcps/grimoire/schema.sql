-- grimoire — canonical read-only index schema (mirrored by src/model.ts SCHEMA_SQL).
-- SCHEMA_VERSION = 5. Built write-once from the checked-out pack trees; rebuilt, never migrated.
CREATE TABLE IF NOT EXISTS skills (
  id              TEXT PRIMARY KEY,                 -- "<pack>:<skillName>"
  pack            TEXT NOT NULL,
  name            TEXT NOT NULL,                    -- skill slug; column name MUST equal the FTS column 'name'
  description     TEXT NOT NULL,                    -- parsed frontmatter description, capped at 1024 chars
  body            TEXT NOT NULL,                    -- SKILL.md body after frontmatter separation
  files_index     TEXT NOT NULL DEFAULT '',         -- supporting-file paths and Markdown headings for search
  category        TEXT NOT NULL,                    -- derived from name prefix
  category_source TEXT NOT NULL DEFAULT 'derived' CHECK (category_source IN ('derived')),
  UNIQUE (pack, name)
);
CREATE INDEX IF NOT EXISTS idx_skills_pack_category ON skills(pack, category);

CREATE TABLE IF NOT EXISTS skill_files (
  skill_id TEXT NOT NULL REFERENCES skills(id) ON DELETE CASCADE,
  rel_path TEXT NOT NULL,                           -- relative to skill dir, e.g. references/iocs.md
  content  TEXT NOT NULL,                           -- raw file content (served as-is)
  size     INTEGER NOT NULL,                        -- bytes
  PRIMARY KEY (skill_id, rel_path)
);

-- External-content FTS5 over skills. INVARIANT: the FTS column names (name, description,
-- body) MUST exist verbatim on `skills` — external-content fts5 reads originals
-- via `SELECT <col> FROM skills WHERE rowid=?` (cf. synapse memory_fts).
CREATE VIRTUAL TABLE IF NOT EXISTS skills_fts USING fts5(
  name, description, body,
  content='skills', content_rowid='rowid',
  tokenize='porter unicode61'
);

-- Separate external-content FTS5 over supporting-file paths and Markdown headings so
-- companion volume never penalizes primary SKILL.md BM25 length normalization.
CREATE VIRTUAL TABLE IF NOT EXISTS skills_files_fts USING fts5(
  files_index,
  content='skills', content_rowid='rowid',
  tokenize='porter unicode61'
);

CREATE TABLE IF NOT EXISTS index_meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);
-- key: 'schema_version'
