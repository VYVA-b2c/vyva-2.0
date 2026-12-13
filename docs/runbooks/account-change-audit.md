# Consumer account-change audit

Account changes in `public.users` now produce committed history in the private
`private_account_audit.account_changes` table. This is account/authentication
history, not a medical-record audit or a generated summary.

## Read history

An existing authenticated administrator can request:

`GET /api/admin/account-audit?accountId=<account-id>&limit=50`

Results contain the operation/time, changed field names, exact before/after
values for non-secret account fields, authenticated account ID/auth method,
server-generated request ID, route template, HTTP method and database principal.
Use `nextBefore` as the next request's `before` cursor. Responses are not cached.
Ordinary accounts and anonymous callers cannot read audit history. Requests are
rate-limited before authentication and database access (60/minute per client IP).

Operators with authorized database access can also SELECT from the private table.
It is not exposed to the Supabase anonymous, authenticated or service-role API
roles. Audit rows cannot normally be updated, deleted or truncated. No account
values or credentials are printed to application logs by this implementation.

Passwords, reset tokens and unknown future account columns have redacted values.
Their field names still appear if changed. Non-secret values can contain personal
contact information; keep access restricted. This audit does not retain reusable
credentials, access-link tokens, authorization headers, request bodies or raw URLs.

## Attribution

- `authenticated_account`: verified server session or successfully checked
  sign-in/reset credential. The account ID identifies the authenticated account,
  not proof of which human was at the device.
- `unauthenticated_request`: for example, a password-reset request before proof
  of ownership. Do not equate its target account with an authenticated initiator.
- `system_job`: trusted server code explicitly using `withAccountAuditJob`.
- `database_session_unattributed`: direct SQL, old application versions or code
  without request context. `database_user` identifies the database principal;
  it does not identify a human using a shared database role.

`GET /api/auth/me` changes last-seen metadata on legacy sessions. It is now recorded
as an account mutation with the authenticated account and request ID. Request IDs
are generated on the server and returned as `X-Vyva-Audit-Request-Id`. Caller
headers/body cannot override audit attribution. Only the matched Express route
template is retained, so URL tokens and query parameters are not copied.

Application writes must use `withAccountAudit(database, async tx => ...)`. Its
short transaction sets local attribution, performs the mutation and restores any
prior context. The trigger inserts history in the same transaction. If history
cannot be saved, the account write fails and rolls back; there is no unaudited
retry. No-op updates produce no history. Failed or rolled-back transactions are
not committed account changes and therefore produce no retained rows.

Database owners/superusers can change schema or impersonate application context;
this is not cryptographic, tamper-proof attribution against a privileged database
administrator. Use separately named database identities for human direct SQL
and named job contexts for background tasks when attributable operations matter.

## Release

1. Merge the reviewed GitHub PR after required CI, including the disposable
   PostgreSQL audit proofs, passes.
2. Apply `migrations/20261213111851_account_change_audit.sql` atomically to the
   intended Consumer database. It creates private audit storage and a trigger,
   without updating/backfilling any existing account rows.
3. Publish the exact merged `main` commit; confirm the canonical production alias
   points to that deployment. There is no runtime schema/bootstrap migration.
4. Test with a **new synthetic account**, new self-profile/memberships and a fresh
   short-lived passwordless link. Use a clean HTTP cookie jar or isolated browser
   session; opening an old authenticated browser can itself update that old
   account's last-seen timestamp.
5. Match returned request IDs against history for access-link sign-in, session
   refresh and a switch between two newly created authorized synthetic profiles.
   Verify wrong-profile/anonymous audit access is denied; test no-op/redaction/
   rollback/immutability on disposable PostgreSQL in CI. Direct SQL fixture writes
   must remain visibly database-session-unattributed unless they have an honest
   separately identified database principal.
6. Compare pre-existing-row fingerprints and saved-summary digests before/after.
   Keep synthetic contacts empty, calls/generation disabled and all campaigns off.

History starts when this trigger is installed. It cannot reconstruct the missing
before-image or initiating actor for the earlier Karim account-row discrepancy.
Existing records and saved summaries are not backfilled, rewritten or relabeled.
