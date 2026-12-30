# Admin migration history

The Supabase CLI compares migration versions against the database's migration ledger. The baseline through `20261229212651` covers 252 recorded versions. The production database still holds the original statements. The application migrations under the repository root's `migrations/` directory have their own workflow.

## What this directory contains

- 249 `*_history_only.sql` files contain a comment and no SQL. They keep the recorded timestamps in order without publishing private content, replaying historical data changes or deleting ledger entries.
- `20261125190120_preview_package_schema_baseline.sql` provides the minimum schema needed for package tests on an empty preview. The version corresponds to the original subscription plans and entitlements migration. This file is a partial preview snapshot, previously named `20261206204848_package_schema_prerequisites.sql`. It does not reproduce the original production migration. Its guards leave existing tables untouched.
- The two package scripts use the timestamps actually recorded in Supabase. The former local versions `20261206204849` and `20261206210041` map to `20261206210107` and `20261206210948` respectively. The SQL matches the recorded statements after normalizing line endings and trimming outer whitespace.

**A fresh replay only bootstraps the preview package schema.** Use a verified database backup for recovery or for provisioning a full copy. Never promote an empty replay as a replacement for an existing database. A matching version list alone cannot prove schema equivalence. Older previews may still contain the former timestamps. Check their contents and preserve any needed data before rebuilding them.

## Checking a change

Run `supabase migration list --linked` and `supabase db push --linked --dry-run` from the repository root after confirming the intended project. At this baseline there should be no unmatched versions or pending SQL. For future releases, investigate any difference beyond the reviewed new migrations. Keep release approval separate from checking the plan.

Add new migrations with unique, later timestamps. Never change an applied migration or use a marker to hide a new difference. Keep private data, proprietary content and credentials out of this public tree. The offline test in `migrations/supabaseMigrationHistory.test.ts` locks the historical version set, verifies that the markers contain no executable statements and checks all three preview scripts. The package integration suite exercises replay in a disposable PostgreSQL database.
