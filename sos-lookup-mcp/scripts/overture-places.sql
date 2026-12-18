-- Places of worship and religious organizations in the United States, from Overture Maps (https://overturemaps.org),
-- for `npm run load -- faith`. Run it with DuckDB, a release at a time:
--   duckdb -c "SET VARIABLE release = '2026-10-21.0'; .read scripts/overture-places.sql"
-- It writes faith-places.csv, without streets, phone numbers or people. Overture's places are open data: CDLA-Permissive-2.0
-- and Apache-2.0. Closed places, and ones Overture is less than 70% sure of, are left out.
INSTALL httpfs; LOAD httpfs; SET s3_region = 'us-west-2';
COPY (
  SELECT id, names.primary AS name, basic_category AS basic, taxonomy.primary AS category, websites[1] AS website, addresses[1].locality AS city, addresses[1].region AS state,
    getvariable('release') AS release
  FROM read_parquet('s3://overturemaps-us-west-2/release/' || getvariable('release') || '/theme=places/type=place/*', hive_partitioning = 1)
  WHERE addresses[1].country = 'US' AND confidence >= 0.7 AND coalesce(operating_status, 'open') <> 'permanently_closed' AND names.primary IS NOT NULL
    AND (list_contains(taxonomy.hierarchy, 'place_of_worship') OR list_contains(taxonomy.hierarchy, 'religious_organization') OR basic_category IN ('place_of_worship', 'religious_organization'))
) TO 'faith-places.csv' (HEADER);
