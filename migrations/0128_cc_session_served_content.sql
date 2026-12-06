-- 0128_cc_session_served_content.sql
--
-- Pins the content a check-in actually served, so scoring reads it back rather
-- than guessing at it again.
--
-- WHAT WAS WRONG
--
-- `scoreWithServedContent` re-derived the served item by calling
-- `buildServedTask` -> `buildRunnerTask`, which re-runs `stablePick` against
-- the item pool AS IT STANDS AT SCORE TIME. The served `item_bank_id` was
-- already on the response row and was used only to *flag* a disagreement, not
-- to score from. Three consequences:
--
--   1. A pool that changed between serve and score (an item deactivated, a new
--      one added) shifts `stablePick`'s modulo and the answer is scored against
--      an item the member never saw. Flagged, but still scored wrong.
--   2. Pinning by id alone would not fix it either, because an item's `content`
--      can be EDITED in place — the content pipeline exists so that AI-written
--      items get reviewed and corrected. An id stops meaning a fixed prompt the
--      moment the row behind it is editable.
--   3. `similarities` serves FOUR items via `itemBankIds` and sets
--      `itemBankId` to null, while `cc_task_responses` has a single
--      `item_bank_id` column. So the four prompts a member answered were
--      recorded NOWHERE, and the mismatch check was vacuous for that task:
--      `contentMismatch` needs both sides non-null and both are null, so
--      `served_content_mismatch` could never fire for the one task that
--      produces the `unmatched_answers` review flag.
--
-- And selection cannot become exposure-aware until this is closed. Once
-- `stablePick` depends on what the member has seen, re-derivation is
-- GUARANTEED to diverge, because the history at score time is not the history
-- at serve time. CLAUDE.md's open issue says to pin the scoring path first for
-- exactly this reason.
--
-- WHAT THIS DOES
--
-- One row per (session, task): the content as served, plus the ids it came
-- from. Written once when the runner first builds the session and never
-- updated, so it is a snapshot and not a second mutable copy. Scoring reads it
-- back; the admin review queue can show a human the prompt the member actually
-- answered, including for `similarities`.
--
-- WHY A TABLE AND NOT A COLUMN
--
-- The pin has to exist BEFORE the member answers, and a `cc_task_responses`
-- row only exists after. `item_bank_ids` is an array because `similarities`
-- serves four; `content` is the authority either way, and the ids are kept for
-- provenance and for exposure tracking later.
--
-- UID NOTE: no `user_id`, deliberately, following `cc_task_responses`. The
-- member is reached through `session_id -> cc_sessions.user_id`, which is
-- already `text references profiles(id)`. A second copy of the identity here
-- would be a second thing to keep right. So the UID audit rule does not apply
-- to this table.
--
-- Additive. Creates an empty table; changes no existing row and no member-facing
-- behaviour. `cc_task_responses` holds zero rows in Development, so there is
-- nothing to backfill.

begin;

create table if not exists public.cc_session_served_content (
  id                  uuid primary key default gen_random_uuid(),
  session_id          uuid not null references public.cc_sessions(id) on delete cascade,
  task_definition_id  text not null references public.cc_task_definitions(id),
  language            text not null,
  item_bank_id        uuid references public.cc_item_bank(id),
  item_bank_ids       uuid[] not null default '{}',
  rotation_form_id    uuid references public.cc_rotation_forms(id),
  content             jsonb not null,
  served_at           timestamptz not null default now(),
  -- Write-once per task in a session. Two concurrent runner fetches race here,
  -- and the loser's `on conflict do nothing` is the correct outcome: the first
  -- pin is what the member saw.
  constraint cc_session_served_content_unique unique (session_id, task_definition_id)
);

comment on table public.cc_session_served_content is
  'The content each task actually served in a check-in, snapshotted at serve time. Write-once. Scoring reads this instead of re-deriving the selection, so an item that was deactivated, added or edited after serving cannot change how an answer is scored.';

comment on column public.cc_session_served_content.content is
  'The runner task''s `content` exactly as served. The authority for scoring — not the ids, which can be edited behind them.';

comment on column public.cc_session_served_content.item_bank_ids is
  'Every item id served for this task. `similarities` serves four; most tasks serve one and also set item_bank_id. Kept for provenance and for exposure-aware selection later.';

-- The scorer and the runner both read by (session, task); the unique
-- constraint's index already serves that. This one is for exposure queries:
-- which items has this member been served before.
create index if not exists cc_session_served_content_items_idx
  on public.cc_session_served_content using gin (item_bank_ids);

-- RLS on, zero policies — the backend-only model from `0120_backend_only_rls_cleanup`
-- and kept by `0122`. Authorisation lives in Express; with RLS enabled and no
-- policy, the anon and authenticated Supabase roles can read nothing here, so
-- the REST API cannot serve these snapshots past the ownership checks. Do not
-- add a policy: `auth.uid()` is NULL in this database, so any policy written
-- against it denies every request anyway.
--
-- Stated explicitly rather than inherited. 0120 only secured the tables that
-- existed when it ran, so it does not cover this one. The Supabase project
-- happens to enable RLS on new public tables by default — verified: a plain
-- `create table public.x` comes back `relrowsecurity = true` — so this table
-- is already protected in Development. But that is an environment default, not
-- something this file guarantees, and `db-sync.mjs` replays these migrations
-- elsewhere. A table holding served prompts and idea units must not depend on
-- a default to stay closed.
alter table public.cc_session_served_content enable row level security;

commit;
