# Brain Coach voice dashboard: verification and gaps

Development only (`vyva-b2c-v2`). Production and B2B untouched. Migrations 0125 and 0126 are additive.

## Verified
- Shared metric module: 20 tests (worked example "1 of 2 points confirmed · 1 awaiting review", denominator rules).
- Server: 14 tests with a fake pool. Member event validation, ownership (another member's session behaves as not found), idempotent ingest, snapshot expiry and revocation, filter validation, snapshot payload carries no labels or evidence.
- Client: 4 `useLiveFeed` tests. Out-of-order, duplicate delivery, reconnect reconciliation, failure bound and retry.
- DB (rolled-back transaction): pending excluded from the accuracy denominator, duplicate detail is a no-op, resolve applies once.
- Typecheck: no errors in the new files. Existing errors elsewhere are unchanged.

## Not yet verified
- Browser run at mobile and desktop widths.
- Page-level component tests (empty states, share actions).
- Saved result agreeing across session detail, overview and snapshot, checked via SQL.

## Data gaps
- The runner records finished sessions only. Live stages (listening, answering, disconnect) need the voice client to call the member event route. Device and response mode are captured the same way.
- Only Reverse Digits and Immediate Story Recall have practice items and scorers. Word Position, Target Counting, Number Sequences, Remaining-Item Arithmetic and Opposites have none staged; riddle and Curious Minds content is stored but not served.
- No admin-to-workspace mapping exists. Scope is a hook (`ALL_SCOPE`) until one does.
- Aggregation is in memory over at most 90 days and 20k rows.
- Real voice sessions in Development: zero. Only labelled synthetic demonstration sessions exist.
- Server tests under `server/lib/brainCoach/dashboard/` need `DATABASE_URL` set to run (project config), though they use no database.
