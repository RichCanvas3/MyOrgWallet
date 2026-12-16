-- Organizations a workspace steward added by hand, from a registry record or a web find. Any country, or none.
CREATE TABLE IF NOT EXISTS added_organizations (
  id TEXT PRIMARY KEY,
  source_key TEXT NOT NULL UNIQUE, -- the record it came from: "RA000599:123", "ein:12-3456789", "lei:…", "wikidata:Q…", or the name and place
  from_registry INTEGER NOT NULL,  -- 1 when the same record is also listed in entities, nonprofits or charities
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
