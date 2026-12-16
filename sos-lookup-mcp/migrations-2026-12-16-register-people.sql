-- Run once on the live database before deploying: npx wrangler d1 execute sos-mcp --remote --file migrations-2026-12-16-register-people.sql
ALTER TABLE entities ADD COLUMN ein TEXT;
ALTER TABLE entities ADD COLUMN people TEXT;
