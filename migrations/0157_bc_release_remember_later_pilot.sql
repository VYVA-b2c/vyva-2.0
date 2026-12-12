-- Review all 400 language-neutral Remember Later rounds, retain every
-- historically served item, release four items per level, preserve existing
-- area assignments, and hand the explicit pilot to the synthetic member.

begin;

select pg_advisory_xact_lock(hashtext('bc-release-remember-later-pilot-v1'));

create temporary table bc_rl_existing_enrollments (id uuid primary key) on commit drop;
create temporary table bc_rl_reviewed (id uuid primary key, level integer not null, payload_hash text not null) on commit drop;
create temporary table bc_rl_release (id uuid primary key) on commit drop;

insert into bc_rl_existing_enrollments(id)
select mp.id
from public.bc_member_programs mp
join public.bc_programs p on p.key=mp.program_key
where mp.state='active' and p.is_active and p.key='memory_and_focus';

do $$
declare
  pilot_profile_id text;
  profile_count integer;
begin
  if (select count(*) from public.bc_content_items where activity_key='remember_later')<>400
     or (select count(*) from public.bc_content_items where activity_key='remember_later' and is_active)<>400
     or (select count(distinct md5(payload::text)) from public.bc_content_items where activity_key='remember_later')<>400
     or (select count(*) from public.bc_content_items where activity_key='remember_later' and language is not null)<>0
     or (select count(*) from public.bc_content_items where activity_key='remember_later'
         and content_version='import-2026-11-29' and reviewed_by='import-1b')<>400 then
    raise exception '0157: expected the untouched 400-row active, distinct, language-neutral Remember Later bank';
  end if;
  if (select count(*) from public.remember_later_rounds)<>400
     or (select count(*) from public.remember_later_rounds where is_active)<>400 then
    raise exception '0157: expected 400 active source rounds';
  end if;
  if (select count(*) from public.bc_activities
      where key='remember_later' and name='Remember later' and area='memory' and category='memory'
        and mechanic='prospective_memory' and scoring_type='normalized_operational'
        and is_active and area_slot_eligible and needs_screen and supports_screen and not voice_capable)<>1 then
    raise exception '0157: Remember Later is not the expected active Touch-only Memory activity';
  end if;
  if (select count(*) from public.bc_activity_levels where activity_key='remember_later')<>5
     or exists (
       select 1 from public.bc_activity_levels
       where activity_key='remember_later' and (level,params) not in (
         (1,'{"round_type":"event_based","filler_item_count":{"max":24,"min":18},"round_duration_seconds":35,"filler_item_interval_ms":1900}'::jsonb),
         (2,'{"round_type":"time_based","filler_item_count":{"max":35,"min":28},"round_duration_seconds":50,"filler_item_interval_ms":1700}'::jsonb),
         (3,'{"round_type":"dual","filler_item_count":{"max":55,"min":40},"round_duration_seconds":75,"filler_item_interval_ms":1750}'::jsonb),
         (4,'{"round_type":"dual","filler_item_count":{"max":66,"min":56},"round_duration_seconds":118,"filler_item_interval_ms":1525}'::jsonb),
         (5,'{"round_type":"dual","filler_item_count":{"max":78,"min":67},"round_duration_seconds":102,"filler_item_interval_ms":1255}'::jsonb)
       )
     ) then
    raise exception '0157: measured Remember Later level contract changed';
  end if;
  if (select count(*) from public.bc_session_steps where activity_key='remember_later')<>4
     or (select count(distinct content_item_id) from public.bc_session_steps where activity_key='remember_later')<>4 then
    raise exception '0157: expected exactly four distinct historically served Remember Later items';
  end if;
  if (select count(*) from bc_rl_existing_enrollments)<>2 then
    raise exception '0157: expected exactly two existing active Memory-area assignments';
  end if;
  if exists (
    select 1 from public.bc_member_programs mp join bc_rl_existing_enrollments e on e.id=mp.id
    join public.profiles p on p.id=mp.profile_id
    where lower(coalesce(p.language,'')) not in ('en','en-gb','english')
  ) then
    raise exception '0157: an existing Remember Later assignment is not English-language';
  end if;
  if exists (
    select 1 from public.bc_sessions s join bc_rl_existing_enrollments e on e.id=s.member_program_id
    where s.completed_at is null and not s.abandoned
  ) then
    raise exception '0157: an existing Remember Later assignment has an open session';
  end if;
  if exists (select 1 from public.bc_programs where key='touch_remember_later_pilot_v1') then
    raise exception '0157: Touch Remember Later pilot already exists';
  end if;

  select min(id),count(*) into pilot_profile_id,profile_count
  from public.profiles where md5(id)='eee6b6e0031b687131f83fff325f0a4a';
  if profile_count<>1 then
    raise exception '0157: expected exactly one approved synthetic profile; found %',profile_count;
  end if;
  if (select count(*) from public.bc_member_programs
      where profile_id=pilot_profile_id and program_key='touch_faces_pilot_v1' and state='active')<>1 then
    raise exception '0157: expected one active Touch Faces pilot enrollment to hand off';
  end if;
  if exists (
    select 1 from public.bc_sessions s join public.bc_member_programs mp on mp.id=s.member_program_id
    where mp.profile_id=pilot_profile_id and mp.program_key='touch_faces_pilot_v1'
      and s.completed_at is null and not s.abandoned
  ) then
    raise exception '0157: Touch Faces pilot has an open session and cannot be handed off';
  end if;
end $$;

insert into bc_rl_reviewed(id,level,payload_hash)
select c.id,c.level,md5(c.payload::text)
from public.bc_content_items c
join public.remember_later_rounds r on r.id=c.id
join public.bc_activity_levels l on l.activity_key=c.activity_key and l.level=c.level
where c.activity_key='remember_later'
  and jsonb_typeof(c.payload)='object'
  and c.payload=jsonb_build_object(
    'ongoing_task_rule',r.ongoing_task_rule,
    'filler_stream',r.filler_stream,
    'intentions',r.intentions
  )
  and jsonb_typeof(c.payload->'filler_stream')='array'
  and jsonb_array_length(c.payload->'filler_stream')
      between (l.params->'filler_item_count'->>'min')::integer
          and (l.params->'filler_item_count'->>'max')::integer
  and jsonb_typeof(c.payload->'intentions')='array'
  and jsonb_array_length(c.payload->'intentions') between 1 and 2
  and not exists (
    select 1 from jsonb_array_elements(c.payload->'filler_stream') item
    where jsonb_typeof(item)<>'object'
       or item->>'type' not in ('shape','color','number','icon')
       or not (item ? 'value')
       or jsonb_typeof(item->'matches_rule')<>'boolean'
  )
  and not exists (
    select 1 from jsonb_array_elements(c.payload->'intentions') intention
    where intention->>'type' not in ('event','time')
       or (intention->>'type'='event' and (
         nullif(intention->>'cue_icon','') is null
         or coalesce((intention->>'cue_position_index')::integer,-1)<0
         or coalesce((intention->>'response_window_items')::integer,-1)<0
       ))
       or (intention->>'type'='time' and (
         coalesce((intention->>'target_delay_seconds')::numeric,0)<=0
         or coalesce((intention->>'tolerance_seconds')::numeric,0)<=0
       ))
  );

do $$
begin
  if (select count(*) from bc_rl_reviewed)<>400
     or exists (select 1 from bc_rl_reviewed group by level having count(*) not in (60,80,96,104))
     or exists (select 1 from bc_rl_reviewed group by level,payload_hash having count(*)<>1) then
    raise exception '0157: review did not classify all 400 distinct source-linked rounds';
  end if;
  if (select jsonb_object_agg(level,n) from (select level,count(*) n from bc_rl_reviewed group by level) q)
     <> '{"1":60,"2":60,"3":80,"4":96,"5":104}'::jsonb then
    raise exception '0157: reviewed level distribution changed';
  end if;
  if exists (
    select 1 from public.bc_session_steps st
    where st.activity_key='remember_later'
      and not exists (select 1 from bc_rl_reviewed r where r.id=st.content_item_id)
  ) then
    raise exception '0157: a historically served Remember Later item failed review';
  end if;
end $$;

insert into bc_rl_release(id)
select id from (
  select r.id,r.level,row_number() over (
    partition by r.level
    order by case when exists (
      select 1 from public.bc_session_steps st
      where st.activity_key='remember_later' and st.content_item_id=r.id
    ) then 0 else 1 end,r.payload_hash,r.id
  ) release_rank
  from bc_rl_reviewed r
) ranked where release_rank<=4;

do $$
begin
  if (select count(*) from bc_rl_release)<>20
     or exists (
       select 1 from bc_rl_release x join bc_rl_reviewed r using(id)
       group by r.level having count(*)<>4 or count(distinct r.payload_hash)<>4
     ) then
    raise exception '0157: controlled release is not four distinct rounds per level';
  end if;
  if exists (
    select 1 from public.bc_session_steps st
    where st.activity_key='remember_later'
      and not exists (select 1 from bc_rl_release r where r.id=st.content_item_id)
  ) then
    raise exception '0157: controlled release does not retain every historically served item';
  end if;
end $$;

update public.bc_content_items
set is_active=false,reviewed_at=now(),reviewed_by='ai_assisted_remember_later_review_2026-12-12'
where activity_key='remember_later';

update public.bc_content_items c set is_active=true
from bc_rl_release r where c.id=r.id;

insert into public.bc_programs
  (key,name,slots,sessions_week,session_target,minutes,ramp_weeks,
   signature_activity_key,needs_screen,is_active)
values (
  'touch_remember_later_pilot_v1','Touch Remember Later Pilot v1',
  '[{"kind":"activity","activityKey":"remember_later"}]'::jsonb,
  3,12,5,2,'remember_later',true,true
);

update public.bc_member_programs set state='closed',ended_at=now()
where profile_id=(select id from public.profiles where md5(id)='eee6b6e0031b687131f83fff325f0a4a')
  and program_key='touch_faces_pilot_v1' and state='active';

insert into public.bc_member_programs
  (profile_id,program_key,state,sessions_completed,assigned_by)
select id,'touch_remember_later_pilot_v1','active',0,'system_touch_remember_later_pilot_2026-12-12'
from public.profiles where md5(id)='eee6b6e0031b687131f83fff325f0a4a';

do $$
begin
  if (select count(*) from public.bc_content_items
      where activity_key='remember_later' and reviewed_by='ai_assisted_remember_later_review_2026-12-12')<>400 then
    raise exception '0157: review stamp count is not 400';
  end if;
  if (select count(*) from public.bc_content_items where activity_key='remember_later' and is_active)<>20
     or (select count(distinct md5(payload::text)) from public.bc_content_items
         where activity_key='remember_later' and is_active)<>20
     or exists (
       select 1 from public.bc_content_items where activity_key='remember_later' and is_active
       group by level having count(*)<>4
     ) then
    raise exception '0157: active release is not 20 distinct rounds / four per level';
  end if;
  if exists (
    select 1 from public.bc_session_steps st
    where st.activity_key='remember_later'
      and not exists (select 1 from public.bc_content_items c where c.id=st.content_item_id and c.is_active)
  ) then
    raise exception '0157: a historically served Remember Later item was deactivated';
  end if;
  if (select count(*) from public.bc_programs
      where key='touch_remember_later_pilot_v1' and is_active and needs_screen
        and slots='[{"kind":"activity","activityKey":"remember_later"}]'::jsonb)<>1 then
    raise exception '0157: Touch Remember Later pilot definition mismatch';
  end if;
  if exists (
    select 1 from bc_rl_existing_enrollments e
    left join public.bc_member_programs mp on mp.id=e.id and mp.state='active'
    where mp.id is null
  ) then
    raise exception '0157: an existing Remember Later assignment was changed';
  end if;
  if (select count(*) from public.bc_member_programs
      where program_key='touch_remember_later_pilot_v1' and state='active')<>1
     or (select count(*) from public.bc_member_programs
         where program_key='touch_remember_later_pilot_v1' and state='active'
           and md5(profile_id)='eee6b6e0031b687131f83fff325f0a4a')<>1 then
    raise exception '0157: pilot enrollment is not restricted to the approved synthetic profile';
  end if;
  if (select count(*) from public.bc_member_programs
      where program_key='touch_faces_pilot_v1' and state='closed' and ended_at is not null
        and md5(profile_id)='eee6b6e0031b687131f83fff325f0a4a')<>1 then
    raise exception '0157: Touch Faces pilot handoff was not completed';
  end if;
end $$;

commit;

-- Rollback (manual, Development only): close touch_remember_later_pilot_v1 and
-- its enrollment, reopen the synthetic member's last Touch Faces enrollment,
-- and restore the pre-0157 400-row visibility only after reviewing the two
-- preserved Memory-area assignments.
