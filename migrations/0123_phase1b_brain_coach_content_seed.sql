-- Phase 1b: seed runnable Brain Coach activities, level parameters, and reviewed content.
-- Additive only. Legacy content tables remain unchanged as the source of truth until phase 1c.
-- Level timing/secondary values are calculated with mode() over each primary-parameter bucket.

do $$
begin
  if (select count(*) from public.face_name_personas) <> 60
     or (select count(*) from public.category_sort_cards) <> 72
     or (select count(*) from public.face_name_sets) <> 1200
     or (select count(*) from public.category_sort_sequences) <> 1200
     or (select count(*) from public.dual_task_sequences) <> 1200
     or (select count(*) from public.number_trails_configs) <> 1200
     or (select count(*) from public.listen_closely_soundscapes) <> 400
     or (select count(*) from public.remember_later_rounds) <> 400 then
    raise exception 'Phase 1b source row counts do not match the reviewed Development inventory';
  end if;
end
$$;

insert into public.bc_activities
  (key, name, area, mechanic, needs_screen, voice_capable, scoring_type, response_fields)
values
  ('face_name_match', 'Faces and names', 'memory', 'face_name_association', true, false, 'normalized_operational',
   '["n2f_attempts","n2f_correct","n2f_accuracy_pct","f2n_attempts","f2n_correct","f2n_accuracy_pct","overall_accuracy_pct","score","completed","abandoned","duration_seconds"]'::jsonb),
  ('remember_later', 'Remember later', 'memory', 'prospective_memory', true, false, 'normalized_operational',
   '["ongoing_correct","ongoing_total","ongoing_false_alarms","ongoing_accuracy_pct","intention_results","pm_hits","pm_total","pm_false_alarms","pm_accuracy_pct","avg_timing_error_seconds","score","completed","abandoned","duration_seconds"]'::jsonb),
  ('number_trails', 'Number trails', 'focus', 'visual_trail', true, false, 'normalized_operational',
   '["nodes_correct","nodes_total","errors","completion_time_ms","accuracy_pct","speed_pct","completed","abandoned","score"]'::jsonb),
  ('dual_task_walk', 'Dual task', 'focus', 'serial_subtraction_symbol_detection', true, false, 'normalized_operational',
   '["serial7s_attempts","serial7s_correct","serial7s_accuracy_pct","tap_hits","tap_misses","tap_false_positives","tap_accuracy_pct","completed","abandoned","duration_seconds","dual_task_score"]'::jsonb),
  ('listen_closely', 'Listen closely', 'focus', 'auditory_target_detection', true, false, 'normalized_operational',
   '["target_total","hits","misses","false_positives","avg_reaction_time_ms","accuracy_pct","user_comparison_choice","comparison_correct","score","completed","abandoned","duration_seconds"]'::jsonb),
  ('category_sort', 'Category sort', 'thinking', 'rule_switching', true, false, 'normalized_operational',
   '["cards_sorted","cards_correct","perseverative_errors","rule_switches_total","rule_switches_handled","accuracy_pct","flexibility_pct","avg_response_ms","score","completed","abandoned","duration_seconds"]'::jsonb),
  ('breath_garden', 'Breath garden', 'calm', 'paced_breathing', true, false, 'engagement_metadata',
   '["breath_taps","session_duration_seconds","breath_cycle_count","avg_breath_cycle_seconds","breath_consistency_index","final_pace_breaths_per_min","garden_theme","bloom_level_reached","target_duration_seconds","guided_cycle_count","guided_pattern_id","completion_reason","completed","abandoned"]'::jsonb)
on conflict (key) do update set
  name = excluded.name,
  area = excluded.area,
  mechanic = excluded.mechanic,
  needs_screen = excluded.needs_screen,
  voice_capable = excluded.voice_capable,
  scoring_type = excluded.scoring_type,
  response_fields = excluded.response_fields;

insert into public.bc_activity_levels (activity_key, level, params)
select
  'face_name_match',
  b.level,
  jsonb_build_object(
    'face_count', jsonb_build_object('min', b.face_count, 'max', b.face_count),
    'study_seconds', (select mode() within group (order by s.study_seconds) from public.face_name_sets s where s.face_count = b.face_count),
    'recall_modes', (select mode() within group (order by s.recall_modes) from public.face_name_sets s where s.face_count = b.face_count)
  )
from (values (1,4),(2,5),(3,6),(4,7),(5,8)) as b(level, face_count)
on conflict (activity_key, level) do update set params = excluded.params;

insert into public.bc_activity_levels (activity_key, level, params)
select
  'category_sort',
  b.level,
  jsonb_build_object('card_count', jsonb_build_object('min', b.min_count, 'max', b.max_count))
from (values (1,12,14),(2,16,18),(3,20,22),(4,24,26),(5,28,30)) as b(level, min_count, max_count)
on conflict (activity_key, level) do update set params = excluded.params;

insert into public.bc_activity_levels (activity_key, level, params)
select
  'dual_task_walk',
  b.level,
  jsonb_build_object(
    'symbol_count', jsonb_build_object('min', b.min_count, 'max', b.max_count),
    'round_duration_ms', (
      select mode() within group (order by s.round_duration_ms)
      from public.dual_task_sequences s
      where s.symbol_count between b.min_count and b.max_count
    )
  )
from (values (1,10,12),(2,14,16),(3,18,20),(4,22,25),(5,28,30)) as b(level, min_count, max_count)
on conflict (activity_key, level) do update set params = excluded.params;

insert into public.bc_activity_levels (activity_key, level, params)
select
  'number_trails',
  b.level,
  jsonb_build_object(
    'node_count', jsonb_build_object('min', b.min_count, 'max', b.max_count),
    'par_time_seconds', (
      select mode() within group (order by s.par_time_seconds)
      from public.number_trails_configs s
      where s.node_count between b.min_count and b.max_count
    ),
    'trail_type', (
      select mode() within group (order by s.trail_type)
      from public.number_trails_configs s
      where s.node_count between b.min_count and b.max_count
    )
  )
from (values (1,5,8),(2,10,12),(3,14,15),(4,18,18),(5,25,25)) as b(level, min_count, max_count)
on conflict (activity_key, level) do update set params = excluded.params;

insert into public.bc_activity_levels (activity_key, level, params)
select
  'listen_closely',
  b.level,
  jsonb_build_object(
    'duration_seconds', jsonb_build_object('min', b.min_seconds, 'max', b.max_seconds),
    'response_window_ms', (
      select mode() within group (order by s.response_window_ms)
      from public.listen_closely_soundscapes s
      where s.duration_seconds between b.min_seconds and b.max_seconds
    )
  )
from (values (1,18,18),(2,24,24),(3,30,30),(4,34,36),(5,38,38)) as b(level, min_seconds, max_seconds)
on conflict (activity_key, level) do update set params = excluded.params;

insert into public.bc_activity_levels (activity_key, level, params)
select
  'remember_later',
  b.level,
  jsonb_build_object(
    'filler_item_count', jsonb_build_object('min', b.min_count, 'max', b.max_count),
    'round_duration_seconds', (
      select mode() within group (order by s.round_duration_seconds)
      from public.remember_later_rounds s
      where s.filler_item_count between b.min_count and b.max_count
    ),
    'filler_item_interval_ms', (
      select mode() within group (order by s.filler_item_interval_ms)
      from public.remember_later_rounds s
      where s.filler_item_count between b.min_count and b.max_count
    ),
    'round_type', (
      select mode() within group (order by s.round_type)
      from public.remember_later_rounds s
      where s.filler_item_count between b.min_count and b.max_count
    )
  )
from (values (1,18,24),(2,28,35),(3,40,55),(4,56,66),(5,67,78)) as b(level, min_count, max_count)
on conflict (activity_key, level) do update set params = excluded.params;

insert into public.bc_activity_levels (activity_key, level, params)
values ('breath_garden', 1, '{}'::jsonb)
on conflict (activity_key, level) do update set params = excluded.params;

insert into public.bc_content_assets
  (id, activity_key, kind, attributes, labels, is_active, content_version)
select
  p.id,
  'face_name_match',
  'persona',
  jsonb_build_object(
    'avatar_config', p.avatar_config,
    'age_group', p.age_group,
    'gender_presenta', p.gender_presenta
  ),
  jsonb_build_object(
    'name_es', p.name_es,
    'name_de', p.name_de,
    'name_en', p.name_en
  ),
  p.is_active,
  'import-2026-11-29'
from public.face_name_personas p
on conflict (id) do update set
  activity_key = excluded.activity_key,
  kind = excluded.kind,
  attributes = excluded.attributes,
  labels = excluded.labels,
  is_active = excluded.is_active,
  content_version = excluded.content_version;

insert into public.bc_content_assets
  (id, activity_key, kind, attributes, labels, is_active, content_version)
select
  c.id,
  'category_sort',
  'card',
  jsonb_build_object(
    'color', c.color,
    'shape', c.shape,
    'size', c.size,
    'semantic_class', c.semantic_class,
    'semantic_group', c.semantic_group,
    'icon', c.icon
  ),
  jsonb_build_object(
    'label_es', c.label_es,
    'label_de', c.label_de,
    'label_en', c.label_en
  ),
  c.is_active,
  'import-2026-11-29'
from public.category_sort_cards c
on conflict (id) do update set
  activity_key = excluded.activity_key,
  kind = excluded.kind,
  attributes = excluded.attributes,
  labels = excluded.labels,
  is_active = excluded.is_active,
  content_version = excluded.content_version;

insert into public.bc_content_items
  (id, activity_key, level, language, payload, is_active, content_version, reviewed_at, reviewed_by)
select
  s.id,
  'face_name_match',
  case s.face_count when 4 then 1 when 5 then 2 when 6 then 3 when 7 then 4 when 8 then 5 end,
  s.language,
  jsonb_build_object('persona_ids', s.persona_ids),
  true,
  'import-2026-11-29',
  transaction_timestamp(),
  'import-1b'
from public.face_name_sets s
on conflict (id) do update set
  activity_key = excluded.activity_key,
  level = excluded.level,
  language = excluded.language,
  payload = excluded.payload,
  is_active = true,
  content_version = excluded.content_version,
  reviewed_at = excluded.reviewed_at,
  reviewed_by = excluded.reviewed_by;

insert into public.bc_content_items
  (id, activity_key, level, language, payload, is_active, content_version, reviewed_at, reviewed_by)
select
  s.id,
  'category_sort',
  case
    when s.card_count between 12 and 14 then 1
    when s.card_count between 16 and 18 then 2
    when s.card_count between 20 and 22 then 3
    when s.card_count between 24 and 26 then 4
    when s.card_count between 28 and 30 then 5
  end,
  s.language,
  jsonb_build_object('card_ids', s.card_ids, 'rules', s.rules),
  true,
  'import-2026-11-29',
  transaction_timestamp(),
  'import-1b'
from public.category_sort_sequences s
on conflict (id) do update set
  activity_key = excluded.activity_key,
  level = excluded.level,
  language = excluded.language,
  payload = excluded.payload,
  is_active = true,
  content_version = excluded.content_version,
  reviewed_at = excluded.reviewed_at,
  reviewed_by = excluded.reviewed_by;

insert into public.bc_content_items
  (id, activity_key, level, language, payload, is_active, content_version, reviewed_at, reviewed_by)
select
  s.id,
  'dual_task_walk',
  case
    when s.symbol_count between 10 and 12 then 1
    when s.symbol_count between 14 and 16 then 2
    when s.symbol_count between 18 and 20 then 3
    when s.symbol_count between 22 and 25 then 4
    when s.symbol_count between 28 and 30 then 5
  end,
  s.language,
  jsonb_build_object(
    'start_number', s.start_number,
    'symbol_stream', s.symbol_stream,
    'expected_answers', s.expected_answers,
    'match_indices', s.match_indices
  ),
  true,
  'import-2026-11-29',
  transaction_timestamp(),
  'import-1b'
from public.dual_task_sequences s
on conflict (id) do update set
  activity_key = excluded.activity_key,
  level = excluded.level,
  language = excluded.language,
  payload = excluded.payload,
  is_active = true,
  content_version = excluded.content_version,
  reviewed_at = excluded.reviewed_at,
  reviewed_by = excluded.reviewed_by;

insert into public.bc_content_items
  (id, activity_key, level, language, payload, is_active, content_version, reviewed_at, reviewed_by)
select
  s.id,
  'number_trails',
  case
    when s.node_count between 5 and 8 then 1
    when s.node_count between 10 and 12 then 2
    when s.node_count between 14 and 15 then 3
    when s.node_count = 18 then 4
    when s.node_count = 25 then 5
  end,
  s.language,
  jsonb_build_object('nodes', s.nodes),
  true,
  'import-2026-11-29',
  transaction_timestamp(),
  'import-1b'
from public.number_trails_configs s
on conflict (id) do update set
  activity_key = excluded.activity_key,
  level = excluded.level,
  language = excluded.language,
  payload = excluded.payload,
  is_active = true,
  content_version = excluded.content_version,
  reviewed_at = excluded.reviewed_at,
  reviewed_by = excluded.reviewed_by;

insert into public.bc_content_items
  (id, activity_key, level, language, payload, is_active, content_version, reviewed_at, reviewed_by)
select
  s.id,
  'listen_closely',
  case
    when s.duration_seconds = 18 then 1
    when s.duration_seconds = 24 then 2
    when s.duration_seconds = 30 then 3
    when s.duration_seconds between 34 and 36 then 4
    when s.duration_seconds = 38 then 5
  end,
  null,
  jsonb_build_object(
    'mode', s.mode,
    'ambient_layer', s.ambient_layer,
    'target_sound_character', s.target_sound_character,
    'target_event_times', s.target_event_times,
    'distractor_events', s.distractor_events,
    'second_target_sound_character', s.second_target_sound_character,
    'second_target_event_times', s.second_target_event_times
  ),
  true,
  'import-2026-11-29',
  transaction_timestamp(),
  'import-1b'
from public.listen_closely_soundscapes s
on conflict (id) do update set
  activity_key = excluded.activity_key,
  level = excluded.level,
  language = excluded.language,
  payload = excluded.payload,
  is_active = true,
  content_version = excluded.content_version,
  reviewed_at = excluded.reviewed_at,
  reviewed_by = excluded.reviewed_by;

insert into public.bc_content_items
  (id, activity_key, level, language, payload, is_active, content_version, reviewed_at, reviewed_by)
select
  s.id,
  'remember_later',
  case
    when s.filler_item_count between 18 and 24 then 1
    when s.filler_item_count between 28 and 35 then 2
    when s.filler_item_count between 40 and 55 then 3
    when s.filler_item_count between 56 and 66 then 4
    when s.filler_item_count between 67 and 78 then 5
  end,
  null,
  jsonb_build_object(
    'ongoing_task_rule', s.ongoing_task_rule,
    'filler_stream', s.filler_stream,
    'intentions', s.intentions
  ),
  true,
  'import-2026-11-29',
  transaction_timestamp(),
  'import-1b'
from public.remember_later_rounds s
on conflict (id) do update set
  activity_key = excluded.activity_key,
  level = excluded.level,
  language = excluded.language,
  payload = excluded.payload,
  is_active = true,
  content_version = excluded.content_version,
  reviewed_at = excluded.reviewed_at,
  reviewed_by = excluded.reviewed_by;
