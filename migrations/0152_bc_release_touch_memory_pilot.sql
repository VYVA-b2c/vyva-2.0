-- Release a deliberately small Touch-memory pilot without widening any
-- existing area-based programme. The 12 reviewed English level-1 items are
-- the only content activated; the other 5,268 staged rows remain closed.

begin;

select pg_advisory_xact_lock(hashtext('bc-release-touch-memory-pilot-v1'));

alter table public.bc_activities
  add column if not exists area_slot_eligible boolean not null default true;

do $$
declare
  pilot_profile_id text;
  selected_count integer;
  malformed_count integer;
begin
  select count(*) into selected_count
    from public.bc_activities
   where key in ('memory_match','word_recall','sequence_memory')
     and not is_active
     and area_slot_eligible;
  if selected_count <> 3 then
    raise exception '0152: expected three inactive, area-eligible pilot activities; found %', selected_count;
  end if;

  if (select count(*) from public.bc_content_items
       where activity_key in ('memory_match','word_recall','sequence_memory')) <> 5280 then
    raise exception '0152: staged Touch-memory bank is not exactly 5,280 rows';
  end if;

  with expected(activity_key, source_variant_id) as (values
    ('memory_match', 'memory_match-l1-foundation-animals-v1'),
    ('memory_match', 'memory_match-l1-foundation-animals-v2'),
    ('memory_match', 'memory_match-l1-foundation-animals-v3'),
    ('memory_match', 'memory_match-l1-foundation-breakfast-v1'),
    ('word_recall', 'word_recall-l1-v1'),
    ('word_recall', 'word_recall-l1-v3'),
    ('word_recall', 'word_recall-l1-v7'),
    ('word_recall', 'word_recall-l1-v9'),
    ('sequence_memory', 'sequence_memory-l1-v1'),
    ('sequence_memory', 'sequence_memory-l1-v3'),
    ('sequence_memory', 'sequence_memory-l1-v4'),
    ('sequence_memory', 'sequence_memory-l1-v5')
  )
  select count(*) into selected_count
    from expected e
    join public.bc_content_items c
      on c.activity_key=e.activity_key
     and c.payload->>'source_variant_id'=e.source_variant_id
   where c.level=1
     and c.language='en'
     and c.content_version='2026-12-11.website-memory-v1'
     and not c.is_active
     and c.reviewed_at is null
     and c.reviewed_by is null;
  if selected_count <> 12 then
    raise exception '0152: expected exactly 12 untouched reviewed candidates; found %', selected_count;
  end if;

  with selected as (
    select c.*
      from public.bc_content_items c
     where c.level=1 and c.language='en'
       and c.content_version='2026-12-11.website-memory-v1'
       and (c.activity_key,c.payload->>'source_variant_id') in (values
         ('memory_match', 'memory_match-l1-foundation-animals-v1'),
         ('memory_match', 'memory_match-l1-foundation-animals-v2'),
         ('memory_match', 'memory_match-l1-foundation-animals-v3'),
         ('memory_match', 'memory_match-l1-foundation-breakfast-v1'),
         ('word_recall', 'word_recall-l1-v1'),
         ('word_recall', 'word_recall-l1-v3'),
         ('word_recall', 'word_recall-l1-v7'),
         ('word_recall', 'word_recall-l1-v9'),
         ('sequence_memory', 'sequence_memory-l1-v1'),
         ('sequence_memory', 'sequence_memory-l1-v3'),
         ('sequence_memory', 'sequence_memory-l1-v4'),
         ('sequence_memory', 'sequence_memory-l1-v5')
       )
  )
  select count(*) into malformed_count
    from selected c
   where
     case c.activity_key
       when 'memory_match' then
         jsonb_typeof(c.payload->'pair_items') is distinct from 'array'
         or jsonb_array_length(c.payload->'pair_items') < 2
         or exists (
           select 1 from jsonb_array_elements(c.payload->'pair_items') p
            where nullif(p->>'id','') is null
               or nullif(p->>'label','') is null
               or jsonb_typeof(p->'visual') is distinct from 'object'
         )
         or (select count(*) from jsonb_array_elements(c.payload->'pair_items'))
            <> (select count(distinct p->>'id') from jsonb_array_elements(c.payload->'pair_items') p)
       when 'word_recall' then
         jsonb_typeof(c.payload->'words') is distinct from 'array'
         or jsonb_typeof(c.payload->'distractors') is distinct from 'array'
         or jsonb_array_length(c.payload->'words') < 3
         or jsonb_array_length(c.payload->'distractors') < 3
         or exists (
           select 1
             from jsonb_array_elements_text(c.payload->'words') w(value)
             join jsonb_array_elements_text(c.payload->'distractors') d(value) using (value)
         )
       when 'sequence_memory' then
         jsonb_typeof(c.payload->'tiles') is distinct from 'array'
         or jsonb_typeof(c.payload->'sequence') is distinct from 'array'
         or jsonb_array_length(c.payload->'sequence') < 3
         or coalesce((c.payload->>'reverse')::boolean, true)
         or exists (
           select 1 from jsonb_array_elements_text(c.payload->'sequence') s(value)
            where not exists (
              select 1 from jsonb_array_elements(c.payload->'tiles') t
               where t->>'id'=s.value
            )
         )
       else true
     end;
  if malformed_count <> 0 then
    raise exception '0152: % selected pilot items fail the runtime payload contract', malformed_count;
  end if;

  if exists (select 1 from public.bc_programs where key='touch_memory_pilot_v1') then
    raise exception '0152: pilot program already exists';
  end if;

  select min(id), count(*) into pilot_profile_id, selected_count
    from public.profiles
   where md5(id)='eee6b6e0031b687131f83fff325f0a4a';
  if selected_count <> 1 then
    raise exception '0152: expected exactly one approved synthetic profile; found %', selected_count;
  end if;
  if exists (select 1 from public.bc_member_programs where profile_id=pilot_profile_id and state='active') then
    raise exception '0152: approved synthetic profile already has an active program';
  end if;
end $$;

update public.bc_activities
   set is_active=true,
       area_slot_eligible=false
 where key in ('memory_match','word_recall','sequence_memory');

with expected(activity_key, source_variant_id) as (values
  ('memory_match', 'memory_match-l1-foundation-animals-v1'),
  ('memory_match', 'memory_match-l1-foundation-animals-v2'),
  ('memory_match', 'memory_match-l1-foundation-animals-v3'),
  ('memory_match', 'memory_match-l1-foundation-breakfast-v1'),
  ('word_recall', 'word_recall-l1-v1'),
  ('word_recall', 'word_recall-l1-v3'),
  ('word_recall', 'word_recall-l1-v7'),
  ('word_recall', 'word_recall-l1-v9'),
  ('sequence_memory', 'sequence_memory-l1-v1'),
  ('sequence_memory', 'sequence_memory-l1-v3'),
  ('sequence_memory', 'sequence_memory-l1-v4'),
  ('sequence_memory', 'sequence_memory-l1-v5')
)
update public.bc_content_items c
   set is_active=true,
       reviewed_at=now(),
       reviewed_by='ai_assisted_owner_approved_2026-12-11'
  from expected e
 where c.activity_key=e.activity_key
   and c.payload->>'source_variant_id'=e.source_variant_id
   and c.level=1
   and c.language='en'
   and c.content_version='2026-12-11.website-memory-v1';

insert into public.bc_programs
  (key,name,slots,sessions_week,session_target,minutes,ramp_weeks,
   signature_activity_key,needs_screen,is_active)
values (
  'touch_memory_pilot_v1',
  'Touch Memory Pilot v1',
  '[{"kind":"activity","activityKey":"memory_match"},{"kind":"activity","activityKey":"word_recall"},{"kind":"activity","activityKey":"sequence_memory"}]'::jsonb,
  3,12,6,2,'memory_match',true,true
);

insert into public.bc_member_programs
  (profile_id,program_key,state,sessions_completed,assigned_by)
select id,'touch_memory_pilot_v1','active',0,'system_touch_memory_pilot_2026-12-11'
  from public.profiles
 where md5(id)='eee6b6e0031b687131f83fff325f0a4a';

do $$
begin
  if (select count(*) from public.bc_content_items
       where activity_key in ('memory_match','word_recall','sequence_memory')
         and is_active and reviewed_at is not null
         and reviewed_by='ai_assisted_owner_approved_2026-12-11') <> 12 then
    raise exception '0152: release did not activate exactly 12 reviewed pilot items';
  end if;
  if (select count(*) from public.bc_content_items
       where activity_key in ('memory_match','word_recall','sequence_memory')
         and not is_active and reviewed_at is null and reviewed_by is null) <> 5268 then
    raise exception '0152: the unreleased bank is not exactly 5,268 closed, unreviewed rows';
  end if;
  if (select count(*) from public.bc_activities
       where key in ('memory_match','word_recall','sequence_memory')
         and is_active and not area_slot_eligible) <> 3 then
    raise exception '0152: activities are not active and explicit-slot-only';
  end if;
  if (select count(*) from public.bc_programs
       where key='touch_memory_pilot_v1' and is_active and needs_screen
         and slots='[{"kind":"activity","activityKey":"memory_match"},{"kind":"activity","activityKey":"word_recall"},{"kind":"activity","activityKey":"sequence_memory"}]'::jsonb) <> 1 then
    raise exception '0152: pilot program definition mismatch';
  end if;
  if exists (
    select 1 from public.bc_programs p
    cross join lateral jsonb_array_elements(p.slots) slot
    where p.is_active and p.key <> 'touch_memory_pilot_v1'
      and slot->>'activityKey' in ('memory_match','word_recall','sequence_memory')
  ) then
    raise exception '0152: another active program explicitly references a pilot activity';
  end if;
  if (select count(*) from public.bc_member_programs mp
      where mp.program_key='touch_memory_pilot_v1' and mp.state='active'
        and md5(mp.profile_id)='eee6b6e0031b687131f83fff325f0a4a') <> 1 then
    raise exception '0152: pilot enrollment is not restricted to the approved synthetic profile';
  end if;
  if (select count(*) from public.bc_member_programs
       where program_key='touch_memory_pilot_v1' and state='active') <> 1 then
    raise exception '0152: pilot has an unexpected active enrollment';
  end if;
end $$;

commit;

-- Rollback (manual, Development only): close the pilot enrollment; deactivate
-- touch_memory_pilot_v1; deactivate the 12 stamped rows; deactivate the three
-- activities. Keep area_slot_eligible=false so a later activation cannot leak
-- into area programmes before a reviewed widening decision.
