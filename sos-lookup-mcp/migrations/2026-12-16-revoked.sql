-- Organizations whose tax exemption the IRS ended because they filed nothing for three years, and that have not got it
-- back. Many have closed. The IRS does not say which, so they are never called dissolved.
CREATE TABLE IF NOT EXISTS revocations (
  ein TEXT PRIMARY KEY, name TEXT NOT NULL, match_key TEXT NOT NULL, dba TEXT, city TEXT, state TEXT NOT NULL, subsection TEXT, cause TEXT, faith TEXT, revoked TEXT, as_of TEXT NOT NULL, loaded TEXT NOT NULL
) WITHOUT ROWID;
CREATE INDEX IF NOT EXISTS revocations_match ON revocations (state, match_key, ein);
CREATE INDEX IF NOT EXISTS revocations_kinds ON revocations (state, cause, faith, match_key, ein);
