ALTER TABLE nonprofits ADD COLUMN church INTEGER;
ALTER TABLE nonprofits ADD COLUMN cause TEXT;
ALTER TABLE nonprofits ADD COLUMN faith TEXT;
ALTER TABLE charities ADD COLUMN cause TEXT;
ALTER TABLE charities ADD COLUMN cause_from TEXT;
ALTER TABLE charities ADD COLUMN faith TEXT;
DROP INDEX IF EXISTS nonprofits_facets;
DROP INDEX IF EXISTS charities_facets;
CREATE INDEX IF NOT EXISTS nonprofits_kinds ON nonprofits (state, subsection, cause, faith, match_key);
CREATE INDEX IF NOT EXISTS charities_kinds ON charities (state, status, may_solicit, cause, faith, match_key);
-- Every nonprofit on a state's business register, for the states that publish theirs. Where the whole register is in
-- entities, or an out-of-state registrant is, also_business says so and a search of every source shows it once.
CREATE TABLE IF NOT EXISTS state_nonprofits (
  state TEXT NOT NULL,
  number TEXT NOT NULL,           -- the register's number. "TAX:<number>" for one only the tax office lists
  name TEXT NOT NULL,
  match_key TEXT NOT NULL,
  ein TEXT,                       -- nine digits, where the state prints it or its taxpayer number holds it
  type TEXT, status TEXT,         -- the state's words, or their plain meaning where the file has only a code
  nature TEXT, nature_from TEXT,  -- NonprofitKind concept, and who says so: state, irs or name
  cause TEXT, cause_from TEXT,    -- NTEE letter, and who says so
  faith TEXT,                     -- FaithTradition concept, read from the name
  city TEXT, region TEXT,
  formed TEXT,                    -- YYYY-MM-DD
  home TEXT,                      -- two letters: the other state it was formed in
  also_business INTEGER NOT NULL DEFAULT 0,
  as_of TEXT NOT NULL, loaded TEXT NOT NULL,
  PRIMARY KEY (state, number)
) WITHOUT ROWID;
CREATE INDEX IF NOT EXISTS state_nonprofits_match ON state_nonprofits (state, match_key);
CREATE INDEX IF NOT EXISTS state_nonprofits_ein ON state_nonprofits (ein) WHERE ein IS NOT NULL;

-- Places of worship, religious organizations and religious schools, from open map data and a federal school survey. Most
-- congregations are on no state list: a church need not register, incorporate or apply to the IRS.
CREATE TABLE IF NOT EXISTS faith_places (
  id TEXT PRIMARY KEY,            -- "overture:<id>" or "nces:<PPIN>"
  state TEXT NOT NULL,
  name TEXT NOT NULL,
  match_key TEXT NOT NULL,
  faith TEXT,                     -- FaithTradition concept: the listing's category, or the name
  place TEXT NOT NULL,            -- FaithPlaceKind concept
  city TEXT,
  ein TEXT,                       -- the one IRS organization with this name in this town
  as_of TEXT NOT NULL, loaded TEXT NOT NULL
) WITHOUT ROWID;
CREATE INDEX IF NOT EXISTS faith_places_match ON faith_places (state, match_key);

-- Websites, by whose they are: "ein:<nine digits>", "charity:<state>:<number>" or a faith_places id.
CREATE TABLE IF NOT EXISTS websites (
  owner TEXT NOT NULL,
  domain TEXT NOT NULL,           -- without www, lower case
  url TEXT NOT NULL,
  source TEXT NOT NULL,           -- who printed it
  PRIMARY KEY (owner, domain)
) WITHOUT ROWID;
CREATE INDEX IF NOT EXISTS websites_domain ON websites (domain, owner);

CREATE INDEX IF NOT EXISTS state_nonprofits_kinds ON state_nonprofits (state, nature, status, cause, faith, also_business, match_key);
CREATE INDEX IF NOT EXISTS faith_places_kinds ON faith_places (state, faith, place, match_key);
DELETE FROM facets WHERE kind IN ('nonprofit', 'charity');
