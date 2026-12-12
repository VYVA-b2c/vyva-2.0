-- Reconcile Category Sort to 200 canonical English exercises, close 1,000
-- duplicate/localised copies, and release four distinct items per level to a
-- one-activity screen pilot restricted to the approved synthetic member.

begin;

select pg_advisory_xact_lock(hashtext('bc-release-category-sort-pilot-v1'));

create temporary table bc_category_sort_canonical (
  id uuid primary key,
  level integer not null,
  payload_hash text not null
) on commit drop;
create temporary table bc_category_sort_duplicates (id uuid primary key) on commit drop;
create temporary table bc_category_sort_release (id uuid primary key) on commit drop;

do $$
declare
  pilot_profile_id text;
  profile_count integer;
begin
  if (select count(*) from public.bc_content_items where activity_key='category_sort')<>1200
     or (select count(*) from public.bc_content_items where activity_key='category_sort' and is_active)<>1200
     or (select count(distinct md5(payload::text)) from public.bc_content_items where activity_key='category_sort')<>200 then
    raise exception '0155: expected the untouched 1,200-row / 200-distinct active Category Sort bank';
  end if;
  if (select count(*) from public.bc_content_items
       where activity_key='category_sort' and language='en' and content_version='import-2026-11-29')<>400 then
    raise exception '0155: expected 400 English import rows';
  end if;
  if (select count(*) from public.bc_activities
       where key='category_sort' and is_active and area='thinking' and category='logic'
         and area_slot_eligible and needs_screen and supports_screen and not voice_capable)<>1 then
    raise exception '0155: Category Sort activity definition is not the expected Touch-only Thinking activity';
  end if;
  if exists (select 1 from public.bc_session_steps where activity_key='category_sort') then
    raise exception '0155: Category Sort already has session history and cannot be reconciled as an untouched bank';
  end if;
  if exists (
    select 1 from public.bc_member_programs mp join public.bc_programs p on p.key=mp.program_key
    where mp.state='active' and p.is_active and exists (
      select 1 from jsonb_array_elements(p.slots) slot
      where slot->>'area'='thinking' or slot->>'activityKey'='category_sort'
    )
  ) then
    raise exception '0155: an active Thinking enrollment already depends on Category Sort';
  end if;
  if exists (select 1 from public.bc_programs where key='touch_thinking_pilot_v1') then
    raise exception '0155: Touch Thinking pilot already exists';
  end if;

  select min(id),count(*) into pilot_profile_id,profile_count
  from public.profiles where md5(id)='eee6b6e0031b687131f83fff325f0a4a';
  if profile_count<>1 then
    raise exception '0155: expected exactly one approved synthetic profile; found %',profile_count;
  end if;
  if (select count(*) from public.bc_member_programs
      where profile_id=pilot_profile_id and program_key='touch_focus_pilot_v1' and state='active')<>1 then
    raise exception '0155: expected one active Touch Focus pilot enrollment to hand off';
  end if;
  if exists (
    select 1 from public.bc_sessions s join public.bc_member_programs mp on mp.id=s.member_program_id
    where mp.profile_id=pilot_profile_id and mp.program_key='touch_focus_pilot_v1'
      and s.completed_at is null and not s.abandoned
  ) then
    raise exception '0155: Touch Focus pilot has an open session and cannot be handed off';
  end if;
end $$;

insert into bc_category_sort_canonical(id,level,payload_hash)
select id,level,payload_hash
from (
  select c.id,c.level,md5(c.payload::text) payload_hash,
         row_number() over (
           partition by c.level,md5(c.payload::text) order by c.id
         ) canonical_rank
  from public.bc_content_items c
  where c.activity_key='category_sort' and c.language='en'
    and c.content_version='import-2026-11-29'
) ranked
where canonical_rank=1;

insert into bc_category_sort_duplicates(id)
select c.id from public.bc_content_items c
where c.activity_key='category_sort'
  and not exists (select 1 from bc_category_sort_canonical k where k.id=c.id);

do $$
begin
  if (select count(*) from bc_category_sort_canonical)<>200
     or exists (select 1 from bc_category_sort_canonical group by level having count(*)<>40)
     or exists (select 1 from bc_category_sort_canonical group by level,payload_hash having count(*)<>1) then
    raise exception '0155: canonical bank is not exactly 40 distinct exercises at each of five levels';
  end if;
  if (select count(*) from bc_category_sort_duplicates)<>1000 then
    raise exception '0155: expected exactly 1,000 duplicate/localised copies';
  end if;
  if exists (
    select 1 from bc_category_sort_canonical k
    join public.bc_content_items c on c.id=k.id
    join public.bc_activity_levels l on l.activity_key=c.activity_key and l.level=c.level
    where jsonb_typeof(c.payload->'card_ids') is distinct from 'array'
       or jsonb_typeof(c.payload->'rules') is distinct from 'array'
       or jsonb_array_length(c.payload->'rules')<>3
       or jsonb_array_length(c.payload->'card_ids')
          not between (l.params->'card_count'->>'min')::integer and (l.params->'card_count'->>'max')::integer
  ) then
    raise exception '0155: canonical Category Sort payload structure or measured level boundary is invalid';
  end if;
  if exists (
    select 1 from bc_category_sort_canonical k
    join public.bc_content_items c on c.id=k.id
    where jsonb_array_length(c.payload->'card_ids')<>(
      select count(distinct card_id) from jsonb_array_elements_text(c.payload->'card_ids') card_id
    )
       or exists (
         select 1 from jsonb_array_elements(c.payload->'rules') r
         where r->>'rule' not in ('color','shape','size','semantic_group')
            or coalesce((r->>'switch_after')::integer,0) not between 2 and 4
            or (r->>'rule'='semantic_group' and (
              r->>'semantic_group_value' not in ('living','food','nature')
              or jsonb_typeof(r->'categories') is distinct from 'array'
              or (select array_agg(distinct cat->>'value' order by cat->>'value')
                  from jsonb_array_elements(r->'categories') cat)
                 is distinct from case r->>'semantic_group_value'
                   when 'living' then array['living','non_living']::text[]
                   when 'food' then array['food','non_food']::text[]
                   when 'nature' then array['man_made','nature']::text[]
                 end
            ))
       )
  ) then
    raise exception '0155: canonical Category Sort rules or card ids are malformed';
  end if;
  if exists (
    select 1 from bc_category_sort_canonical k
    join public.bc_content_items c on c.id=k.id
    cross join lateral jsonb_array_elements_text(c.payload->'card_ids') card_id
    left join public.bc_content_assets a
      on a.id::text=card_id and a.activity_key='category_sort' and a.kind='card' and a.is_active
    where a.id is null
  ) then
    raise exception '0155: a canonical Category Sort exercise references a missing or inactive card';
  end if;
  if exists (
    select 1 from bc_category_sort_canonical k
    join public.bc_content_items c on c.id=k.id
    cross join lateral jsonb_array_elements_text(c.payload->'card_ids') card_id
    join public.bc_content_assets a on a.id::text=card_id
    cross join lateral jsonb_array_elements(c.payload->'rules') r
    where nullif(a.attributes->>'semantic_class','') is null
       or (r->>'rule' in ('color','shape','size') and nullif(a.attributes->>(r->>'rule'),'') is null)
       or (r->>'rule'='semantic_group' and a.attributes->>'semantic_class'
           not in ('animal','plant','food','tool','vehicle','building','clothing','nature'))
  ) then
    raise exception '0155: a canonical Category Sort card lacks a server-scoring attribute';
  end if;
end $$;

insert into bc_category_sort_release(id)
select id from (
  select id,row_number() over (partition by level order by payload_hash,id) release_rank
  from bc_category_sort_canonical
) ranked where release_rank<=4;

do $$
begin
  if (select count(*) from bc_category_sort_release)<>20
     or exists (
       select 1 from bc_category_sort_release r join bc_category_sort_canonical k using(id)
       group by k.level having count(*)<>4 or count(distinct k.payload_hash)<>4
     ) then
    raise exception '0155: controlled release is not four distinct exercises per level';
  end if;
end $$;

update public.bc_content_items set is_active=false where activity_key='category_sort';

update public.bc_content_items c
set reviewed_at=now(),reviewed_by='ai_assisted_category_sort_review_2026-12-12'
from bc_category_sort_canonical k where c.id=k.id;

update public.bc_content_items c
set reviewed_at=now(),reviewed_by='ai_reviewed_category_sort_duplicate_closed_2026-12-12'
from bc_category_sort_duplicates d where c.id=d.id;

update public.bc_content_items c set is_active=true
from bc_category_sort_release r where c.id=r.id;

insert into public.bc_programs
  (key,name,slots,sessions_week,session_target,minutes,ramp_weeks,
   signature_activity_key,needs_screen,is_active)
values (
  'touch_thinking_pilot_v1','Touch Thinking Pilot v1',
  '[{"kind":"activity","activityKey":"category_sort"}]'::jsonb,
  3,12,5,2,'category_sort',true,true
);

update public.bc_member_programs set state='closed',ended_at=now()
where profile_id=(select id from public.profiles where md5(id)='eee6b6e0031b687131f83fff325f0a4a')
  and program_key='touch_focus_pilot_v1' and state='active';

insert into public.bc_member_programs
  (profile_id,program_key,state,sessions_completed,assigned_by)
select id,'touch_thinking_pilot_v1','active',0,'system_touch_thinking_pilot_2026-12-12'
from public.profiles where md5(id)='eee6b6e0031b687131f83fff325f0a4a';

do $$
begin
  if (select count(*) from public.bc_content_items
      where activity_key='category_sort' and reviewed_by='ai_assisted_category_sort_review_2026-12-12')<>200 then
    raise exception '0155: canonical review stamp count is not 200';
  end if;
  if (select count(*) from public.bc_content_items
      where activity_key='category_sort' and reviewed_by='ai_reviewed_category_sort_duplicate_closed_2026-12-12'
        and not is_active)<>1000 then
    raise exception '0155: duplicate-closed stamp count is not 1,000';
  end if;
  if (select count(*) from public.bc_content_items where activity_key='category_sort' and is_active)<>20
     or (select count(distinct md5(payload::text)) from public.bc_content_items
         where activity_key='category_sort' and is_active)<>20
     or exists (
       select 1 from public.bc_content_items where activity_key='category_sort' and is_active
       group by level having count(*)<>4
     ) then
    raise exception '0155: active release is not 20 distinct exercises / four per level';
  end if;
  if exists (select 1 from public.bc_content_items
             where activity_key='category_sort' and is_active and language is distinct from 'en') then
    raise exception '0155: active Category Sort release is not English-only';
  end if;
  if (select count(*) from public.bc_programs
      where key='touch_thinking_pilot_v1' and is_active and needs_screen
        and slots='[{"kind":"activity","activityKey":"category_sort"}]'::jsonb)<>1 then
    raise exception '0155: Touch Thinking pilot definition mismatch';
  end if;
  if (select count(*) from public.bc_member_programs
      where program_key='touch_thinking_pilot_v1' and state='active')<>1
     or (select count(*) from public.bc_member_programs
         where program_key='touch_thinking_pilot_v1' and state='active'
           and md5(profile_id)='eee6b6e0031b687131f83fff325f0a4a')<>1 then
    raise exception '0155: pilot enrollment is not restricted to the approved synthetic profile';
  end if;
  if (select count(*) from public.bc_member_programs
      where program_key='touch_focus_pilot_v1' and state='closed' and ended_at is not null
        and md5(profile_id)='eee6b6e0031b687131f83fff325f0a4a')<>1 then
    raise exception '0155: Touch Focus pilot handoff was not completed';
  end if;
end $$;

commit;

-- Rollback (manual, Development only): close touch_thinking_pilot_v1 and its
-- enrollment, reopen the synthetic member's last Touch Focus enrollment, and
-- restore the 0154 Category Sort state only if broad legacy access is wanted.
