-- Every e-filed Form 990 of the last three index years, one for each organization and tax period (the last one filed, which is
-- the amended return where there is one). `filings` above keeps only the newest; this lets earlier years be read and compared.
CREATE TABLE IF NOT EXISTS filings_past (ein TEXT NOT NULL, period TEXT NOT NULL, object_id TEXT NOT NULL, form TEXT, PRIMARY KEY (ein, period)) WITHOUT ROWID;
