-- 0126_activity_delivery_and_voice_levels.sql
--
-- Fixes a live crash on the touch programs, and gives voice sessions the level
-- rows they have never had.
--
-- THE CRASH
--
-- `bc_activities` lists four ACTIVE activities in the memory area. Two are the
-- voice ones, switched on for the voice pilot:
--
--   face_name_match        needs_screen = true    5 level rows
--   remember_later         needs_screen = true    5 level rows
--   immediate_story_recall needs_screen = false   0 level rows
--   reverse_digits         needs_screen = false   0 level rows
--
-- `resolveActivity` admitted an activity when
-- `member.hasScreen || !activity.needsScreen`. For a member WITH a screen the
-- first clause short-circuits true, so every active activity in the area
-- qualified — both voice ones included. `memory_and_focus` and
-- `calm_and_clear` each open on a memory area slot, so roughly half of those
-- slots resolved to a voice activity and then died in `getLevelParams`, which
-- throws rather than defaulting. Ten program/activity routes were failing,
-- across all four active programs.
--
-- WHY TWO COLUMNS AND NOT ONE
--
-- `needs_screen` answers a member-capability question: could this member ever
-- be offered this activity. It cannot also answer the delivery question,
-- because `needs_screen = false` means "does not REQUIRE a screen", not "can
-- be shown on one". `reverse_digits` has no visual implementation at all — it
-- is not in the runner's `WIRED` registry and has no component — so a screen
-- session resolving to it would reach a dead step even once the level rows
-- exist. Adding the rows alone would have traded a loud crash for silent
-- breakage.
--
-- `supports_screen` answers the delivery question. The engine now gates on
-- both, and on the SESSION's mode rather than the member's device:
--
--   capability: a member with no screen is never offered a needs-screen
--               activity, in any mode.
--   delivery:   a screen session serves only what renders on a screen; a
--               voice session serves only what runs without one.
--
-- The member's `has_screen` could not decide delivery: someone holding a phone
-- still has a screen while running a voice session.
--
-- THE LEVEL ROWS
--
-- No voice activity had a `bc_activity_levels` row, so a voice session threw
-- too. Their params are deliberately free of min/max bounds: `satisfiesBounds`
-- only filters on params shaped `{min, max}`, and for these activities
-- difficulty is carried by the content item's own level — a three-digit
-- reverse-digits item IS level 1 — not by a render parameter like
-- `face_count` or `par_time_seconds`. `difficulty_source` records that in the
-- row so an empty-looking params object is not mistaken for an oversight.
--
-- Additive. Changes no content and activates nothing: the seven dormant voice
-- activities stay `is_active = false`.

begin;

alter table public.bc_activities
  add column if not exists supports_screen boolean not null default true;

comment on column public.bc_activities.supports_screen is
  'The activity has a visual implementation and can be PRESENTED on a screen. Distinct from needs_screen, which says it cannot run without one. A voice-only activity is needs_screen = false AND supports_screen = false.';

-- Every activity that does not require a screen is voice-built and has no
-- visual implementation. The default of true keeps the seven screen
-- activities correct without naming them.
update public.bc_activities
set supports_screen = false
where needs_screen = false;

-- Level params for the voice activities, so neither an area slot nor a named
-- slot can throw. No bounds: difficulty lives in the content item's level.
insert into public.bc_activity_levels (activity_key, level, params)
select a.key, lvl,
       jsonb_build_object('difficulty_source', 'content_level', 'delivery', 'voice')
from public.bc_activities a
cross join generate_series(1, 5) as lvl
where a.needs_screen = false
on conflict (activity_key, level) do nothing;

commit;
