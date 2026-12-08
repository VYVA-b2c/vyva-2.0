-- 0132 — retire the 162 superseded Brain Coach content pointers.
--
-- WHAT THIS DOES
--
-- Sets `is_active = false` on 162 rows of `public.bc_content_items` whose
-- editorial row has lost its level AND whose content still exists on a
-- levelled editorial row that is reachable through a different, active
-- pointer. Each retired row therefore has a live replacement serving the same
-- content; nothing becomes unservable.
--
-- It does NOT touch the 208 pointers whose content has no levelled copy
-- anywhere. Retiring those would remove content that exists nowhere else, and
-- that is a content decision rather than a cleanup. The predicate below
-- requires a replacement to exist, so those 208 cannot be caught by it even
-- by accident.
--
-- Nothing is promoted, registered, activated or deleted. No editorial row and
-- no session history is modified. Programs, slots and enrolments are
-- untouched. The four-item controlled voice pilot is excluded explicitly.
--
-- Evidence: docs/audits/bc-retire-superseded-pointers-2026-12-08.md, with the
-- full old -> replacement mapping in the .csv beside it.
--
-- WHY `is_active = false` AND NOT A DELETE OR A STATUS COLUMN
--
-- `bc_content_items` has no `retired_at`, `status` or `rejected` column —
-- `is_active` is the only mechanism the table offers, and it is what both
-- readers already filter on (`ACTIVE_VOICE_QUESTION_SQL` and
-- `listContentItems`). It is also inherently reversible, which is what makes
-- the rollback below exact rather than reconstructive. A delete would destroy
-- the pointer's provenance and is not needed to stop it being served.
--
-- WHY THE PAYLOAD IS STAMPED
--
-- Each retired row gets `payload.retired_by` and `payload.retired_at`. Two
-- reasons: the rollback can then restore *exactly* this batch rather than
-- guessing which inactive rows it owns, and re-running becomes a no-op rather
-- than a second pass over different rows. The stamp cannot reach a member —
-- these rows are inactive, so neither reader selects them.
--
-- `reviewed_by` is deliberately NOT used for this. It records review state and
-- carries Karim's own approval on 1,164 rows; overloading it with retirement
-- provenance would corrupt the one column that says who approved what.
--
-- IDEMPOTENT, WITH A PRECONDITION THAT FAILS CLOSED
--
-- The block refuses to write unless exactly 162 rows qualify. If the data has
-- moved since the audit, it raises and changes nothing rather than retiring
-- whatever it happens to find. If the migration has already run (162 stamped,
-- 0 qualifying) it reports and returns. Any other combination is an error.
--
-- ROLLBACK — restores exactly the affected rows, nothing else:
--
--   update public.bc_content_items
--      set is_active = true,
--          payload = payload - 'retired_by' - 'retired_at'
--    where payload->>'retired_by' = '0132_bc_retire_superseded_pointers';
--
--   -- then confirm: expect 162 restored, and the drift report back at
--   -- superseded_with_replacement = 162, alignment_gap = 370.
--   select finding, rows from public.bc_content_drift_summary order by finding;
--
-- Rolling back also requires reverting `bc-content-drift-baseline.json` to its
-- previous values, or `npm run check:bc-drift` will report 162 + 162 as new
-- drift against the lowered baseline — which is the ratchet working correctly.

do $$
declare
  qualifying int;
  stamped    int;
  retired    int;
begin
  -- Rows that qualify, by every condition in the audit.
  select count(*) into qualifying
  from public.bc_content_items c
  join public.bc_activities a on a.key = c.activity_key
  join bc_editorial.voice_practice_items v on v.id::text = c.payload->>'editorial_item_id'
  where c.is_active
    and c.payload ? 'editorial_item_id'
    and not (c.payload ? 'retired_by')
    -- the editorial row is no longer current
    and v.engine_level is null
    -- the same content exists on a levelled editorial row
    and exists (select 1 from bc_editorial.voice_practice_items s
                where s.content_hash = v.content_hash and s.engine_level is not null)
    -- and that replacement is actually reachable: active pointer, and it
    -- satisfies the voice reader's own join (engine_level = level), with a
    -- matching scorer contract
    and exists (
      select 1
      from bc_editorial.voice_practice_items r
      join public.bc_content_items rc on rc.payload->>'editorial_item_id' = r.id::text
      where r.content_hash = v.content_hash
        and r.engine_level is not null
        and rc.is_active
        and rc.id <> c.id
        and r.engine_level = rc.level
        and r.scorer_key = v.scorer_key
        and r.scorer_version is not distinct from v.scorer_version
    )
    -- pointer language agrees with the editorial locale
    and c.language = split_part(v.locale, '-', 1)
    -- not part of the controlled voice pilot
    and coalesce(c.reviewed_by, '') <> 'controlled-voice-pilot-2026-12-05'
    -- never served to anyone
    and not exists (select 1 from public.bc_session_steps st where st.content_item_id = c.id)
    -- not planned in any session's content list
    and not exists (
      select 1 from public.bc_sessions ss,
             jsonb_array_elements(coalesce(ss.metadata->'voice_content_ids', '[]'::jsonb)) e
      where (e.value #>> '{}') = c.id::text
    )
    -- not pinned by a program slot
    and not exists (
      select 1 from public.bc_programs p,
             jsonb_array_elements(p.slots) s,
             jsonb_array_elements(coalesce(s->'contentItemIds', '[]'::jsonb)) e
      where (e.value #>> '{}') = c.id::text
    );

  select count(*) into stamped
  from public.bc_content_items
  where payload->>'retired_by' = '0132_bc_retire_superseded_pointers';

  if stamped = 162 and qualifying = 0 then
    raise notice '0132: already applied — 162 pointers retired, 0 qualifying. No change.';
    return;
  end if;

  if stamped <> 0 then
    raise exception '0132 precondition failed: % rows already stamped by this migration and % still qualify. Expected 0/162 or 162/0. Refusing to write.', stamped, qualifying;
  end if;

  if qualifying <> 162 then
    raise exception '0132 precondition failed: expected exactly 162 qualifying pointers, found %. The data has moved since the audit of 8 Dec 2026 — re-run the audit before retiring anything.', qualifying;
  end if;

  -- The same predicate again, as the UPDATE's own WHERE clause, so the write
  -- cannot reach a row the count did not authorise even if the data changes
  -- between the two statements.
  with target as (
    select c.id
    from public.bc_content_items c
    join public.bc_activities a on a.key = c.activity_key
    join bc_editorial.voice_practice_items v on v.id::text = c.payload->>'editorial_item_id'
    where c.is_active
      and c.payload ? 'editorial_item_id'
      and not (c.payload ? 'retired_by')
      and v.engine_level is null
      and exists (select 1 from bc_editorial.voice_practice_items s
                  where s.content_hash = v.content_hash and s.engine_level is not null)
      and exists (
        select 1
        from bc_editorial.voice_practice_items r
        join public.bc_content_items rc on rc.payload->>'editorial_item_id' = r.id::text
        where r.content_hash = v.content_hash
          and r.engine_level is not null
          and rc.is_active
          and rc.id <> c.id
          and r.engine_level = rc.level
          and r.scorer_key = v.scorer_key
          and r.scorer_version is not distinct from v.scorer_version
      )
      and c.language = split_part(v.locale, '-', 1)
      and coalesce(c.reviewed_by, '') <> 'controlled-voice-pilot-2026-12-05'
      and not exists (select 1 from public.bc_session_steps st where st.content_item_id = c.id)
      and not exists (
        select 1 from public.bc_sessions ss,
               jsonb_array_elements(coalesce(ss.metadata->'voice_content_ids', '[]'::jsonb)) e
        where (e.value #>> '{}') = c.id::text
      )
      and not exists (
        select 1 from public.bc_programs p,
               jsonb_array_elements(p.slots) s,
               jsonb_array_elements(coalesce(s->'contentItemIds', '[]'::jsonb)) e
        where (e.value #>> '{}') = c.id::text
      )
  )
  update public.bc_content_items c
     set is_active = false,
         payload = c.payload
                   || jsonb_build_object(
                        'retired_by', '0132_bc_retire_superseded_pointers',
                        'retired_at', to_char(now() at time zone 'utc', 'YYYY-MM-DD"T"HH24:MI:SS"Z"')
                      )
    from target t
   where c.id = t.id;

  get diagnostics retired = row_count;

  if retired <> 162 then
    raise exception '0132 wrote % rows, expected 162. Rolled back.', retired;
  end if;

  raise notice '0132: retired % superseded pointers. Replacements remain servable.', retired;
end $$;
