-- sos-lists: every list that is not a business register, with the sync positions, the filter counts and what stewards added.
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
  church INTEGER,                  -- 1: the IRS lists it as a church. Most churches have no NTEE code
  cause TEXT,                      -- NTEE major group letter: from ntee, X for a church, or read from the name
  faith TEXT,                      -- FaithTradition concept, read from the name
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
  cause TEXT, cause_from TEXT,    -- NTEE letter, and who says so: state, irs or name
  faith TEXT,                     -- FaithTradition concept, read from the name
  as_of TEXT NOT NULL,            -- YYYY-MM-DD: the date of the list this row came from
  loaded TEXT NOT NULL,
  PRIMARY KEY (state, charity_id)
) WITHOUT ROWID;
CREATE INDEX IF NOT EXISTS charities_match ON charities (state, match_key);
CREATE INDEX IF NOT EXISTS charities_register ON charities (state, register_number);
CREATE INDEX IF NOT EXISTS charities_ein ON charities (ein);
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
CREATE INDEX IF NOT EXISTS nonprofits_kinds ON nonprofits (state, subsection, cause, faith, match_key);
CREATE INDEX IF NOT EXISTS charities_kinds ON charities (state, status, may_solicit, cause, faith, match_key);
CREATE INDEX IF NOT EXISTS state_nonprofits_kinds ON state_nonprofits (state, nature, status, cause, faith, also_business, match_key);
CREATE INDEX IF NOT EXISTS faith_places_kinds ON faith_places (state, faith, place, match_key);
CREATE TABLE IF NOT EXISTS facets (
  kind TEXT NOT NULL,   -- business, nonprofit, charity, state or faith
  state TEXT NOT NULL,
  a TEXT NOT NULL,      -- the first counted column (facetColumns in src/facets.ts). Empty when the source gives none
  b TEXT NOT NULL,      -- the other counted columns, joined with "|"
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
-- Where each organization's newest e-filed Form 990 sits in the IRS's monthly archives, so one filing can be read by itself.
CREATE TABLE IF NOT EXISTS filings (
  ein TEXT PRIMARY KEY, object_id TEXT NOT NULL, archive TEXT NOT NULL, start INTEGER NOT NULL, size INTEGER NOT NULL, form TEXT, period TEXT NOT NULL
) WITHOUT ROWID;
-- Every e-filed Form 990 of the last three index years, one for each organization and tax period (the last one filed, which is
-- the amended return where there is one). `filings` above keeps only the newest; this lets earlier years be read and compared.
CREATE TABLE IF NOT EXISTS filings_past (ein TEXT NOT NULL, period TEXT NOT NULL, object_id TEXT NOT NULL, form TEXT, PRIMARY KEY (ein, period)) WITHOUT ROWID;
-- The contact each nonprofit or college named in its newest federal single audit (Federal Audit Clearinghouse, public data).
CREATE TABLE IF NOT EXISTS audits (
  ein TEXT PRIMARY KEY, report_id TEXT NOT NULL, year INTEGER NOT NULL, accepted TEXT, contact TEXT, contact_title TEXT, email TEXT, phone TEXT, signer TEXT, signer_title TEXT
) WITHOUT ROWID;
-- What was collected about one organization when a steward opened its details. `data` is a Research (records.ts).
CREATE TABLE IF NOT EXISTS research (owner TEXT PRIMARY KEY, name TEXT NOT NULL, data TEXT NOT NULL, collected TEXT NOT NULL) WITHOUT ROWID;
-- Organizations whose tax exemption the IRS ended because they filed nothing for three years, and that have not got it
-- back. Many have closed. The IRS does not say which, so they are never called dissolved.
CREATE TABLE IF NOT EXISTS revocations (
  ein TEXT PRIMARY KEY, name TEXT NOT NULL, match_key TEXT NOT NULL, dba TEXT, city TEXT, state TEXT NOT NULL, subsection TEXT, cause TEXT, faith TEXT, revoked TEXT, as_of TEXT NOT NULL, loaded TEXT NOT NULL
) WITHOUT ROWID;
CREATE INDEX IF NOT EXISTS revocations_match ON revocations (state, match_key, ein);
CREATE INDEX IF NOT EXISTS revocations_kinds ON revocations (state, cause, faith, match_key, ein);
-- What MyOrgWallet keeps about an organization beyond the registers' rows (src/profiles.ts). `id` is the organization's directory ID:
-- it never changes and is the one other systems carry. `record` is a ProfileFields, `research` its saved reports, newest first.
CREATE TABLE IF NOT EXISTS directory_profiles (
  id TEXT PRIMARY KEY,
  listing TEXT NOT NULL UNIQUE,    -- "ein:123456789", or the key of the one listing it was opened from
  name TEXT NOT NULL, name_key TEXT NOT NULL, state TEXT NOT NULL DEFAULT '', ein TEXT, phase TEXT, collection TEXT,
  standing TEXT NOT NULL DEFAULT 'Listed' CHECK (standing IN ('Listed', 'Closed', 'Merged')),
  record TEXT NOT NULL CHECK (json_valid(record)), research TEXT NOT NULL DEFAULT '[]' CHECK (json_valid(research)),
  created_at TEXT NOT NULL, updated_at TEXT NOT NULL, updated_by TEXT NOT NULL,
  merged_into TEXT, CHECK ((standing = 'Merged') = (merged_into IS NOT NULL)) -- merged_into: the profile it was merged into (src/merge.ts)
) WITHOUT ROWID;
CREATE INDEX IF NOT EXISTS directory_profiles_names ON directory_profiles (name_key, id);
CREATE INDEX IF NOT EXISTS directory_profiles_states ON directory_profiles (state, name_key, id);
CREATE INDEX IF NOT EXISTS directory_profiles_phases ON directory_profiles (phase, name_key, id);
CREATE INDEX IF NOT EXISTS directory_profiles_ein ON directory_profiles (ein);
CREATE INDEX IF NOT EXISTS directory_profiles_updated ON directory_profiles (updated_at, id);
CREATE INDEX IF NOT EXISTS directory_profiles_merged ON directory_profiles (merged_into) WHERE merged_into IS NOT NULL;
-- The people directory (src/people.ts). `id` is the person's directory ID, and `details` their email, phone and LinkedIn. Details never
-- leave MyOrgWallet: another system is given the ID and the name.
CREATE TABLE IF NOT EXISTS directory_people (
  id TEXT PRIMARY KEY, name TEXT NOT NULL, name_key TEXT NOT NULL, email TEXT, linkedin TEXT,
  details TEXT NOT NULL CHECK (json_valid(details)), created_at TEXT NOT NULL, updated_at TEXT NOT NULL
) WITHOUT ROWID;
CREATE INDEX IF NOT EXISTS directory_people_names ON directory_people (name_key, id);
CREATE INDEX IF NOT EXISTS directory_people_email ON directory_people (email) WHERE email IS NOT NULL;
CREATE INDEX IF NOT EXISTS directory_people_linkedin ON directory_people (linkedin) WHERE linkedin IS NOT NULL;
-- Who is reported at which organization. `person_key` finds the same person on the organization's own record.
CREATE TABLE IF NOT EXISTS directory_affiliations (
  profile TEXT NOT NULL, person TEXT NOT NULL, person_key TEXT NOT NULL, role TEXT, board INTEGER NOT NULL DEFAULT 0,
  confirmed INTEGER NOT NULL DEFAULT 0, -- 1: a steward saved them as a contact. 0: a source names them
  source TEXT, url TEXT, updated_at TEXT NOT NULL, photo TEXT, -- photo: its address on the organization's own page
  duties TEXT, found TEXT CHECK (found IS NULL OR json_valid(found)), -- duties: what a page says they do. found: every place that names them
  PRIMARY KEY (profile, person)
) WITHOUT ROWID;
CREATE INDEX IF NOT EXISTS directory_affiliations_person ON directory_affiliations (person, profile);
CREATE UNIQUE INDEX IF NOT EXISTS directory_affiliations_key ON directory_affiliations (profile, person_key);
-- The assistant's conversation about an organization, or about one person there.
CREATE TABLE IF NOT EXISTS directory_discussions (
  id INTEGER PRIMARY KEY AUTOINCREMENT, profile TEXT NOT NULL, person TEXT NOT NULL DEFAULT '', actor TEXT NOT NULL, label TEXT NOT NULL,
  request_id TEXT NOT NULL, at TEXT NOT NULL, entries TEXT NOT NULL CHECK (json_valid(entries)), UNIQUE (actor, request_id)
);
CREATE INDEX IF NOT EXISTS directory_discussions_about ON directory_discussions (profile, person, id);
-- Finances, checks and other registrations, one current answer of each kind.
CREATE TABLE IF NOT EXISTS directory_facts (
  profile TEXT NOT NULL, kind TEXT NOT NULL CHECK (kind IN ('finances', 'checks', 'ids')), at TEXT NOT NULL, data TEXT NOT NULL CHECK (json_valid(data)), PRIMARY KEY (profile, kind)
) WITHOUT ROWID;
CREATE TABLE IF NOT EXISTS directory_images (
  profile TEXT NOT NULL, about TEXT NOT NULL, type TEXT NOT NULL CHECK (type IN ('image/jpeg', 'image/png', 'image/webp')), data TEXT NOT NULL,
  source TEXT NOT NULL DEFAULT '', actor TEXT NOT NULL, at TEXT NOT NULL, people INTEGER, PRIMARY KEY (profile, about)
);
-- How an organization is made up and who it belongs with.
-- Another listing of the same organization: opening it opens the one profile.
CREATE TABLE IF NOT EXISTS directory_listings (listing TEXT PRIMARY KEY, profile TEXT NOT NULL) WITHOUT ROWID;
CREATE INDEX IF NOT EXISTS directory_listings_profile ON directory_listings (profile);
-- What a community list and the organization's own pages say: src/profile/community.ts, Community.
CREATE TABLE IF NOT EXISTS directory_community (profile TEXT PRIMARY KEY, place TEXT, tradition TEXT, at TEXT NOT NULL, data TEXT NOT NULL CHECK (json_valid(data))) WITHOUT ROWID;
CREATE INDEX IF NOT EXISTS directory_community_places ON directory_community (place, profile);
-- One organization's relationship to another, to a network or to a tradition. `target` is a directory ID or a key such as "tradition:elca".
CREATE TABLE IF NOT EXISTS directory_relations (profile TEXT NOT NULL, kind TEXT NOT NULL, target TEXT NOT NULL, name TEXT NOT NULL, source TEXT, PRIMARY KEY (profile, kind, target)) WITHOUT ROWID;
CREATE INDEX IF NOT EXISTS directory_relations_target ON directory_relations (target, kind, profile);
-- Who asked to be linked to an organization in the directory (src/claims.ts).
CREATE TABLE IF NOT EXISTS directory_claims (
  profile TEXT NOT NULL, account TEXT NOT NULL, account_name TEXT NOT NULL, person TEXT NOT NULL,
  state TEXT NOT NULL CHECK (state IN ('open', 'matched', 'accepted', 'refused')), domain TEXT, -- domain: proved by a DNS record
  asked_at TEXT NOT NULL, updated_at TEXT NOT NULL, decided_by TEXT, PRIMARY KEY (profile, account)
) WITHOUT ROWID;
CREATE INDEX IF NOT EXISTS directory_claims_states ON directory_claims (state, updated_at);
CREATE INDEX IF NOT EXISTS directory_claims_accounts ON directory_claims (account);
-- An organization is linked to one account.
CREATE UNIQUE INDEX IF NOT EXISTS directory_claims_one ON directory_claims (profile) WHERE state = 'accepted';
-- Who lives in each town, from the Census Bureau's American Community Survey: src/profile/community.ts, Area. It describes the town.
CREATE TABLE IF NOT EXISTS census_places (state TEXT NOT NULL, key TEXT NOT NULL, name TEXT NOT NULL, data TEXT NOT NULL CHECK (json_valid(data)), PRIMARY KEY (state, key)) WITHOUT ROWID;
