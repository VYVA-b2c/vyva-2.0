-- Register the first three website-only memory games with the shared Brain
-- Coach engine. This is intentionally a closed door: activities remain
-- inactive and no content pointers or program slots are created here.
--
-- The website games expose 40/20/20 presentation levels. The shared engine
-- has five validated level bands, so each activity receives five engine
-- levels; the later private content import maps website levels into those
-- bands and is reviewed independently. This migration does not copy the
-- answer-bearing client registry into a public SQL file.

begin;

insert into public.bc_activities
  (key, name, area, category, mechanic,
   needs_screen, supports_screen, voice_capable,
   scoring_type, response_fields, baseline_relevant, is_active)
values
  ('memory_match',    'Memory Match',    'memory', 'memory', 'pair_recall',
   true, true, false, 'server_pair_reveals', '["reveals"]'::jsonb, false, false),
  ('word_recall',     'Word Recall',     'memory', 'memory', 'word_recognition',
   true, true, false, 'server_selected_words', '["selected_words"]'::jsonb, false, false),
  ('sequence_memory', 'Sequence Memory', 'focus',  'focus',  'visual_sequence_recall',
   true, true, false, 'server_ordered_tiles', '["taps"]'::jsonb, false, false)
on conflict (key) do nothing;

insert into public.bc_activity_levels (activity_key, level, params)
select activity_key, level,
       jsonb_build_object(
         'delivery', 'screen',
         'difficulty_source', 'content_level',
         'legacy_level_band', jsonb_build_array(
           (level - 1) * case when activity_key = 'memory_match' then 8 else 4 end + 1,
           level * case when activity_key = 'memory_match' then 8 else 4 end
         )
       )
  from (values ('memory_match'), ('word_recall'), ('sequence_memory')) a(activity_key)
 cross join generate_series(1, 5) levels(level)
on conflict (activity_key, level) do nothing;

do $$
declare diffs text;
begin
  with expected(key, name, area, category, mechanic, needs_screen,
                supports_screen, voice_capable, scoring_type,
                response_fields, baseline_relevant, is_active) as (
    values
      ('memory_match',    'Memory Match',    'memory', 'memory', 'pair_recall',
       true, true, false, 'server_pair_reveals', '["reveals"]'::jsonb, false, false),
      ('word_recall',     'Word Recall',     'memory', 'memory', 'word_recognition',
       true, true, false, 'server_selected_words', '["selected_words"]'::jsonb, false, false),
      ('sequence_memory', 'Sequence Memory', 'focus',  'focus',  'visual_sequence_recall',
       true, true, false, 'server_ordered_tiles', '["taps"]'::jsonb, false, false)
  )
  select string_agg(e.key || '.' || field, ', ' order by e.key, field)
    into diffs
    from expected e
    join public.bc_activities a on a.key = e.key
   cross join lateral (values
     ('name', a.name is distinct from e.name),
     ('area', a.area is distinct from e.area),
     ('category', a.category is distinct from e.category),
     ('mechanic', a.mechanic is distinct from e.mechanic),
     ('needs_screen', a.needs_screen is distinct from e.needs_screen),
     ('supports_screen', a.supports_screen is distinct from e.supports_screen),
     ('voice_capable', a.voice_capable is distinct from e.voice_capable),
     ('scoring_type', a.scoring_type is distinct from e.scoring_type),
     ('response_fields', a.response_fields is distinct from e.response_fields),
     ('baseline_relevant', a.baseline_relevant is distinct from e.baseline_relevant),
     ('is_active', a.is_active is distinct from e.is_active)
   ) mismatch(field, differs)
   where mismatch.differs;

  if diffs is not null then
    raise exception '0151: pre-existing activity definitions conflict: %', diffs;
  end if;

  if (select count(*) from public.bc_activities
       where key in ('memory_match','word_recall','sequence_memory')) <> 3 then
    raise exception '0151: expected all three memory activities to be registered';
  end if;

  with expected as (
    select activity_key, level,
           jsonb_build_object(
             'delivery', 'screen',
             'difficulty_source', 'content_level',
             'legacy_level_band', jsonb_build_array(
               (level - 1) * case when activity_key = 'memory_match' then 8 else 4 end + 1,
               level * case when activity_key = 'memory_match' then 8 else 4 end
             )
           ) params
      from (values ('memory_match'), ('word_recall'), ('sequence_memory')) a(activity_key)
     cross join generate_series(1, 5) levels(level)
  )
  select string_agg(e.activity_key || ' level ' || e.level, ', ' order by e.activity_key, e.level)
    into diffs
    from expected e
    left join public.bc_activity_levels l
      on l.activity_key = e.activity_key and l.level = e.level
   where l.activity_key is null or l.params is distinct from e.params;

  if diffs is not null then
    raise exception '0151: missing or conflicting level definitions: %', diffs;
  end if;

  if exists (
    select 1 from public.bc_content_items
     where activity_key in ('memory_match','word_recall','sequence_memory')
  ) then
    raise exception '0151: content already exists; review it separately before continuing';
  end if;
end $$;

commit;
