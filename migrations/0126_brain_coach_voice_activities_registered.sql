-- Register the agreed voice activities so sessions, steps and details can reference them.
-- is_active = false: the slot filler (which only reads active activities) never serves them;
-- this migration makes them measurable, it does not launch them. Additive, idempotent.
insert into public.bc_activities (key, name, area, mechanic, needs_screen, voice_capable, scoring_type, response_fields, baseline_relevant, is_active) values
  ('word_order',      'Word Position',             'memory',   'voice_word_position',  false, true, 'ordered_tokens',       '[]'::jsonb, false, false),
  ('target_count',    'Target Counting',           'focus',    'voice_target_count',   false, true, 'count_match',          '[]'::jsonb, false, false),
  ('spoken_riddles',  'Spoken Riddles',            'thinking', 'voice_riddle',         false, true, 'accepted_answers',     '[]'::jsonb, false, false),
  ('number_sequence', 'Number Sequences',          'thinking', 'voice_number_sequence',false, true, 'numeric_match',        '[]'::jsonb, false, false),
  ('remaining_items', 'Remaining-Item Arithmetic', 'thinking', 'voice_remaining_items',false, true, 'numeric_match',        '[]'::jsonb, false, false),
  ('opposites',       'Opposites',                 'thinking', 'voice_opposites',      false, true, 'accepted_answers',     '[]'::jsonb, false, false),
  ('curious_minds',   'Curious Minds',             'words',    'voice_curious_minds',  false, true, 'engagement_metadata',  '[]'::jsonb, false, false)
on conflict (key) do nothing;
