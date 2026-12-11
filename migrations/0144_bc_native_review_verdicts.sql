-- 0144: where a native speaker's verdict goes
--
-- WHY THIS TABLE EXISTS
--
-- Before DRK Germany or Diputación de Zamora see this content, the de and es
-- sets want a native reader. That review is scheduled work with an external
-- deadline, and as of 10 Dec 2026 there was nowhere to record its result.
-- Verified by query, not assumed:
--
--   * `bc_editorial.voice_practice_items.review_status` is pinned to the single
--     value `editorial_prototype` by a CHECK constraint, so it cannot record
--     that anything was reviewed.
--   * `public.bc_content_items.reviewed_by` holds a free-text stamp, and every
--     value in it is an owner or process label: `karim` (1,802 rows),
--     `import-1b` (5,600), `owner_approval_2026-12-10` (400),
--     `owner_content_approval_levels_unreviewed_2026-12-10` (928),
--     `owner_directed_broadening_2026-12-10` (60),
--     `controlled-voice-pilot-2026-12-05` (4). Not one records a native reader.
--   * `riddle_bank_items.difficulty_confirmed` is a single boolean about
--     difficulty, with no reviewer, no date and no per-item verdict.
--
-- So a reviewer coming back with "item 37 reads oddly, item 52 is wrong" had no
-- destination. The outcome would have been a spreadsheet in someone's mail and
-- an owner stamp asserting review that no column could evidence. CLAUDE.md
-- already draws the distinction this table makes durable: **owner approval is
-- not native-speaker review.**
--
-- WHY THE VERDICT PINS A HASH
--
-- A native review approves a specific wording, not an item id. Editorial
-- content is editable on purpose — the pipeline exists so written items get
-- corrected — so an approval attached to an id alone would silently survive a
-- rewrite of the very sentence the reviewer read.
--
-- `voice_practice_items.content_hash` is already a GENERATED column over
-- locale + activity + prompt + answer_key (migration 0125), so it recomputes
-- the moment any of those change. A verdict therefore stores the hash **as
-- reviewed**, and approval is a join on current hash = reviewed hash. Edit the
-- item and its approval drops out by itself; nothing has to remember to revoke
-- it. Same reasoning as `cc_session_served_content` in 0128, where pinning by
-- id would not have been enough and the snapshot is the authority.
--
-- `native_review_status.lapsed_approvals` is the column that earns this table:
-- it counts approvals recorded against some *other* hash, which is exactly the
-- "this was approved, then edited, and nobody looked again" case.
--
-- WHY IT LIVES IN bc_editorial
--
-- A reviewer's note will quote the prompt it is about, and may quote the answer.
-- `bc_editorial` has no USAGE for `anon`, `authenticated` or `service_role`,
-- deliberately, so the Supabase REST API can never reach it. Notes belong
-- behind that wall. This migration adds no grant.
--
-- WHAT THIS MIGRATION DOES NOT DO
--
-- It records verdicts. It does not act on them: no release gate reads it yet,
-- and nothing here promotes, retires or re-levels an item. Wiring a release to
-- require `natively_approved` is a separate change, and a content decision
-- about which locales must clear that bar before which deployment.

do $$
declare
  items_table regclass;
  hash_generated boolean;
begin
  select to_regclass('bc_editorial.voice_practice_items') into items_table;
  if items_table is null then
    raise exception '0144: bc_editorial.voice_practice_items is absent';
  end if;

  select is_generated = 'ALWAYS'
    into hash_generated
    from information_schema.columns
   where table_schema = 'bc_editorial'
     and table_name = 'voice_practice_items'
     and column_name = 'content_hash';

  if hash_generated is not true then
    raise exception
      '0144: content_hash must be a generated column; lapsing approval depends on it';
  end if;
end $$;

create table if not exists bc_editorial.native_review_verdicts (
  id uuid primary key default gen_random_uuid(),

  -- The item as it was read. `reviewed_hash` is the item's content_hash at
  -- review time, copied rather than referenced: the item's own hash moves when
  -- it is edited, and this value must not move with it.
  editorial_item_id uuid not null
    references bc_editorial.voice_practice_items (id) on delete cascade,
  reviewed_hash text not null,

  -- Who reviewed it, in their own terms: a name, initials or an agency label.
  -- Free text on purpose — this records provenance for an audit, not a user
  -- account, and there is no reviewer table to reference.
  reviewer text not null check (length(btrim(reviewer)) > 0),

  verdict text not null check (verdict in ('approved', 'needs_change', 'rejected')),

  -- The reviewer's own words. May quote the prompt or the answer, which is why
  -- this table is inside bc_editorial and gets no grant.
  note text,

  -- Which round of review this came from, e.g. 'de-story-recall-2026-12'.
  batch text,

  reviewed_at timestamptz not null default now(),

  -- One verdict per reviewer per wording. A reviewer who looks again after the
  -- item changes writes a new row, because the hash differs; a reviewer who
  -- changes their mind about the same wording updates theirs.
  constraint native_review_verdicts_once
    unique (editorial_item_id, reviewed_hash, reviewer)
);

-- Deliberately no `locale` column. The locale is the item's, and a second copy
-- is a second thing to disagree — which is the mistake this project has paid
-- for repeatedly. Join for it.

create index if not exists native_review_verdicts_item_hash_idx
  on bc_editorial.native_review_verdicts (editorial_item_id, reviewed_hash);

create index if not exists native_review_verdicts_reviewer_idx
  on bc_editorial.native_review_verdicts (reviewer, reviewed_at desc);

-- One row per editorial item. `natively_approved` is true only while the
-- approved wording is still the current wording.
create or replace view bc_editorial.native_review_status as
select
  i.id                                   as editorial_item_id,
  i.locale,
  i.activity_key,
  i.version,
  i.content_hash,
  coalesce(cur.approved, false)          as natively_approved,
  cur.latest_verdict,
  cur.latest_reviewer,
  cur.latest_reviewed_at,
  coalesce(cur.verdicts, 0)              as verdicts_current_wording,
  coalesce(lapsed.approvals, 0)          as lapsed_approvals
from bc_editorial.voice_practice_items i
left join lateral (
  select
    bool_or(v.verdict = 'approved')                              as approved,
    count(*)                                                     as verdicts,
    (array_agg(v.verdict      order by v.reviewed_at desc))[1]   as latest_verdict,
    (array_agg(v.reviewer     order by v.reviewed_at desc))[1]   as latest_reviewer,
    (array_agg(v.reviewed_at  order by v.reviewed_at desc))[1]   as latest_reviewed_at
  from bc_editorial.native_review_verdicts v
  where v.editorial_item_id = i.id
    and v.reviewed_hash = i.content_hash
) cur on true
left join lateral (
  -- Approvals recorded against a wording this item no longer has: the item was
  -- approved, then edited, and nobody has re-approved it since.
  select count(*) as approvals
  from bc_editorial.native_review_verdicts v
  where v.editorial_item_id = i.id
    and v.reviewed_hash <> i.content_hash
    and v.verdict = 'approved'
) lapsed on true;

comment on table bc_editorial.native_review_verdicts is
  'Native-speaker review verdicts, pinned to the content_hash as reviewed so an '
  'approval lapses when the item is edited. Owner approval is recorded on '
  'public.bc_content_items.reviewed_by and is a different thing.';

comment on view bc_editorial.native_review_status is
  'One row per editorial item: natively_approved is true only while the '
  'approved wording is still current. lapsed_approvals counts approvals whose '
  'wording has since changed.';

do $$
declare
  tbl integer;
  vw integer;
  verdict_values integer;
begin
  select count(*) into tbl
    from information_schema.tables
   where table_schema = 'bc_editorial' and table_name = 'native_review_verdicts';

  select count(*) into vw
    from information_schema.views
   where table_schema = 'bc_editorial' and table_name = 'native_review_status';

  -- The view must return exactly one row per editorial item. A join that
  -- multiplies rows when two reviewers agree would be invisible until someone
  -- counted a locale twice.
  if tbl <> 1 or vw <> 1 then
    raise exception '0144: expected 1 table and 1 view, found % and %', tbl, vw;
  end if;

  if (select count(*) from bc_editorial.native_review_status)
     <> (select count(*) from bc_editorial.voice_practice_items) then
    raise exception
      '0144: native_review_status is not one row per item (% vs %)',
      (select count(*) from bc_editorial.native_review_status),
      (select count(*) from bc_editorial.voice_practice_items);
  end if;

  if (select count(*) from bc_editorial.native_review_verdicts) <> 0 then
    raise exception '0144: expected no verdicts yet, found %',
      (select count(*) from bc_editorial.native_review_verdicts);
  end if;

  if (select count(*) from bc_editorial.native_review_status
       where natively_approved) <> 0 then
    raise exception '0144: nothing is natively approved yet, so none may report it';
  end if;

  select count(*) into verdict_values
    from pg_constraint
   where conname like '%native_review_verdicts_verdict%'
     and pg_get_constraintdef(oid) like '%approved%needs_change%rejected%';

  if verdict_values < 1 then
    raise exception '0144: the verdict CHECK is missing its three values';
  end if;
end $$;
