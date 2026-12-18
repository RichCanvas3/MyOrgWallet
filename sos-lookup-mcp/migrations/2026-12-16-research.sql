-- Where each organization's newest e-filed Form 990 sits in the IRS's monthly archives, so one filing can be read by itself.
CREATE TABLE IF NOT EXISTS filings (
  ein TEXT PRIMARY KEY, object_id TEXT NOT NULL, archive TEXT NOT NULL, start INTEGER NOT NULL, size INTEGER NOT NULL, form TEXT, period TEXT NOT NULL
) WITHOUT ROWID;
-- The contact each nonprofit or college named in its newest federal single audit (Federal Audit Clearinghouse, public data).
CREATE TABLE IF NOT EXISTS audits (
  ein TEXT PRIMARY KEY, report_id TEXT NOT NULL, year INTEGER NOT NULL, accepted TEXT, contact TEXT, contact_title TEXT, email TEXT, phone TEXT, signer TEXT, signer_title TEXT
) WITHOUT ROWID;
-- What was collected about one organization when a steward opened its details. `data` is a Research (records.ts).
CREATE TABLE IF NOT EXISTS research (owner TEXT PRIMARY KEY, name TEXT NOT NULL, data TEXT NOT NULL, collected TEXT NOT NULL) WITHOUT ROWID;
