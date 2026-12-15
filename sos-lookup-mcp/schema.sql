-- Secretary of State business entities, one row per state registration, synced from each state's open data.
CREATE TABLE IF NOT EXISTS entities (
  state TEXT NOT NULL,            -- registering state, e.g. CO
  entity_id TEXT NOT NULL,        -- the state's entity ID
  name TEXT NOT NULL,
  name_key TEXT NOT NULL,         -- normalized for exact and prefix search
  status TEXT,
  type TEXT,
  jurisdiction TEXT,              -- jurisdiction of formation
  formed TEXT,                    -- YYYY-MM-DD
  address1 TEXT, address2 TEXT, city TEXT, region TEXT, postal TEXT, country TEXT,
  agent TEXT,                     -- registered agent: person or organization name
  source_updated TEXT NOT NULL,   -- the dataset's own update time for this row
  PRIMARY KEY (state, entity_id)
) WITHOUT ROWID;
CREATE INDEX IF NOT EXISTS entities_name ON entities (state, name_key);

CREATE TABLE IF NOT EXISTS sync_state (
  state TEXT PRIMARY KEY,
  phase TEXT NOT NULL,            -- backfill | incremental
  backfill_started TEXT,          -- changes since then are pulled once the backfill finishes
  cursor_id TEXT,                 -- last entity ID written in this phase
  high_water TEXT,                -- incremental: last :updated_at written
  rows_written INTEGER NOT NULL DEFAULT 0,
  last_run TEXT,
  last_error TEXT
);

-- IRS Exempt Organizations Business Master File, per synced state: the public source of nonprofit EINs.
CREATE TABLE IF NOT EXISTS nonprofits (
  ein TEXT PRIMARY KEY,            -- nine digits
  name TEXT NOT NULL,
  dba TEXT,                        -- the IRS SORT_NAME: often a chapter or "doing business as" name
  match_key TEXT NOT NULL,         -- name without legal suffixes, for matching Secretary of State names
  street TEXT, city TEXT, state TEXT NOT NULL, zip TEXT,
  subsection TEXT,                 -- 501(c) subsection, e.g. 03
  ntee TEXT,
  ruling TEXT,                     -- YYYYMM of the exemption ruling
  deductibility TEXT,              -- 1: contributions deductible
  file_modified TEXT NOT NULL      -- Last-Modified of the IRS file this row came from
) WITHOUT ROWID;
CREATE INDEX IF NOT EXISTS nonprofits_match ON nonprofits (state, match_key);

-- GLEIF Registration Authorities List: the code for each authoritative registry worldwide (e.g. RA000599 is the
-- Colorado Secretary of State). An organization's registration is referenced as authority code + local ID.
CREATE TABLE IF NOT EXISTS registration_authorities (
  code TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  organization TEXT,
  local_name TEXT,
  website TEXT,
  country_code TEXT,
  jurisdictions TEXT NOT NULL,     -- JSON: [{ country, countryCode, jurisdiction }]
  imported TEXT NOT NULL
) WITHOUT ROWID;
CREATE INDEX IF NOT EXISTS registration_authorities_country ON registration_authorities (country_code);
