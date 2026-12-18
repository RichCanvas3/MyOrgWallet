-- Who lives in each town, from the Census Bureau's American Community Survey: src/profile/community.ts, Area. It describes the town.
CREATE TABLE IF NOT EXISTS census_places (state TEXT NOT NULL, key TEXT NOT NULL, name TEXT NOT NULL, data TEXT NOT NULL CHECK (json_valid(data)), PRIMARY KEY (state, key)) WITHOUT ROWID;
