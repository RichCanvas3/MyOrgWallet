-- sos-mcp, and any database a state's register is given to itself (src/shards.ts): business registrations only.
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
-- Filters by legal form and standing, tax exemption and cause, and charity standing. Each index holds one filter
-- combination in name order, and `facets` says which combinations exist and how many records each has.
CREATE INDEX IF NOT EXISTS entities_facets ON entities (state, type, status, name_key);
