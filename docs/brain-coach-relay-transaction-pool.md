# Scheduled Brain Coach relay — transaction-pool staging gate

The default application database and session-level advisory locks are unchanged.
Only scheduled relay operations (including receipt lookup, claim, consent lookup
and the associated inbound opt-out/voice claim) may use the optional dedicated
client. Unset `BC_RELAY_TRANSACTION_DATABASE_URL` to retain the session pool.
It is not enabled by this change.

The candidate URL must target the **same Supabase pooler host, user and database**
as the existing session-mode URL, on port 6543 instead of 5432, with
`sslmode=verify-full`. No additional connection-string overrides are accepted.
Invalid settings fail closed without contacting the provider. A changed URL
requires a process restart. The client uses two connections per runtime;
this is not a global concurrency bound.

## Staging only, before any production enablement

- Use an isolated relay database and a staging-only URL. Do not copy production
  recipient data or credentials. Disable all provider network egress and mock
  provider responses; do not send invitations, calls or reports.
- Confirm TLS certificate and hostname verification succeeds, and that the
  connection is actually in transaction mode. If it fails, do not relax TLS.
- Check scoped consent and opt-out reads, transaction advisory locks, duplicate
  occurrence rejection, receipt persistence and accepted receipt recovery.
- Exercise 20 concurrent logical runtimes and 400 fixture requests (100 unique
  occurrences); require exactly 100 unique claims, zero errors and no duplicate
  accepted replacements. Observe actual pooler connection counts and latency.
- Confirm other routes still use their original session client; session-level
  locks must never be routed through transaction mode.
- Record staging evidence and obtain explicit production enablement approval.
  Production rollback is removal of this optional variable and a fresh build;
  do not alter campaign or queue state.

Local model tests are not evidence of actual Supavisor staging behavior.
