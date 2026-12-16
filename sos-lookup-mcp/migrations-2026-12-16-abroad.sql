-- The IRS list of exempt organizations outside the United States says which country each one is in.
ALTER TABLE nonprofits ADD COLUMN country TEXT;
-- What is already in the registers, the IRS list or a charity registry is no longer added a second time.
ALTER TABLE added_organizations DROP COLUMN from_registry;
