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
