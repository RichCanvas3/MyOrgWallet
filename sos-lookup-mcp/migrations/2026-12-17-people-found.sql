-- What a page says a person does there, and every place that names them: src/profile/community.ts, Named.
ALTER TABLE directory_affiliations ADD COLUMN duties TEXT;
ALTER TABLE directory_affiliations ADD COLUMN found TEXT CHECK (found IS NULL OR json_valid(found));
