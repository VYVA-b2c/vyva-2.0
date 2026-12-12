-- Narrow the legacy Touch-focus bank to a controlled, English-capable release.
-- Four deterministic reviewed items per activity and level stay open (60 in
-- total); all 2,740 surplus and non-English rows close. Existing English
-- progression remains available at levels 1-5, and the new pilot enrollment
-- is restricted to the approved synthetic member.

begin;

select pg_advisory_xact_lock(hashtext('bc-release-touch-focus-pilot-v1'));

create temporary table bc_touch_focus_selected (id uuid primary key) on commit drop;

do $$
declare
  total_count integer;
  active_count integer;
  malformed_count integer;
  pilot_profile_id text;
  profile_count integer;
begin
  select count(*),count(*) filter (where is_active)
    into total_count,active_count
    from public.bc_content_items
   where activity_key in ('number_trails','dual_task_walk','listen_closely');
  if total_count <> 2800 or active_count <> 2800 then
    raise exception '0153: expected the untouched 2,800-row active Focus bank; found % total / % active', total_count,active_count;
  end if;

  if (select count(*) from public.bc_activities
       where key in ('number_trails','dual_task_walk','listen_closely')
         and is_active and area_slot_eligible and supports_screen and needs_screen) <> 3 then
    raise exception '0153: Focus activities are not the expected active screen/area set';
  end if;

  if exists (
    select 1
      from public.bc_sessions s
      join public.bc_session_steps st on st.session_id=s.id
     where s.completed_at is null and not s.abandoned
       and not st.completed
       and st.activity_key in ('number_trails','dual_task_walk','listen_closely')
  ) then
    raise exception '0153: an unfinished Focus step would be altered by the release';
  end if;

  if exists (
    select 1
      from public.bc_member_programs mp
      join public.bc_programs p on p.key=mp.program_key and p.is_active
      join public.profiles pr on pr.id=mp.profile_id
     where mp.state='active'
       and exists (
         select 1 from jsonb_array_elements(p.slots) slot
          where slot->>'activityKey' in ('number_trails','dual_task_walk','listen_closely')
             or slot->>'area'='focus'
       )
       and lower(coalesce(pr.language_preference,pr.language,'')) not in ('en','en-gb','english')
  ) then
    raise exception '0153: an active non-English enrollment depends on the Focus bank';
  end if;

  if exists (select 1 from public.bc_programs where key='touch_focus_pilot_v1') then
    raise exception '0153: pilot program already exists';
  end if;

  select min(id),count(*) into pilot_profile_id,profile_count
    from public.profiles where md5(id)='eee6b6e0031b687131f83fff325f0a4a';
  if profile_count <> 1 then
    raise exception '0153: expected exactly one approved synthetic profile; found %',profile_count;
  end if;
  if (select count(*) from public.bc_member_programs
       where profile_id=pilot_profile_id and program_key='touch_memory_pilot_v1'
         and state='active') <> 1 then
    raise exception '0153: expected one active Touch Memory pilot enrollment to hand off';
  end if;
  if exists (
    select 1
      from public.bc_sessions s
      join public.bc_member_programs mp on mp.id=s.member_program_id
     where mp.profile_id=pilot_profile_id
       and mp.program_key='touch_memory_pilot_v1'
       and s.completed_at is null and not s.abandoned
  ) then
    raise exception '0153: Touch Memory pilot has an open session and cannot be handed off';
  end if;
end $$;

insert into bc_touch_focus_selected(id)
select id
from (
  select c.id,
         row_number() over (
           partition by c.activity_key,c.level
           order by md5(c.payload::text),c.id
         ) as release_rank
    from public.bc_content_items c
   where c.content_version='import-2026-11-29'
     and c.reviewed_at is not null
     and c.reviewed_by='import-1b'
     and (
       (c.activity_key in ('number_trails','dual_task_walk') and c.language='en')
       or (c.activity_key='listen_closely' and c.language is null)
     )
) ranked
where release_rank <= 4;

do $$
declare
  malformed_count integer;
begin
  if (select count(*) from bc_touch_focus_selected) <> 60 then
    raise exception '0153: controlled selection is not exactly 60 rows';
  end if;
  if exists (
    select 1
      from public.bc_content_items c
      join bc_touch_focus_selected s using(id)
     group by c.activity_key,c.level
    having count(*) <> 4
  ) then
    raise exception '0153: controlled selection is not four rows per activity and level';
  end if;

  select count(*) into malformed_count
    from public.bc_content_items c
    join bc_touch_focus_selected s using(id)
    join public.bc_activity_levels l on l.activity_key=c.activity_key and l.level=c.level
   where case c.activity_key
     when 'number_trails' then
       jsonb_typeof(c.payload->'nodes') is distinct from 'array'
       or jsonb_array_length(c.payload->'nodes')
          not between (l.params->'node_count'->>'min')::integer and (l.params->'node_count'->>'max')::integer
       or exists (
         select 1 from jsonb_array_elements(c.payload->'nodes') n
          where jsonb_typeof(n) is distinct from 'object'
             or jsonb_typeof(n->'x') is distinct from 'number'
             or jsonb_typeof(n->'y') is distinct from 'number'
             or (n->>'x')::numeric not between 0 and 1
             or (n->>'y')::numeric not between 0 and 1
             or nullif(n->>'label','') is null
       )
       or (select count(*) from jsonb_array_elements(c.payload->'nodes'))
          <> (select count(distinct n->>'label') from jsonb_array_elements(c.payload->'nodes') n)
     when 'dual_task_walk' then
       jsonb_typeof(c.payload->'expected_answers') is distinct from 'array'
       or jsonb_typeof(c.payload->'symbol_stream') is distinct from 'array'
       or jsonb_typeof(c.payload->'match_indices') is distinct from 'array'
       or jsonb_array_length(c.payload->'symbol_stream')
          not between (l.params->'symbol_count'->>'min')::integer and (l.params->'symbol_count'->>'max')::integer
       or jsonb_array_length(c.payload->'expected_answers') < 1
       or jsonb_array_length(c.payload->'match_indices') < 1
       or exists (
         select 1
           from jsonb_array_elements(c.payload->'expected_answers') with ordinality a(value,ordinality)
          where jsonb_typeof(a.value) is distinct from 'number'
             or (a.value #>> '{}')::integer <> (c.payload->>'start_number')::integer - 7*a.ordinality
       )
       or exists (
         select 1 from jsonb_array_elements_text(c.payload->'match_indices') m(value)
          where m.value::integer <= 0
             or m.value::integer >= jsonb_array_length(c.payload->'symbol_stream')
             or c.payload->'symbol_stream'->>(m.value::integer)
                is distinct from c.payload->'symbol_stream'->>(m.value::integer-1)
       )
     when 'listen_closely' then
       c.payload->>'mode' not in ('count_compare','find_it','oddball')
       or jsonb_typeof(c.payload->'target_event_times') is distinct from 'array'
       or jsonb_array_length(c.payload->'target_event_times') < 1
       or nullif(c.payload->>'target_sound_character','') is null
       or (l.params->>'response_window_ms')::integer <= 0
       or exists (
         select 1 from jsonb_array_elements_text(c.payload->'target_event_times') t(value)
          where t.value::integer <= 0
             or t.value::integer > (l.params->'duration_seconds'->>'max')::integer*1000
       )
       or (c.payload->>'mode'='count_compare' and (
         jsonb_typeof(c.payload->'second_target_event_times') is distinct from 'array'
         or jsonb_array_length(c.payload->'second_target_event_times') < 1
         or nullif(c.payload->>'second_target_sound_character','') is null
         or exists (
           select 1 from jsonb_array_elements_text(c.payload->'second_target_event_times') t(value)
            where t.value::integer <= 0
               or t.value::integer > (l.params->'duration_seconds'->>'max')::integer*1000
         )
       ))
     else true
   end;
  if malformed_count <> 0 then
    raise exception '0153: % selected Focus items fail the runtime payload contract',malformed_count;
  end if;
end $$;

update public.bc_content_items c
   set is_active=exists (select 1 from bc_touch_focus_selected s where s.id=c.id)
 where c.activity_key in ('number_trails','dual_task_walk','listen_closely');

update public.bc_content_items c
   set reviewed_at=now(),
       reviewed_by='ai_assisted_controlled_release_2026-12-12'
  from bc_touch_focus_selected s
 where c.id=s.id;

insert into public.bc_programs
  (key,name,slots,sessions_week,session_target,minutes,ramp_weeks,
   signature_activity_key,needs_screen,is_active)
values (
  'touch_focus_pilot_v1',
  'Touch Focus Pilot v1',
  '[{"kind":"activity","activityKey":"number_trails"},{"kind":"activity","activityKey":"dual_task_walk"},{"kind":"activity","activityKey":"listen_closely"}]'::jsonb,
  3,12,7,2,'number_trails',true,true
);

update public.bc_member_programs
   set state='closed',ended_at=now()
 where profile_id=(select id from public.profiles
                    where md5(id)='eee6b6e0031b687131f83fff325f0a4a')
   and program_key='touch_memory_pilot_v1'
   and state='active';

insert into public.bc_member_programs
  (profile_id,program_key,state,sessions_completed,assigned_by)
select id,'touch_focus_pilot_v1','active',0,'system_touch_focus_pilot_2026-12-12'
  from public.profiles
 where md5(id)='eee6b6e0031b687131f83fff325f0a4a';

do $$
begin
  if (select count(*) from public.bc_content_items
       where activity_key in ('number_trails','dual_task_walk','listen_closely')
         and is_active and reviewed_by='ai_assisted_controlled_release_2026-12-12') <> 60 then
    raise exception '0153: release did not leave exactly 60 controlled rows active';
  end if;
  if (select count(*) from public.bc_content_items
       where activity_key in ('number_trails','dual_task_walk','listen_closely')
         and not is_active) <> 2740 then
    raise exception '0153: unreleased Focus bank is not exactly 2,740 closed rows';
  end if;
  if (select count(*) from public.bc_activities
       where key in ('number_trails','dual_task_walk','listen_closely')
         and is_active and area_slot_eligible and supports_screen) <> 3 then
    raise exception '0153: existing area-program compatibility was not preserved';
  end if;
  if (select count(*) from public.bc_programs
       where key='touch_focus_pilot_v1' and is_active and needs_screen
         and slots='[{"kind":"activity","activityKey":"number_trails"},{"kind":"activity","activityKey":"dual_task_walk"},{"kind":"activity","activityKey":"listen_closely"}]'::jsonb) <> 1 then
    raise exception '0153: pilot program definition mismatch';
  end if;
  if (select count(*) from public.bc_member_programs
       where program_key='touch_focus_pilot_v1' and state='active'
         and md5(profile_id)='eee6b6e0031b687131f83fff325f0a4a') <> 1
     or (select count(*) from public.bc_member_programs
          where program_key='touch_focus_pilot_v1' and state='active') <> 1 then
    raise exception '0153: pilot enrollment is not restricted to the approved synthetic profile';
  end if;
  if (select count(*) from public.bc_member_programs
       where program_key='touch_memory_pilot_v1' and state='closed'
         and ended_at is not null
         and md5(profile_id)='eee6b6e0031b687131f83fff325f0a4a') <> 1 then
    raise exception '0153: Touch Memory pilot handoff was not completed';
  end if;
end $$;

commit;

-- Rollback (manual, Development only): close the touch_focus_pilot_v1
-- enrollment and program; reopen the approved synthetic member's most recent
-- touch_memory_pilot_v1 enrollment; reactivate the 2,800 import-2026-11-29
-- rows only if the previous broad legacy release is intentionally restored.
