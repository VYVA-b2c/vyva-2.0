-- 0148: make native approval fail closed when reviewers disagree.
--
-- Additive. Replaces the body of bc_editorial.native_review_status only. It
-- creates no table, drops nothing, and leaves no rows behind.
--
-- WHY
--
-- 0144 computed approval as bool_or(verdict = 'approved') over the verdicts
-- recorded against the item's current wording. That is fail-OPEN: one reviewer
-- approving and another rejecting the SAME wording yielded
-- natively_approved = true. For a gate whose purpose is to say "a native
-- speaker signed this off before a member saw it", a disagreement must never
-- read as a sign-off.
--
-- CONFLICT POLICY, stated explicitly so it is testable rather than implied:
--
--   natively_approved is true only when, for the item's CURRENT content_hash,
--     (a) at least one verdict exists, AND
--     (b) no verdict is 'needs_change' or 'rejected'.
--
--   One dissent makes it false however many approvals sit beside it. No
--   verdicts at all is also false -- unreviewed is not approved.
--
-- Equivalently: approval requires unanimity among the reviewers of that
-- wording. This is deliberately stricter than "latest verdict wins". A later
-- approval does not overrule an unresolved rejection; the objection is settled
-- by editing the item, which moves content_hash and empties the current-wording
-- verdict set anyway. That is the intended resolution path, and it is why no
-- timestamp tie-break is needed.
--
-- Two new columns make a conflict findable rather than merely suppressed:
--   dissenting_verdicts  -- needs_change/rejected count on the current wording
--   review_conflict      -- true when approvals and dissents both exist
--
-- 0144 is applied (tracking row 20261211054256) and is NOT edited or renamed
-- here. Its duplicate 0144 prefix, shared with
-- 0144_bc_expand_seven_english_voice_banks, is historical and cosmetic:
-- Supabase tracks migrations by timestamp version, not filename prefix, so
-- renaming the applied file would only detach it from its tracking row.
--
-- This file was 0147 until 0147_bc_release_ai_reviewed_instruction_follow_locales
-- merged and took the number while the PR was open. Renumbering THIS file was
-- free for the one reason renumbering 0144 would not have been: it has no
-- tracking row yet, because it has never been applied. Same situation as the
-- 0142 riddle release, which moved 0139 -> 0140 -> 0142 for the same reason.
-- A duplicate prefix would have been acceptable too; the next free number was
-- simply cheaper here.
--
-- TWO POSTGRES CONSTRAINTS LEARNED IN REHEARSAL, both recorded so the next
-- change to this view does not rediscover them:
--
--  1. `create or replace view` cannot insert a column mid-list or rename one.
--     It fails with 42P16 "cannot change name of view column". New columns are
--     therefore APPENDED after lapsed_approvals, not placed where they read
--     best.
--  2. PL/pgSQL cannot use SAVEPOINT / ROLLBACK TO SAVEPOINT. The verification
--     below isolates its scenarios by deleting its own probe rows between
--     them, tagged with a batch value nothing else uses.

begin;

-- Preflight: the objects 0144 created must already exist. If they do not, this
-- migration is out of order and must not create a view over a missing table.
do $$
begin
  if to_regclass('bc_editorial.native_review_verdicts') is null then
    raise exception
      'PREFLIGHT FAILED: bc_editorial.native_review_verdicts is missing. Apply 0144_bc_native_review_verdicts first.';
  end if;
  if to_regclass('bc_editorial.native_review_status') is null then
    raise exception
      'PREFLIGHT FAILED: bc_editorial.native_review_status is missing. Apply 0144_bc_native_review_verdicts first.';
  end if;
end $$;

create or replace view bc_editorial.native_review_status as
select
  i.id                                   as editorial_item_id,
  i.locale,
  i.activity_key,
  i.version,
  i.content_hash,
  -- Fail closed: at least one verdict, and no dissent, against this wording.
  coalesce(cur.verdicts, 0) > 0
    and coalesce(cur.dissents, 0) = 0    as natively_approved,
  cur.latest_verdict,
  cur.latest_reviewer,
  cur.latest_reviewed_at,
  coalesce(cur.verdicts, 0)              as verdicts_current_wording,
  coalesce(lapsed.approvals, 0)          as lapsed_approvals,
  -- Appended, not inserted: see constraint 1 in the header.
  coalesce(cur.dissents, 0)              as dissenting_verdicts,
  coalesce(cur.approvals, 0) > 0
    and coalesce(cur.dissents, 0) > 0    as review_conflict
from bc_editorial.voice_practice_items i
left join lateral (
  select
    count(*)                                                     as verdicts,
    count(*) filter (where v.verdict = 'approved')               as approvals,
    count(*) filter (where v.verdict in ('needs_change','rejected'))
                                                                 as dissents,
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

comment on view bc_editorial.native_review_status is
  'One row per editorial item. natively_approved requires at least one verdict '
  'against the current wording and NO needs_change or rejected verdict against '
  'it: reviewer disagreement fails closed, and unreviewed is not approved. '
  'review_conflict marks rows where approvals and dissents both exist. '
  'lapsed_approvals counts approvals whose wording has since changed.';

-- Verification. Raises rather than reports, so a re-run cannot quietly claim a
-- policy it does not implement.
do $$
declare
  probe_batch     constant text   := 'migration-0148-probe';
  -- Cleanup is restricted to these three names as well as the batch and the
  -- probe item, so a delete here can never reach a real reviewer's verdict
  -- even if something else were ever tagged with the same batch.
  probe_reviewers constant text[] := array[
    'probe-reviewer-a', 'probe-reviewer-b', 'probe-reviewer-c'
  ];
  probe_item   uuid;
  probe_hash   text;
  approved_now boolean;
  conflict_now boolean;
  lapsed_now   bigint;
  row_count    bigint;
  item_count   bigint;
  residue      bigint;
begin
  -- 1. Still one row per editorial item.
  select count(*) into row_count  from bc_editorial.native_review_status;
  select count(*) into item_count from bc_editorial.voice_practice_items;
  if row_count <> item_count then
    raise exception
      'VERIFY FAILED: view returns % rows for % editorial items; it must be one row per item.',
      row_count, item_count;
  end if;

  -- 2. Both new columns are present.
  if not exists (
    select 1 from information_schema.columns
     where table_schema = 'bc_editorial' and table_name = 'native_review_status'
       and column_name = 'dissenting_verdicts') then
    raise exception 'VERIFY FAILED: dissenting_verdicts column missing.';
  end if;
  if not exists (
    select 1 from information_schema.columns
     where table_schema = 'bc_editorial' and table_name = 'native_review_status'
       and column_name = 'review_conflict') then
    raise exception 'VERIFY FAILED: review_conflict column missing.';
  end if;

  -- 3. The policy itself, against a real row. Synthetic verdicts only; no
  --    content is touched. Scenarios are isolated by deleting the probe rows
  --    between them, because PL/pgSQL has no savepoints (constraint 2).
  select id, content_hash into probe_item, probe_hash
    from bc_editorial.voice_practice_items order by id limit 1;
  if probe_item is null then
    raise exception 'VERIFY FAILED: no editorial item to probe the policy with.';
  end if;

  -- 3a. Refuse to start if anything already carries the probe batch. Clearing
  --     rows of unknown provenance would be destroying data to make a check
  --     pass, so this raises instead of cleaning up.
  select count(*) into residue
    from bc_editorial.native_review_verdicts where batch = probe_batch;
  if residue <> 0 then
    raise exception
      'VERIFY FAILED: % row(s) already carry batch %. Refusing to clear rows this migration did not create; inspect them first.',
      residue, probe_batch;
  end if;

  -- 3b. Unreviewed is not approved.
  select natively_approved into approved_now
    from bc_editorial.native_review_status where editorial_item_id = probe_item;
  if approved_now then
    raise exception 'VERIFY FAILED: an item with no verdicts reads as approved.';
  end if;

  -- 3c. A lone approval on the current wording approves.
  insert into bc_editorial.native_review_verdicts
    (editorial_item_id, reviewed_hash, reviewer, verdict, batch)
  values (probe_item, probe_hash, 'probe-reviewer-a', 'approved', probe_batch);
  select natively_approved into approved_now
    from bc_editorial.native_review_status where editorial_item_id = probe_item;
  if not approved_now then
    raise exception 'VERIFY FAILED: a single approval on the current wording did not approve.';
  end if;

  -- 3d. A rejection beside it REVOKES approval. This is what 0144 got wrong.
  insert into bc_editorial.native_review_verdicts
    (editorial_item_id, reviewed_hash, reviewer, verdict, batch)
  values (probe_item, probe_hash, 'probe-reviewer-b', 'rejected', probe_batch);
  select natively_approved, review_conflict into approved_now, conflict_now
    from bc_editorial.native_review_status where editorial_item_id = probe_item;
  if approved_now then
    raise exception 'VERIFY FAILED: approval plus rejection on the same wording still reads as approved.';
  end if;
  if not conflict_now then
    raise exception 'VERIFY FAILED: approval plus rejection did not set review_conflict.';
  end if;

  -- 3e. needs_change blocks approval the same way.
  delete from bc_editorial.native_review_verdicts
   where editorial_item_id = probe_item
     and batch = probe_batch
     and reviewer = any(probe_reviewers);
  insert into bc_editorial.native_review_verdicts
    (editorial_item_id, reviewed_hash, reviewer, verdict, batch)
  values (probe_item, probe_hash, 'probe-reviewer-a', 'approved',     probe_batch),
         (probe_item, probe_hash, 'probe-reviewer-c', 'needs_change', probe_batch);
  select natively_approved into approved_now
    from bc_editorial.native_review_status where editorial_item_id = probe_item;
  if approved_now then
    raise exception 'VERIFY FAILED: approval plus needs_change still reads as approved.';
  end if;

  -- 3f. Wording changes lapse approval: an approval against a hash the item no
  --     longer has does not approve, and is counted as lapsed instead.
  delete from bc_editorial.native_review_verdicts
   where editorial_item_id = probe_item
     and batch = probe_batch
     and reviewer = any(probe_reviewers);
  insert into bc_editorial.native_review_verdicts
    (editorial_item_id, reviewed_hash, reviewer, verdict, batch)
  values (probe_item, probe_hash || '-superseded', 'probe-reviewer-a', 'approved', probe_batch);
  select natively_approved, lapsed_approvals into approved_now, lapsed_now
    from bc_editorial.native_review_status where editorial_item_id = probe_item;
  if approved_now then
    raise exception 'VERIFY FAILED: an approval against a superseded wording reads as approved.';
  end if;
  if lapsed_now <> 1 then
    raise exception 'VERIFY FAILED: a superseded approval was not counted as lapsed (got %).', lapsed_now;
  end if;

  -- 4. Leave nothing behind.
  delete from bc_editorial.native_review_verdicts
   where editorial_item_id = probe_item
     and batch = probe_batch
     and reviewer = any(probe_reviewers);
  select count(*) into residue
    from bc_editorial.native_review_verdicts where batch = probe_batch;
  if residue <> 0 then
    raise exception 'VERIFY FAILED: % probe rows left behind.', residue;
  end if;

  raise notice
    '0148 verified: conflict policy fails closed, wording changes lapse approval, one row per editorial item (%).',
    item_count;
end $$;

commit;
