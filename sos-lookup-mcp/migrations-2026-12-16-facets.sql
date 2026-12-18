-- Filters by legal form and standing, tax exemption and cause, and charity standing. Each index holds one filter
-- combination in name order, and `facets` says which combinations exist and how many records each has.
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

-- `entities` is too large for CREATE INDEX on D1: it runs out of memory. This empty copy has the indexes from the start.
-- It was filled a few thousand rows at a time, and then took the table's place:
--   ALTER TABLE entities RENAME TO entities_old; ALTER TABLE entities_next RENAME TO entities;
CREATE TABLE IF NOT EXISTS entities_next (state TEXT NOT NULL, entity_id TEXT NOT NULL, name TEXT NOT NULL, name_key TEXT NOT NULL, status TEXT, type TEXT, jurisdiction TEXT, formed TEXT, address1 TEXT, address2 TEXT, city TEXT, region TEXT, postal TEXT, country TEXT, agent TEXT, source_updated TEXT NOT NULL, ein TEXT, people TEXT, home TEXT, PRIMARY KEY (state, entity_id)) WITHOUT ROWID;
CREATE INDEX IF NOT EXISTS entities_names ON entities_next (state, name_key);
CREATE INDEX IF NOT EXISTS entities_homes ON entities_next (home, name_key) WHERE home IS NOT NULL;
CREATE INDEX IF NOT EXISTS entities_facets ON entities_next (state, type, status, name_key);
