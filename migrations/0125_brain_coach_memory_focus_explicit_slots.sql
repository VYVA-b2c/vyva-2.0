-- Phase 2c: make the first runnable program deterministic while retaining
-- the slot-based program contract. Never edit the already-applied 0124 seed.
update public.bc_programs
set
  slots = '[{"kind":"activity","activityKey":"face_name_match"},{"kind":"activity","activityKey":"number_trails"}]'::jsonb,
  sessions_week = 4,
  session_target = 32,
  minutes = 7,
  signature_activity_key = 'face_name_match',
  needs_screen = true,
  is_active = true
where key = 'memory_and_focus';
