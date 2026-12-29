-- grimoire — canonical read-only index schema (mirrored by src/model.ts SCHEMA_SQL).
-- SCHEMA_VERSION = 7. Built write-once from the checked-out pack trees; rebuilt, never migrated.
CREATE TABLE IF NOT EXISTS skills (
  id              TEXT PRIMARY KEY,                 -- "<pack>:<skillName>"
  pack            TEXT NOT NULL,
  name            TEXT NOT NULL,                    -- skill slug; column name MUST equal the FTS column 'name'
  description     TEXT NOT NULL,                    -- parsed frontmatter description, capped at 1024 chars
    type            TEXT NOT NULL DEFAULT 'skill' CHECK (type IN ('skill', 'mcp', 'tool')),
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

-- Contentless FTS5 over skills (written with CJK-segmented text and frontmatter tags while
-- `skills` keeps verbatim name/description/body for direct retrieval without duplicate storage).
CREATE VIRTUAL TABLE IF NOT EXISTS skills_fts USING fts5(
  name, description, tags, body,
  content='',
  tokenize='porter unicode61'
);

-- Separate contentless FTS5 over supporting-file paths and Markdown headings so
-- companion volume never penalizes primary SKILL.md BM25 length normalization.
CREATE VIRTUAL TABLE IF NOT EXISTS skills_files_fts USING fts5(
  files_index,
  content='',
  tokenize='porter unicode61'
);

CREATE TABLE IF NOT EXISTS index_meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);
-- key: 'schema_version'
