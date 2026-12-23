-- How an organization is made up and who it belongs with. Run once on sos-lists.
-- Another listing of the same organization: opening it opens the one profile.
CREATE TABLE IF NOT EXISTS directory_listings (listing TEXT PRIMARY KEY, profile TEXT NOT NULL) WITHOUT ROWID;
CREATE INDEX IF NOT EXISTS directory_listings_profile ON directory_listings (profile);
-- What a community list and the organization's own pages say: src/profile/community.ts, Community.
CREATE TABLE IF NOT EXISTS directory_community (profile TEXT PRIMARY KEY, place TEXT, tradition TEXT, at TEXT NOT NULL, data TEXT NOT NULL CHECK (json_valid(data))) WITHOUT ROWID;
CREATE INDEX IF NOT EXISTS directory_community_places ON directory_community (place, profile);
-- One organization's relationship to another, to a network or to a tradition. `target` is a directory ID or a key such as "tradition:elca".
CREATE TABLE IF NOT EXISTS directory_relations (profile TEXT NOT NULL, kind TEXT NOT NULL, target TEXT NOT NULL, name TEXT NOT NULL, source TEXT, PRIMARY KEY (profile, kind, target)) WITHOUT ROWID;
CREATE INDEX IF NOT EXISTS directory_relations_target ON directory_relations (target, kind, profile);
-- The picture the organization's own page shows beside the person, by its address there. It is not copied.
ALTER TABLE directory_affiliations ADD COLUMN photo TEXT;
