-- 0133 — register `instruction_follow` and `odd_one_out`, INACTIVE.
--
-- These two are the gap between 18 catalogued activities and 16 registered.
-- Each has editorial content that passes every scorer gate — 12 and 15
-- en-GB items in `2026-12-04.6-uk-editorial`, levels 1 to 5, `accepted_phrase`
-- v2 at `max_points = 1` — and neither has a `bc_activities` row, so neither
-- is reachable by any path. They are not missing content; they are content
-- with no door.
--
-- This migration builds the door and leaves it shut.
--
-- WHAT THIS DOES NOT DO
--
-- It does not release them. `is_active = false`, so `slotFiller` (which reads
-- only active activities) will never serve them, and
-- `active_activity_no_content` cannot fire for them either.
--
-- It also does not make the 27 items reachable, and that is worth stating
-- plainly because it is the obvious thing to assume. Those items live only in
-- `bc_editorial`; there are **no pointer rows** for them in
-- `public.bc_content_items` — verified 8 Dec 2026, zero rows for either key.
-- Serving them needs a separate promotion step that mints pointer rows, which
-- is a content decision and deliberately not bundled here.
--
-- `is_active` DEFAULTS TO TRUE ON THIS TABLE
--
-- So it is set explicitly below. Omitting it would register and release in one
-- step, which is exactly what this change is scoped to avoid.
--
-- `scoring_type` MATCHES THE EDITORIAL SCORER, ON PURPOSE
--
-- Both editorial sets are `accepted_phrase`, so both rows declare
-- `accepted_phrase`. This is not a cosmetic choice: `bc_content_drift` reports
-- `scorer_contract_mismatch` where an activity's declaration disagrees with
-- the scorer its content actually uses, and three activities already sit in
-- that finding (`word_order`, `target_count`, `opposites`). Copying the
-- neighbouring `opposites` row — which declares `accepted_answers` while its
-- content uses `accepted_phrase` — would have minted a fourth stale
-- declaration on day one. The column is metadata, not a selector (the runtime
-- contract is the editorial `scorer_key`/`scorer_version`, enforced by
-- `server/lib/brainCoach/voiceScorerContract.test.ts`), but a report is only
-- worth having if new rows do not start out wrong.
--
-- AREA VERSUS CATEGORY
--
-- `area` is load-bearing: `slotFiller` picks activities by it and level
-- ladders key off it. `category` is the member-facing grouping and routes
-- nothing. Per the final mapping of 7 Dec 2026:
--
--   instruction_follow -> area `focus`,    category `focus`    ("Focus")
--   odd_one_out        -> area `thinking`, category `logic`    ("Thinking")
--
-- `needs_screen = false`, `supports_screen = false`, `voice_capable = true`
-- follow every other voice-only activity in this table.
--
-- Idempotent via `on conflict (key) do nothing`, so it cannot overwrite a row
-- someone later activates or re-categorises.
--
-- THAT NO-OVERWRITE BEHAVIOUR LEAVES A GAP, CLOSED BY 0134
--
-- If a row for either key already exists, the insert is skipped and the
-- verification below — row count, inactive, scorer agreement — would pass over
-- a definition this migration did not write. A pre-existing inactive row with
-- the wrong `area` (which `slotFiller` routes on), `mechanic`, screen flags,
-- `voice_capable`, `response_fields` or `baseline_relevant` would be accepted
-- silently. Raised in review on #1367.
--
-- `0134_bc_assert_registered_voice_activity_definitions.sql` compares both
-- stored rows field by field against the complete expected definition, using
-- `is distinct from` so a stored NULL cannot fail open, and raises naming the
-- offending field. The no-overwrite behaviour here is unchanged: 0134 asserts,
-- it does not reconcile.
--
-- ROLLBACK — only safe while they are still unreleased and unreferenced:
--
--   delete from public.bc_activities
--    where key in ('instruction_follow','odd_one_out')
--      and is_active = false
--      and not exists (select 1 from public.bc_content_items c
--                      where c.activity_key = bc_activities.key)
--      and not exists (select 1 from public.bc_session_steps s
--                      where s.activity_key = bc_activities.key);
--
-- The two `not exists` clauses are the point: once content is promoted against
-- these keys or a session has run one, deleting the activity row would orphan
-- those rows, so the rollback declines rather than cascading.

insert into public.bc_activities
  (key, name, area, category, mechanic,
   needs_screen, supports_screen, voice_capable,
   scoring_type, response_fields, baseline_relevant, is_active)
values
  ('instruction_follow', 'Instruction Following', 'focus',    'focus', 'voice_instruction_follow',
   false, false, true, 'accepted_phrase', '[]'::jsonb, false, false),
  ('odd_one_out',        'Odd One Out',           'thinking', 'logic', 'voice_odd_one_out',
   false, false, true, 'accepted_phrase', '[]'::jsonb, false, false)
on conflict (key) do nothing;

do $$
declare registered int; active int; mismatched int;
begin
  select count(*) into registered from public.bc_activities
   where key in ('instruction_follow','odd_one_out');
  select count(*) into active from public.bc_activities
   where key in ('instruction_follow','odd_one_out') and is_active;

  -- The declaration must agree with the editorial scorer, or this migration
  -- has added to the very finding the drift report exists to shrink.
  select count(*) into mismatched
    from public.bc_activities a
    join bc_editorial.voice_practice_items v on v.activity_key = a.key
   where a.key in ('instruction_follow','odd_one_out')
     and v.scorer_key <> a.scoring_type;

  if registered <> 2 then
    raise exception '0133: expected 2 registered activities, found %.', registered;
  end if;
  if active <> 0 then
    raise exception '0133: % of the new activities are active. They must be registered unreleased.', active;
  end if;
  if mismatched <> 0 then
    raise exception '0133: % editorial rows disagree with the declared scoring_type.', mismatched;
  end if;

  raise notice '0133: registered 2 activities, both inactive, scoring_type matching their editorial scorer. No content promoted.';
end $$;
