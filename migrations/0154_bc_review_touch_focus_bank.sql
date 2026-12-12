-- Complete the AI-assisted review of the Touch Focus bank without widening
-- runtime access. Exactly 1,000 distinct, structurally valid exercises are
-- retained as canonical reviewed content; 1,800 exact copies remain closed.
-- The active release stays at four distinct items per activity and level.

begin;

select pg_advisory_xact_lock(hashtext('bc-review-touch-focus-bank-v1'));

create temporary table bc_touch_focus_canonical (
  id uuid primary key,
  activity_key text not null,
  level integer not null,
  payload_hash text not null
) on commit drop;

create temporary table bc_touch_focus_duplicates (id uuid primary key) on commit drop;
create temporary table bc_touch_focus_release (id uuid primary key) on commit drop;

do $$
begin
  if (select count(*) from public.bc_content_items
       where activity_key in ('number_trails','dual_task_walk','listen_closely')) <> 2800 then
    raise exception '0154: Touch Focus bank is not exactly 2,800 rows';
  end if;
  if (select count(*) from public.bc_content_items
       where activity_key in ('number_trails','dual_task_walk','listen_closely') and is_active) <> 60 then
    raise exception '0154: controlled Touch Focus release is not exactly 60 rows';
  end if;
  if (select count(distinct md5(payload::text)) from public.bc_content_items
       where activity_key in ('number_trails','dual_task_walk','listen_closely') and is_active) <> 57 then
    raise exception '0154: expected the known level-5 duplicate defect in the active release';
  end if;
  if exists (
    select 1 from public.bc_sessions s
    join public.bc_session_steps st on st.session_id=s.id
    where s.completed_at is null and not s.abandoned and not st.completed
      and st.activity_key in ('number_trails','dual_task_walk','listen_closely')
  ) then
    raise exception '0154: an unfinished Focus step prevents bank reconciliation';
  end if;
end $$;

insert into bc_touch_focus_canonical(id,activity_key,level,payload_hash)
select id,activity_key,level,payload_hash
from (
  select c.id,c.activity_key,c.level,md5(c.payload::text) payload_hash,
         row_number() over (
           partition by c.activity_key,c.level,md5(c.payload::text)
           order by c.id
         ) canonical_rank
  from public.bc_content_items c
  where c.content_version='import-2026-11-29'
    and (
      (c.activity_key in ('number_trails','dual_task_walk') and c.language='en')
      or (c.activity_key='listen_closely' and c.language is null)
    )
) ranked
where canonical_rank=1;

insert into bc_touch_focus_duplicates(id)
select c.id
from public.bc_content_items c
where c.activity_key in ('number_trails','dual_task_walk','listen_closely')
  and not exists (select 1 from bc_touch_focus_canonical k where k.id=c.id);

do $$
begin
  if (select count(*) from bc_touch_focus_canonical) <> 1000 then
    raise exception '0154: expected 1,000 canonical exercises';
  end if;
  if (select count(*) from bc_touch_focus_canonical where activity_key='number_trails') <> 200
     or (select count(*) from bc_touch_focus_canonical where activity_key='dual_task_walk') <> 400
     or (select count(*) from bc_touch_focus_canonical where activity_key='listen_closely') <> 400 then
    raise exception '0154: canonical activity counts are not 200/400/400';
  end if;
  if (select count(*) from bc_touch_focus_duplicates) <> 1800 then
    raise exception '0154: expected exactly 1,800 exact-copy rows';
  end if;
  if exists (
    select 1 from bc_touch_focus_canonical
    group by activity_key,level,payload_hash having count(*)<>1
  ) then
    raise exception '0154: canonical set still contains an exact duplicate';
  end if;
end $$;

-- Validate every canonical payload against the same fields consumed by the
-- server-owned scorers. CASE guards keep malformed JSON from raising before
-- the migration can produce its own diagnostic.
do $$
declare malformed_count integer;
begin
  select count(*) into malformed_count
  from public.bc_content_items c
  join bc_touch_focus_canonical k on k.id=c.id
  join public.bc_activity_levels l on l.activity_key=c.activity_key and l.level=c.level
  where case c.activity_key
    when 'number_trails' then
      jsonb_typeof(c.payload->'nodes') is distinct from 'array'
      or case when jsonb_typeof(c.payload->'nodes')='array' then
        jsonb_array_length(c.payload->'nodes') not between
          (l.params->'node_count'->>'min')::integer and (l.params->'node_count'->>'max')::integer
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
        or exists (
          select 1
          from jsonb_array_elements(c.payload->'nodes') with ordinality a(node,pos)
          join jsonb_array_elements(c.payload->'nodes') with ordinality b(node,pos) on b.pos>a.pos
          where sqrt(power((a.node->>'x')::numeric-(b.node->>'x')::numeric,2)
                    +power((a.node->>'y')::numeric-(b.node->>'y')::numeric,2)) < 0.18
        )
        else false end
    when 'dual_task_walk' then
      jsonb_typeof(c.payload->'expected_answers') is distinct from 'array'
      or jsonb_typeof(c.payload->'symbol_stream') is distinct from 'array'
      or jsonb_typeof(c.payload->'match_indices') is distinct from 'array'
      or case when jsonb_typeof(c.payload->'expected_answers')='array'
                 and jsonb_typeof(c.payload->'symbol_stream')='array'
                 and jsonb_typeof(c.payload->'match_indices')='array' then
        jsonb_array_length(c.payload->'symbol_stream') not between
          (l.params->'symbol_count'->>'min')::integer and (l.params->'symbol_count'->>'max')::integer
        or jsonb_array_length(c.payload->'expected_answers') <> c.level+3
        or jsonb_array_length(c.payload->'match_indices') < 1
        or exists (
          select 1 from jsonb_array_elements(c.payload->'expected_answers') with ordinality a(value,ordinality)
          where jsonb_typeof(a.value) is distinct from 'number'
             or (a.value#>>'{}')::integer <> (c.payload->>'start_number')::integer-7*a.ordinality
        )
        or exists (
          select 1 from jsonb_array_elements_text(c.payload->'match_indices') m(value)
          where m.value::integer<=0
             or m.value::integer>=jsonb_array_length(c.payload->'symbol_stream')
             or c.payload->'symbol_stream'->>(m.value::integer)
                is distinct from c.payload->'symbol_stream'->>(m.value::integer-1)
        )
        else false end
    when 'listen_closely' then
      c.payload->>'mode' not in ('count_compare','find_it','oddball')
      or jsonb_typeof(c.payload->'target_event_times') is distinct from 'array'
      or nullif(c.payload->>'target_sound_character','') is null
      or (l.params->>'response_window_ms')::integer<=0
      or case when jsonb_typeof(c.payload->'target_event_times')='array' then
        jsonb_array_length(c.payload->'target_event_times')<1
        or exists (
          select 1 from jsonb_array_elements_text(c.payload->'target_event_times') t(value)
          where t.value::integer<=0
             or t.value::integer>(l.params->'duration_seconds'->>'max')::integer*1000
        )
        else false end
      or (c.payload->>'mode'='count_compare' and (
        jsonb_typeof(c.payload->'second_target_event_times') is distinct from 'array'
        or nullif(c.payload->>'second_target_sound_character','') is null
        or case when jsonb_typeof(c.payload->'second_target_event_times')='array' then
          jsonb_array_length(c.payload->'second_target_event_times')<1
          or exists (
            select 1 from jsonb_array_elements_text(c.payload->'second_target_event_times') t(value)
            where t.value::integer<=0
               or t.value::integer>(l.params->'duration_seconds'->>'max')::integer*1000
          )
          else false end
      ))
    else true
  end;
  if malformed_count<>0 then
    raise exception '0154: % canonical Focus items fail full-bank review',malformed_count;
  end if;
end $$;

-- Four distinct payloads per activity and level. Listen Closely first takes
-- one of each mode, then one additional distinct item, so every active level
-- exercises count_compare, find_it and oddball.
insert into bc_touch_focus_release(id)
select id
from (
  select k.id,
         row_number() over (partition by k.activity_key,k.level order by k.payload_hash,k.id) release_rank
  from bc_touch_focus_canonical k
  where k.activity_key in ('number_trails','dual_task_walk')
) ranked
where release_rank<=4;

with listen_ranked as (
  select k.id,k.level,k.payload_hash,c.payload->>'mode' mode,
         row_number() over (
           partition by k.level,c.payload->>'mode' order by k.payload_hash,k.id
         ) mode_rank
  from bc_touch_focus_canonical k
  join public.bc_content_items c on c.id=k.id
  where k.activity_key='listen_closely'
), mode_seeds as (
  select id,level from listen_ranked where mode_rank=1
), fillers as (
  select id,level,row_number() over (partition by level order by payload_hash,id) fill_rank
  from listen_ranked where mode_rank>1
)
insert into bc_touch_focus_release(id)
select id from mode_seeds
union all
select id from fillers where fill_rank=1;

do $$
begin
  if (select count(*) from bc_touch_focus_release)<>60 then
    raise exception '0154: repaired release is not exactly 60 rows';
  end if;
  if exists (
    select 1 from bc_touch_focus_release r
    join bc_touch_focus_canonical k using(id)
    group by k.activity_key,k.level having count(*)<>4 or count(distinct k.payload_hash)<>4
  ) then
    raise exception '0154: repaired release is not four distinct payloads per group';
  end if;
end $$;

update public.bc_content_items c
set is_active=false
where c.activity_key in ('number_trails','dual_task_walk','listen_closely');

update public.bc_content_items c
set reviewed_at=now(),reviewed_by='ai_assisted_full_bank_review_2026-12-12'
from bc_touch_focus_canonical k
where c.id=k.id;

update public.bc_content_items c
set reviewed_at=now(),reviewed_by='ai_reviewed_exact_duplicate_closed_2026-12-12'
from bc_touch_focus_duplicates d
where c.id=d.id;

update public.bc_content_items c
set is_active=true
from bc_touch_focus_release r
where c.id=r.id;

do $$
begin
  if (select count(*) from public.bc_content_items
       where activity_key in ('number_trails','dual_task_walk','listen_closely')
         and reviewed_by='ai_assisted_full_bank_review_2026-12-12')<>1000 then
    raise exception '0154: canonical review stamp count is not 1,000';
  end if;
  if (select count(*) from public.bc_content_items
       where activity_key in ('number_trails','dual_task_walk','listen_closely')
         and reviewed_by='ai_reviewed_exact_duplicate_closed_2026-12-12' and not is_active)<>1800 then
    raise exception '0154: duplicate-closed stamp count is not 1,800';
  end if;
  if (select count(*) from public.bc_content_items
       where activity_key in ('number_trails','dual_task_walk','listen_closely') and is_active)<>60
     or (select count(distinct md5(payload::text)) from public.bc_content_items
          where activity_key in ('number_trails','dual_task_walk','listen_closely') and is_active)<>60 then
    raise exception '0154: active release is not 60 distinct payloads';
  end if;
  if exists (
    select 1 from public.bc_content_items
    where activity_key in ('number_trails','dual_task_walk') and is_active
      and language is distinct from 'en'
  ) or exists (
    select 1 from public.bc_content_items
    where activity_key='listen_closely' and is_active and language is not null
  ) then
    raise exception '0154: review widened the active language boundary';
  end if;
  if exists (
    select 1
    from public.bc_content_items
    where activity_key='listen_closely' and is_active
    group by level having count(distinct payload->>'mode')<>3
  ) then
    raise exception '0154: active Listen Closely levels do not cover all three modes';
  end if;
  if (select count(*) from public.bc_member_programs
       where program_key='touch_focus_pilot_v1' and state='active')<>1 then
    raise exception '0154: controlled pilot enrollment changed during review';
  end if;
end $$;

commit;

-- Rollback (manual, Development only): restore the exact 0153 release stamp
-- and selection only if the duplicate defect is intentionally being restored.
