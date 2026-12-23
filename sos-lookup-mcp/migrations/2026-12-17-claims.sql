-- Who asked to be linked to an organization in the directory (src/claims.ts). Run once on sos-lists.
CREATE TABLE IF NOT EXISTS directory_claims (
  profile TEXT NOT NULL, account TEXT NOT NULL, account_name TEXT NOT NULL, person TEXT NOT NULL,
  state TEXT NOT NULL CHECK (state IN ('open', 'matched', 'accepted', 'refused')), domain TEXT, -- domain: proved by a DNS record
  asked_at TEXT NOT NULL, updated_at TEXT NOT NULL, decided_by TEXT, PRIMARY KEY (profile, account)
) WITHOUT ROWID;
CREATE INDEX IF NOT EXISTS directory_claims_states ON directory_claims (state, updated_at);
CREATE INDEX IF NOT EXISTS directory_claims_accounts ON directory_claims (account);
-- An organization is linked to one account.
CREATE UNIQUE INDEX IF NOT EXISTS directory_claims_one ON directory_claims (profile) WHERE state = 'accepted';
