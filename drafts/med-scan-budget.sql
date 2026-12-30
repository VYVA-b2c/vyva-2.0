-- DRAFT ONLY. Never auto-run. No funded row or approval is supplied.
-- Private schema, owned by migration role. Grant only USAGE, SELECT on
-- budget, UPDATE on the two counters and INSERT on reservations to the
-- verified server role. Never expose this schema to client roles.
BEGIN;
CREATE SCHEMA med_scan_private;
REVOKE ALL ON SCHEMA med_scan_private FROM PUBLIC;
CREATE TABLE med_scan_private.budget (
  singleton integer PRIMARY KEY CHECK (singleton = 1),
  approved boolean NOT NULL DEFAULT false,
  profile text NOT NULL,
  valid_until timestamptz NOT NULL,
  request_cap bigint NOT NULL CHECK (request_cap > 0),
  cap_micro_usd bigint NOT NULL CHECK (cap_micro_usd > 0),
  reserve_micro_usd bigint NOT NULL CHECK (reserve_micro_usd > 0),
  used_requests bigint NOT NULL DEFAULT 0 CHECK (used_requests BETWEEN 0 AND request_cap),
  used_micro_usd bigint NOT NULL DEFAULT 0 CHECK (used_micro_usd BETWEEN 0 AND cap_micro_usd)
);
CREATE TABLE med_scan_private.reservations (
  request_id uuid PRIMARY KEY,
  reserved_micro_usd bigint NOT NULL CHECK (reserved_micro_usd > 0),
  reserved_at timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP
);
REVOKE ALL ON ALL TABLES IN SCHEMA med_scan_private FROM PUBLIC;
COMMIT;
