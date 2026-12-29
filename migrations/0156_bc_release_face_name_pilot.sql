-- Reconcile Faces & Names to 200 valid canonical English exercises, retain
-- every historically served item, close 1,000 localized/duplicate/out-of-
-- bound copies, and release four items per level to the approved synthetic
-- member. Existing assignments are preserved and receive only reviewed rows.

begin;

select pg_advisory_xact_lock(hashtext('bc-release-face-name-pilot-v1'));

create temporary table bc_face_canonical (
  id uuid primary key,
  level integer not null,
  payload_hash text not null
) on commit drop;
create temporary table bc_face_closed (id uuid primary key) on commit drop;
create temporary table bc_face_release (id uuid primary key) on commit drop;
create temporary table bc_face_existing_enrollments (id uuid primary key) on commit drop;

insert into bc_face_existing_enrollments(id)
select mp.id
from public.bc_member_programs mp
join public.bc_programs p on p.key=mp.program_key
where mp.state='active' and p.is_active and p.slots::text like '%face_name_match%';

do $$
declare
  pilot_profile_id text;
  profile_count integer;
begin
  if (select count(*) from public.bc_content_items where activity_key='face_name_match')<>1200
     or (select count(*) from public.bc_content_items where activity_key='face_name_match' and is_active)<>1200
     or (select count(distinct md5(payload::text)) from public.bc_content_items where activity_key='face_name_match')<>600 then
    raise exception '0156: expected the untouched 1,200-row / 600-distinct active Faces & Names bank';
  end if;
  if (select count(*) from public.bc_content_items
      where activity_key='face_name_match' and language='en' and content_version='import-2026-11-29')<>400 then
    raise exception '0156: expected 400 English import rows';
  end if;
  if (select count(*) from public.bc_activities
      where key='face_name_match' and is_active and area='memory' and category='memory'
        and area_slot_eligible and needs_screen and supports_screen and not voice_capable)<>1 then
    raise exception '0156: Faces & Names is not the expected Touch-only Memory activity';
  end if;
  if (select count(*) from public.bc_session_steps where activity_key='face_name_match')<>4
     or (select count(distinct content_item_id) from public.bc_session_steps
         where activity_key='face_name_match')<>4 then
    raise exception '0156: expected exactly four distinct historically served Faces & Names items';
  end if;
  if (select count(*) from bc_face_existing_enrollments)<>3 then
    raise exception '0156: expected exactly three existing active assignments that can serve Faces & Names';
  end if;
  if exists (
    select 1 from public.bc_member_programs mp
    join bc_face_existing_enrollments e on e.id=mp.id
    join public.profiles p on p.id=mp.profile_id
    where lower(coalesce(p.language,'')) not in ('en','en-gb','english')
  ) then
    raise exception '0156: an existing Faces & Names assignment is not English-language';
  end if;
  if (select count(*) from public.bc_sessions s
      join bc_face_existing_enrollments e on e.id=s.member_program_id
      where s.completed_at is null and not s.abandoned)<>1 then
    raise exception '0156: expected exactly one open existing Faces & Names assignment session';
  end if;
  if exists (select 1 from public.bc_programs where key='touch_faces_pilot_v1') then
    raise exception '0156: Touch Faces pilot already exists';
  end if;

  select min(id),count(*) into pilot_profile_id,profile_count
  from public.profiles where md5(id)='eee6b6e0031b687131f83fff325f0a4a';
  if profile_count<>1 then
    raise exception '0156: expected exactly one approved synthetic profile; found %',profile_count;
  end if;
  if (select count(*) from public.bc_member_programs
      where profile_id=pilot_profile_id and program_key='touch_thinking_pilot_v1' and state='active')<>1 then
    raise exception '0156: expected one active Touch Thinking pilot enrollment to hand off';
  end if;
  if exists (
    select 1 from public.bc_sessions s join public.bc_member_programs mp on mp.id=s.member_program_id
    where mp.profile_id=pilot_profile_id and mp.program_key='touch_thinking_pilot_v1'
      and s.completed_at is null and not s.abandoned
  ) then
    raise exception '0156: Touch Thinking pilot has an open session and cannot be handed off';
  end if;
end $$;

insert into bc_face_canonical(id,level,payload_hash)
select id,level,payload_hash
from (
  select c.id,c.level,md5(c.payload::text) payload_hash,
         row_number() over (
           partition by c.level,md5(c.payload::text)
           order by case when exists (
             select 1 from public.bc_session_steps st
             where st.activity_key='face_name_match' and st.content_item_id=c.id
           ) then 0 else 1 end,c.id
         ) canonical_rank
  from public.bc_content_items c
  join public.bc_activity_levels l on l.activity_key=c.activity_key and l.level=c.level
  where c.activity_key='face_name_match' and c.language='en'
    and c.content_version='import-2026-11-29'
    and jsonb_typeof(c.payload->'persona_ids')='array'
    and jsonb_array_length(c.payload->'persona_ids')
        between (l.params->'face_count'->>'min')::integer
            and (l.params->'face_count'->>'max')::integer
) ranked
where canonical_rank=1;

insert into bc_face_closed(id)
select c.id from public.bc_content_items c
where c.activity_key='face_name_match'
  and not exists (select 1 from bc_face_canonical k where k.id=c.id);

do $$
begin
  if (select count(*) from bc_face_canonical)<>200
     or exists (select 1 from bc_face_canonical group by level having count(*)<>40)
     or exists (select 1 from bc_face_canonical group by level,payload_hash having count(*)<>1) then
    raise exception '0156: canonical Faces & Names bank is not exactly 40 valid exercises at each of five levels';
  end if;
  if (select count(*) from bc_face_closed)<>1000 then
    raise exception '0156: expected exactly 1,000 localized, duplicate, or out-of-bound rows to close';
  end if;
  if exists (
    select 1 from public.bc_session_steps st
    where st.activity_key='face_name_match'
      and not exists (select 1 from bc_face_canonical k where k.id=st.content_item_id)
  ) then
    raise exception '0156: a historically served Faces & Names item was not retained as canonical';
  end if;
  if exists (
    select 1 from bc_face_canonical k
    join public.bc_content_items c on c.id=k.id
    join public.bc_activity_levels l on l.activity_key=c.activity_key and l.level=c.level
    where jsonb_typeof(c.payload->'persona_ids') is distinct from 'array'
       or jsonb_array_length(c.payload->'persona_ids')
          not between (l.params->'face_count'->>'min')::integer
              and (l.params->'face_count'->>'max')::integer
       or jsonb_typeof(l.params->'recall_modes') is distinct from 'array'
       or jsonb_array_length(l.params->'recall_modes')<1
       or coalesce((l.params->>'study_seconds')::integer,0) not between 20 and 60
       or exists (
         select 1 from jsonb_array_elements_text(l.params->'recall_modes') mode
         where mode not in ('name_to_face','face_to_name')
       )
  ) then
    raise exception '0156: canonical payload or measured level contract is invalid';
  end if;
  if exists (
    select 1 from bc_face_canonical k
    join public.bc_content_items c on c.id=k.id
    where jsonb_array_length(c.payload->'persona_ids')<>(
      select count(distinct persona_id)
      from jsonb_array_elements_text(c.payload->'persona_ids') persona_id
    )
  ) then
    raise exception '0156: a canonical exercise repeats a persona';
  end if;
  if exists (
    select 1 from bc_face_canonical k
    join public.bc_content_items c on c.id=k.id
    cross join lateral jsonb_array_elements_text(c.payload->'persona_ids') persona_id
    left join public.bc_content_assets a
      on a.id::text=persona_id and a.activity_key='face_name_match'
      and a.kind='persona' and a.is_active
    where a.id is null
       or nullif(trim(a.labels->>'name_en'),'') is null
       or jsonb_typeof(a.attributes->'avatar_config') is distinct from 'object'
  ) then
    raise exception '0156: a canonical exercise references a missing, unnamed, or unrenderable persona';
  end if;
  if exists (
    select c.id
    from bc_face_canonical k
    join public.bc_content_items c on c.id=k.id
    cross join lateral jsonb_array_elements_text(c.payload->'persona_ids') persona_id
    join public.bc_content_assets a on a.id::text=persona_id
    group by c.id,c.payload
    having count(distinct lower(trim(a.labels->>'name_en')))
           <>jsonb_array_length(c.payload->'persona_ids')
  ) then
    raise exception '0156: a canonical exercise contains ambiguous English names';
  end if;
end $$;

insert into bc_face_release(id)
select id from (
  select k.id,k.level,
         row_number() over (
           partition by k.level
           order by case when exists (
             select 1 from public.bc_session_steps st
             where st.activity_key='face_name_match' and st.content_item_id=k.id
           ) then 0 else 1 end,k.payload_hash,k.id
         ) release_rank
  from bc_face_canonical k
) ranked where release_rank<=4;

do $$
begin
  if (select count(*) from bc_face_release)<>20
     or exists (
       select 1 from bc_face_release r join bc_face_canonical k using(id)
       group by k.level having count(*)<>4 or count(distinct k.payload_hash)<>4
     ) then
    raise exception '0156: controlled release is not four distinct exercises per level';
  end if;
  if exists (
    select 1 from public.bc_session_steps st
    where st.activity_key='face_name_match'
      and not exists (select 1 from bc_face_release r where r.id=st.content_item_id)
  ) then
    raise exception '0156: controlled release does not retain every historically served item';
  end if;
end $$;

update public.bc_content_items set is_active=false where activity_key='face_name_match';

update public.bc_content_items c
set reviewed_at=now(),reviewed_by='ai_assisted_face_name_review_2026-12-12'
from bc_face_canonical k where c.id=k.id;

update public.bc_content_items c
set reviewed_at=now(),reviewed_by='ai_reviewed_face_name_noncanonical_closed_2026-12-12'
from bc_face_closed d where c.id=d.id;

update public.bc_content_items c set is_active=true
from bc_face_release r where c.id=r.id;

insert into public.bc_programs
  (key,name,slots,sessions_week,session_target,minutes,ramp_weeks,
   signature_activity_key,needs_screen,is_active)
values (
  'touch_faces_pilot_v1','Touch Faces & Names Pilot v1',
  '[{"kind":"activity","activityKey":"face_name_match"}]'::jsonb,
  3,12,5,2,'face_name_match',true,true
);

update public.bc_member_programs set state='closed',ended_at=now()
where profile_id=(select id from public.profiles where md5(id)='eee6b6e0031b687131f83fff325f0a4a')
  and program_key='touch_thinking_pilot_v1' and state='active';

insert into public.bc_member_programs
  (profile_id,program_key,state,sessions_completed,assigned_by)
select id,'touch_faces_pilot_v1','active',0,'system_touch_faces_pilot_2026-12-12'
from public.profiles where md5(id)='eee6b6e0031b687131f83fff325f0a4a';

do $$
begin
  if (select count(*) from public.bc_content_items
      where activity_key='face_name_match' and reviewed_by='ai_assisted_face_name_review_2026-12-12')<>200 then
    raise exception '0156: canonical review stamp count is not 200';
  end if;
  if (select count(*) from public.bc_content_items
      where activity_key='face_name_match'
        and reviewed_by='ai_reviewed_face_name_noncanonical_closed_2026-12-12'
        and not is_active)<>1000 then
    raise exception '0156: noncanonical closed stamp count is not 1,000';
  end if;
  if (select count(*) from public.bc_content_items where activity_key='face_name_match' and is_active)<>20
     or (select count(distinct md5(payload::text)) from public.bc_content_items
         where activity_key='face_name_match' and is_active)<>20
     or exists (
       select 1 from public.bc_content_items where activity_key='face_name_match' and is_active
       group by level having count(*)<>4
     ) then
    raise exception '0156: active release is not 20 distinct exercises / four per level';
  end if;
  if exists (select 1 from public.bc_content_items
             where activity_key='face_name_match' and is_active and language is distinct from 'en') then
    raise exception '0156: active Faces & Names release is not English-only';
  end if;
  if exists (
    select 1 from public.bc_session_steps st
    where st.activity_key='face_name_match'
      and not exists (
        select 1 from public.bc_content_items c where c.id=st.content_item_id and c.is_active
      )
  ) then
    raise exception '0156: a historically served Faces & Names item was deactivated';
  end if;
  if (select count(*) from public.bc_programs
      where key='touch_faces_pilot_v1' and is_active and needs_screen
        and slots='[{"kind":"activity","activityKey":"face_name_match"}]'::jsonb)<>1 then
    raise exception '0156: Touch Faces pilot definition mismatch';
  end if;
  if exists (
    select 1 from bc_face_existing_enrollments e
    left join public.bc_member_programs mp on mp.id=e.id and mp.state='active'
    where mp.id is null
  ) then
    raise exception '0156: an existing Faces & Names assignment was changed';
  end if;
  if (select count(*) from public.bc_member_programs
      where program_key='touch_faces_pilot_v1' and state='active')<>1
     or (select count(*) from public.bc_member_programs
         where program_key='touch_faces_pilot_v1' and state='active'
           and md5(profile_id)='eee6b6e0031b687131f83fff325f0a4a')<>1 then
    raise exception '0156: pilot enrollment is not restricted to the approved synthetic profile';
  end if;
  if (select count(*) from public.bc_member_programs
      where program_key='touch_thinking_pilot_v1' and state='closed' and ended_at is not null
        and md5(profile_id)='eee6b6e0031b687131f83fff325f0a4a')<>1 then
    raise exception '0156: Touch Thinking pilot handoff was not completed';
  end if;
end $$;

commit;

-- Rollback (manual, Development only): close touch_faces_pilot_v1 and its
-- enrollment, reopen the synthetic member's last Touch Thinking enrollment,
-- and restore the pre-0156 Faces & Names visibility only after reviewing the
-- two existing member assignments and the still-open historical session.
