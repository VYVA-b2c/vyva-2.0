-- Member/family-facing category per engine activity (Memory, Focus, Logic, Growth). Additive.
alter table public.bc_activities add column if not exists category text
  check (category in ('memory','focus','logic','growth'));
update public.bc_activities set category = v.c from (values
  ('reverse_digits','memory'),('immediate_story_recall','memory'),('word_order','memory'),
  ('face_name_match','memory'),('remember_later','memory'),
  ('target_count','focus'),('listen_closely','focus'),('number_trails','focus'),('dual_task_walk','focus'),
  ('spoken_riddles','logic'),('number_sequence','logic'),('remaining_items','logic'),('opposites','logic'),('category_sort','logic'),
  ('curious_minds','growth'),('breath_garden','growth')
) as v(k,c) where bc_activities.key = v.k;
