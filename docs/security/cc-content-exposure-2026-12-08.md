# Cognitive Compass content exposure — pointer

**8 Dec 2026.** A full exposure audit exists and is **held privately, outside
this repository, by the owner.** This file is the public pointer to it, so that
the audit is not repeated and the wrong remediation is not attempted.

The per-task inventory, the value hashes and the purge-request draft are in that
private document. This file carries the conclusions that change what someone
should do, and no inventory.

## What was established

- Several `cc_*` task configuration values seeded by
  `migrations/0050_cognitive_compass_foundation.sql` and `0051_…_fr_pt.sql` are
  public and **byte-identical to what the instrument serves today** — verified by
  hashing the published value against the live database, per element rather than
  in aggregate. CLAUDE.md names which fields, under the answer-key hard rule.
- The two `docs/audits/cognitive-compass-*` files describe items that have since
  been reseeded, so that part is largely stale. Measured, not assumed.
- The repository has **no forks**, so there is no fork object storage to chase.

## Three conclusions worth not re-deriving

**1. A GitHub Support purge is not the remedy, and requesting one for the
current migrations would be futile.** Support removes objects that are
*unreachable*. These are in `main`'s tree — live content, not history. Making
them unreachable means editing an applied migration, which this project forbids
and which would detach the file from its `supabase_migrations.schema_migrations`
row. A purge also cannot un-disclose: the values were public for five months
with no access log.

**2. The remedy is rotation. Purge, if any, comes after** — and by then it is
near-cosmetic, applying only to a superseded blob.

**3. Rotation must not be committed.** A new migration is exactly as public as
the old one, and `npm run check:content-exposure` would not catch it — that
check does not cover `cc_` content at all (measured; see CLAUDE.md). Replacement
values have to reach the database without entering this repository. The
`bc_editorial` pattern — a schema the repository does not reference, read by
Express as the schema owner — is the shape that holds.

## Status

Remediation is **not started**. It is being reviewed in controlled stages
covering the affected runtime paths, replacement-generation rules, migration
strategy, rollback plan and purge sequence before anything is changed.

Do not widen `check:content-exposure` to cover `cc_` content yet. Until the
values are out of the migrations, widening it turns CI permanently red on
applied files that cannot be edited.

## Related

- `docs/security/github-history-purge-request.md` — the standing purge request
  for earlier incidents, and the method for verifying a purge took effect.
- `CLAUDE.md`, "Answer keys never enter this repository" — the hard rule, the
  measured blind spot in the exposure check, and which fields are affected.
