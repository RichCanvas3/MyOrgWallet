-- A profile merged into another stays, as "Merged", with the ID of the one it went into (src/merge.ts).
CREATE TABLE directory_profiles_next (
  id TEXT PRIMARY KEY,
  listing TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL, name_key TEXT NOT NULL, state TEXT NOT NULL DEFAULT '', ein TEXT, phase TEXT, collection TEXT,
  standing TEXT NOT NULL DEFAULT 'Listed' CHECK (standing IN ('Listed', 'Closed', 'Merged')),
  record TEXT NOT NULL CHECK (json_valid(record)), research TEXT NOT NULL DEFAULT '[]' CHECK (json_valid(research)),
  created_at TEXT NOT NULL, updated_at TEXT NOT NULL, updated_by TEXT NOT NULL,
  merged_into TEXT, CHECK ((standing = 'Merged') = (merged_into IS NOT NULL))
) WITHOUT ROWID;
INSERT INTO directory_profiles_next (id, listing, name, name_key, state, ein, phase, collection, standing, record, research, created_at, updated_at, updated_by)
  SELECT id, listing, name, name_key, state, ein, phase, collection, standing, record, research, created_at, updated_at, updated_by FROM directory_profiles;
DROP TABLE directory_profiles;
ALTER TABLE directory_profiles_next RENAME TO directory_profiles;
CREATE INDEX directory_profiles_names ON directory_profiles (name_key, id);
CREATE INDEX directory_profiles_states ON directory_profiles (state, name_key, id);
CREATE INDEX directory_profiles_phases ON directory_profiles (phase, name_key, id);
CREATE INDEX directory_profiles_ein ON directory_profiles (ein);
CREATE INDEX directory_profiles_updated ON directory_profiles (updated_at, id);
CREATE INDEX directory_profiles_merged ON directory_profiles (merged_into) WHERE merged_into IS NOT NULL;
