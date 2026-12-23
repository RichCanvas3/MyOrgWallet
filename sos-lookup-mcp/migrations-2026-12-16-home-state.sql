-- The state an out-of-state registrant was formed in, so a lookup there also finds it. Null for one formed at home.
ALTER TABLE entities ADD COLUMN home TEXT;
CREATE INDEX IF NOT EXISTS entities_home ON entities (home, name_key) WHERE home IS NOT NULL;
