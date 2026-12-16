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
  ein TEXT,                       -- nine digits, where the register prints it (Florida)
  people TEXT,                    -- JSON [{ name, role }]: officers the register names (Florida)
  home TEXT,                      -- two letters: the state an out-of-state registrant was formed in. Null when formed at home
  PRIMARY KEY (state, entity_id)
) WITHOUT ROWID;
CREATE INDEX IF NOT EXISTS entities_names ON entities (state, name_key);
CREATE INDEX IF NOT EXISTS entities_homes ON entities (home, name_key) WHERE home IS NOT NULL;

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
  street TEXT, city TEXT, state TEXT NOT NULL, zip TEXT, -- XX: outside the states, D.C. and the territories
  country TEXT,                    -- ISO 3166-1, for state XX, when the IRS says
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

-- State charity registries, for states whose business register cannot be read automatically.
CREATE TABLE IF NOT EXISTS charities (
  state TEXT NOT NULL,            -- the state whose registry lists it
  charity_id TEXT NOT NULL,       -- the registry's number; "SOS:<number>" or "EIN:<ein>" for one listed without a number
  name TEXT NOT NULL,
  match_key TEXT NOT NULL,        -- name without legal suffixes
  ein TEXT,                       -- nine digits
  register_number TEXT,           -- the state business register's number, where the registry prints it
  status TEXT,                    -- the registry's own words. Standing to solicit, not whether the organization exists
  may_solicit INTEGER,            -- 1, 0, or null where the registry does not say
  city TEXT, region TEXT,
  as_of TEXT NOT NULL,            -- YYYY-MM-DD: the date of the list this row came from
  loaded TEXT NOT NULL,
  PRIMARY KEY (state, charity_id)
) WITHOUT ROWID;
CREATE INDEX IF NOT EXISTS charities_match ON charities (state, match_key);
CREATE INDEX IF NOT EXISTS charities_register ON charities (state, register_number);
CREATE INDEX IF NOT EXISTS charities_ein ON charities (ein);

-- Filters by legal form and standing, tax exemption and cause, and charity standing. Each index holds one filter
-- combination in name order, and `facets` says which combinations exist and how many records each has.
CREATE INDEX IF NOT EXISTS entities_facets ON entities (state, type, status, name_key);
CREATE INDEX IF NOT EXISTS nonprofits_facets ON nonprofits (state, subsection, substr(ntee, 1, 1), match_key);
CREATE INDEX IF NOT EXISTS charities_facets ON charities (state, status, may_solicit, match_key);
CREATE TABLE IF NOT EXISTS facets (
  kind TEXT NOT NULL,   -- business, nonprofit or charity
  state TEXT NOT NULL,
  a TEXT NOT NULL,      -- business: type. nonprofit: subsection. charity: status. Empty when the source gives none
  b TEXT NOT NULL,      -- business: status. nonprofit: first letter of the NTEE code. charity: may_solicit
  n INTEGER NOT NULL,
  counted TEXT NOT NULL,
  PRIMARY KEY (kind, state, a, b)
) WITHOUT ROWID;

-- Organizations a workspace steward added by hand because no table here held them. Any country, or none.
CREATE TABLE IF NOT EXISTS added_organizations (
  id TEXT PRIMARY KEY,
  source_key TEXT NOT NULL UNIQUE, -- the record it came from: "RA000599:123", "ein:12-3456789", "lei:…", "wikidata:Q…", or the name and place
  name TEXT NOT NULL,
  name_key TEXT NOT NULL,
  kind TEXT,                       -- in plain words, e.g. International organization
  country TEXT,                    -- ISO 3166-1 alpha-2. Null when it belongs to no one country
  region TEXT,                     -- two letters for a US state; otherwise the state, province or canton by name
  city TEXT,
  website TEXT,
  ein TEXT,                        -- nine digits
  source TEXT NOT NULL,            -- who says so, e.g. Wikidata
  sources TEXT NOT NULL,           -- JSON [{ title, url }]
  added_by TEXT NOT NULL,          -- the steward's account. Never returned
  added_at TEXT NOT NULL
) WITHOUT ROWID;
CREATE INDEX IF NOT EXISTS added_places ON added_organizations (country, region, name_key);
