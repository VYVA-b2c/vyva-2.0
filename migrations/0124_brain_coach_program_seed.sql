-- Phase 2a: seed only currently runnable Brain Coach programs.
-- Idempotent; no legacy tables or member records are touched.
insert into public.bc_programs
  (key, name, slots, sessions_week, session_target, minutes, signature_activity_key, needs_screen, is_active)
values
  (
    'memory_and_focus',
    'Memory and Focus',
    '[{"kind":"area","area":"memory"},{"kind":"area","area":"focus"},{"kind":"activity","activityKey":"face_name_match"}]'::jsonb,
    4, 32, 7, 'face_name_match', true, true
  ),
  (
    'calm_and_clear',
    'Calm and Clear',
    '[{"kind":"activity","activityKey":"breath_garden"},{"kind":"activity","activityKey":"listen_closely"},{"kind":"area","area":"memory","maxLevel":3}]'::jsonb,
    3, 24, 5, 'breath_garden', true, true
  )
on conflict (key) do update set
  name = excluded.name,
  slots = excluded.slots,
  sessions_week = excluded.sessions_week,
  session_target = excluded.session_target,
  minutes = excluded.minutes,
  signature_activity_key = excluded.signature_activity_key,
  needs_screen = excluded.needs_screen,
  is_active = true;
