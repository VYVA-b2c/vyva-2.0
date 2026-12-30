BEGIN;
-- Draft only. Apply as the private budget owner after review. No grants to PUBLIC.
-- Grant EXECUTE only to the backend role. Never turn on renewal during migration.
ALTER TABLE med_scan_private.budget ADD COLUMN monthly_enabled boolean NOT NULL DEFAULT false;
CREATE FUNCTION med_scan_private.roll_month(expected text) RETURNS void
LANGUAGE sql SECURITY DEFINER SET search_path = pg_catalog AS $$
 UPDATE med_scan_private.budget SET
   valid_until=(date_trunc('month',current_timestamp AT TIME ZONE 'UTC') + interval '1 month') AT TIME ZONE 'UTC',
   used_requests=0, used_micro_usd=0
 WHERE singleton=1 AND approved AND monthly_enabled AND profile=expected
   AND cap_micro_usd=10000000 AND request_cap=500 AND reserve_micro_usd=20000
   AND valid_until <= date_trunc('month',current_timestamp AT TIME ZONE 'UTC') AT TIME ZONE 'UTC'
   AND valid_until = date_trunc('month',valid_until AT TIME ZONE 'UTC') AT TIME ZONE 'UTC';
$$;
REVOKE ALL ON FUNCTION med_scan_private.roll_month(text) FROM PUBLIC;
COMMIT;
