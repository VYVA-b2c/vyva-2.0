-- Brain Coach voice dashboard — Development-first, additive only.
-- Adds the smallest integration the engine was missing:
--   * bc_session_events  : append-only, deduplicated lifecycle/stage evidence
--   * bc_step_details    : per-detail outcomes (confirmed / pending_review / skipped / technical_failure)
--   * bc_dashboard_snapshots : dated, read-only aggregate reports
-- Authorisation lives in Express (migration 0120): RLS on, zero policies.
-- Events never carry transcripts, raw responses, answer keys or audio.

alter table public.bc_sessions
  add column if not exists last_event_at timestamptz,
  add column if not exists device_type   text,
  add column if not exists is_synthetic  boolean not null default false;

update public.bc_sessions set is_synthetic = true
 where is_synthetic = false
   and (metadata ? 'rehearsal' or metadata ? 'synthetic' or profile_id like 'dev-synthetic-%');

create table if not exists public.bc_session_events (
  seq          bigint generated always as identity primary key,
  event_key    text not null unique,
  session_id   uuid not null references public.bc_sessions(id) on delete cascade,
  step_index   integer,
  activity_key text,
  level        integer,
  event_type   text not null check (event_type in (
    'session_started','step_presented','listening','answering','awaiting_review',
    'step_scored','review_resolved','transcription_failed','disconnected','reconnected',
    'session_completed','session_abandoned')),
  device_type  text,
  occurred_at  timestamptz not null default clock_timestamp(),
  received_at  timestamptz not null default clock_timestamp(),
  is_synthetic boolean not null default false,
  payload      jsonb not null default '{}'::jsonb
    check (not (payload ?| array['transcript','raw_response','answer','answer_key','audio','synthetic_transcript']))
);
create index if not exists bc_session_events_session_idx on public.bc_session_events (session_id, seq);
create index if not exists bc_session_events_time_idx    on public.bc_session_events (occurred_at desc);

create table if not exists public.bc_step_details (
  id             uuid primary key default gen_random_uuid(),
  step_id        uuid not null references public.bc_session_steps(id) on delete cascade,
  session_id     uuid not null references public.bc_sessions(id) on delete cascade,
  detail_key     text not null,
  status         text not null check (status in ('confirmed','pending_review','skipped','technical_failure')),
  points         numeric(6,2) not null default 0,
  max_points     numeric(6,2) not null check (max_points > 0),
  hint_used      boolean not null default false,
  attempt_kind   text not null default 'independent_first'
                   check (attempt_kind in ('independent_first','repeat','assisted')),
  response_mode  text check (response_mode in ('voice','screen')),
  failure_reason text,
  version        integer not null default 1,
  resolution_id  text,
  resolved_at    timestamptz,
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now(),
  unique (step_id, detail_key),
  check (points >= 0 and points <= max_points),
  check (status = 'confirmed' or points = 0)
);
create index if not exists bc_step_details_session_idx on public.bc_step_details (session_id);
create index if not exists bc_step_details_status_idx  on public.bc_step_details (status) where status <> 'confirmed';

create table if not exists public.bc_dashboard_snapshots (
  id            uuid primary key default gen_random_uuid(),
  created_by    text not null,
  created_at    timestamptz not null default now(),
  expires_at    timestamptz not null,
  revoked_at    timestamptz,
  revoked_by    text,
  title         text not null,
  audience      text not null default 'signed_in' check (audience = 'signed_in'),
  filters       jsonb not null,
  filters_hash  text not null,
  min_group_size integer not null default 5 check (min_group_size >= 5),
  payload       jsonb not null
);
create index if not exists bc_dashboard_snapshots_created_idx on public.bc_dashboard_snapshots (created_at desc);

alter table public.bc_session_events        enable row level security;
alter table public.bc_step_details          enable row level security;
alter table public.bc_dashboard_snapshots   enable row level security;

-- Event emission is a trigger so every writer (runner, rehearsal functions, future voice agent) is covered.
create or replace function public.bc_emit_event(
  p_key text, p_session uuid, p_type text, p_step integer, p_activity text, p_level integer,
  p_at timestamptz, p_payload jsonb default '{}'::jsonb
) returns void language plpgsql set search_path = public, pg_catalog as $$
declare s public.bc_sessions;
begin
  select * into s from public.bc_sessions where id = p_session;
  if not found then return; end if;
  insert into public.bc_session_events(event_key, session_id, step_index, activity_key, level, event_type,
                                       device_type, occurred_at, is_synthetic, payload)
  values (p_key, p_session, p_step, p_activity, p_level, p_type, s.device_type,
          coalesce(p_at, clock_timestamp()), s.is_synthetic, coalesce(p_payload, '{}'::jsonb))
  on conflict (event_key) do nothing;
  update public.bc_sessions set last_event_at = greatest(coalesce(last_event_at, p_at), coalesce(p_at, clock_timestamp()))
   where id = p_session;
end $$;

create or replace function public.bc_sessions_before_write() returns trigger language plpgsql as $$
begin
  if tg_op = 'INSERT' and not new.is_synthetic and
     (new.metadata ? 'rehearsal' or new.metadata ? 'synthetic' or new.profile_id like 'dev-synthetic-%') then
    new.is_synthetic := true;
  end if;
  return new;
end $$;
drop trigger if exists bc_sessions_before_write on public.bc_sessions;
create trigger bc_sessions_before_write before insert on public.bc_sessions
  for each row execute function public.bc_sessions_before_write();

create or replace function public.bc_sessions_emit() returns trigger language plpgsql as $$
begin
  if tg_op = 'INSERT' then
    perform public.bc_emit_event('sess:'||new.id||':started', new.id, 'session_started', null, null, null, new.started_at,
      jsonb_build_object('mode', new.mode, 'language', new.language, 'program_key', new.metadata->>'program_key'));
  else
    if new.completed_at is not null and old.completed_at is null then
      perform public.bc_emit_event('sess:'||new.id||':completed', new.id, 'session_completed', null, null, null, new.completed_at);
    end if;
    if new.abandoned and not old.abandoned then
      perform public.bc_emit_event('sess:'||new.id||':abandoned', new.id, 'session_abandoned', null, null, null, clock_timestamp());
    end if;
  end if;
  return null;
end $$;
drop trigger if exists bc_sessions_emit on public.bc_sessions;
create trigger bc_sessions_emit after insert or update of completed_at, abandoned on public.bc_sessions
  for each row execute function public.bc_sessions_emit();

create or replace function public.bc_steps_emit() returns trigger language plpgsql as $$
declare mp numeric;
begin
  if tg_op = 'INSERT' and not new.completed then
    perform public.bc_emit_event('step:'||new.id||':presented', new.session_id, 'step_presented',
      new.step_index, new.activity_key, new.level, new.created_at);
  end if;
  if new.completed and (tg_op = 'INSERT' or not old.completed) then
    perform public.bc_emit_event('step:'||new.id||':scored', new.session_id, 'step_scored',
      new.step_index, new.activity_key, new.level, clock_timestamp(),
      jsonb_build_object('score', new.score, 'accuracy_pct', new.accuracy_pct));
    -- Engine-persisted outcome becomes a confirmed detail unless detail rows were written explicitly.
    mp := nullif(new.raw_response->>'max_points', '')::numeric;
    if mp is not null and mp > 0 and new.score is not null then
      insert into public.bc_step_details(step_id, session_id, detail_key, status, points, max_points, response_mode)
      values (new.id, new.session_id, 'response', 'confirmed', least(new.score, mp), mp,
              nullif(new.raw_response->>'delivery_mode', ''))
      on conflict (step_id, detail_key) do nothing;
    end if;
  end if;
  return null;
end $$;
drop trigger if exists bc_steps_emit on public.bc_session_steps;
create trigger bc_steps_emit after insert or update of completed on public.bc_session_steps
  for each row execute function public.bc_steps_emit();

-- Record (or idempotently re-record) one detail outcome and keep the step total honest.
create or replace function public.bc_record_step_detail(
  p_step uuid, p_detail_key text, p_status text, p_points numeric, p_max numeric,
  p_hint boolean default false, p_attempt_kind text default 'independent_first',
  p_response_mode text default 'voice', p_failure_reason text default null
) returns uuid language plpgsql set search_path = public, pg_catalog as $$
declare st public.bc_session_steps; d_id uuid;
begin
  select * into strict st from public.bc_session_steps where id = p_step for update;
  insert into public.bc_step_details(step_id, session_id, detail_key, status, points, max_points, hint_used,
                                     attempt_kind, response_mode, failure_reason)
  values (p_step, st.session_id, p_detail_key, p_status,
          case when p_status = 'confirmed' then p_points else 0 end, p_max, p_hint, p_attempt_kind,
          p_response_mode, p_failure_reason)
  on conflict (step_id, detail_key) do nothing
  returning id into d_id;
  if d_id is null then
    select id into d_id from public.bc_step_details where step_id = p_step and detail_key = p_detail_key;
    return d_id;  -- duplicate delivery: no second write, no second event
  end if;
  perform public.bc_refresh_step_from_details(p_step);
  if p_status = 'pending_review' then
    perform public.bc_emit_event('detail:'||d_id||':awaiting', st.session_id, 'awaiting_review',
      st.step_index, st.activity_key, st.level, clock_timestamp());
  elsif p_status = 'technical_failure' then
    perform public.bc_emit_event('detail:'||d_id||':techfail', st.session_id, 'transcription_failed',
      st.step_index, st.activity_key, st.level, clock_timestamp(), jsonb_build_object('reason', p_failure_reason));
  end if;
  return d_id;
end $$;

-- Step score = confirmed points. Accuracy denominator = max points of confirmed details only.
create or replace function public.bc_refresh_step_from_details(p_step uuid) returns void
language sql set search_path = public, pg_catalog as $$
  update public.bc_session_steps s set
    score = coalesce((select sum(points) from public.bc_step_details d where d.step_id = s.id and d.status = 'confirmed'), 0),
    accuracy_pct = (select case when sum(max_points) > 0 then 100.0 * sum(points) / sum(max_points) end
                      from public.bc_step_details d where d.step_id = s.id and d.status = 'confirmed'),
    completed = true
  where s.id = p_step;
$$;

-- A later correction: resolves a pending detail exactly once; replays are no-ops.
create or replace function public.bc_resolve_step_detail(
  p_detail uuid, p_resolution_id text, p_points numeric, p_resolved_by text
) returns boolean language plpgsql set search_path = public, pg_catalog as $$
declare d public.bc_step_details; st public.bc_session_steps;
begin
  if coalesce(trim(p_resolution_id), '') = '' then raise exception 'resolution_id is required'; end if;
  select * into strict d from public.bc_step_details where id = p_detail for update;
  if d.resolution_id = p_resolution_id then return false; end if;                  -- duplicate delivery
  if d.status <> 'pending_review' then raise exception 'Detail is not awaiting review'; end if;
  if p_points < 0 or p_points > d.max_points then raise exception 'points out of range'; end if;
  update public.bc_step_details set status = 'confirmed', points = p_points, version = version + 1,
         resolution_id = p_resolution_id, resolved_at = clock_timestamp(), updated_at = clock_timestamp()
   where id = p_detail;
  perform public.bc_refresh_step_from_details(d.step_id);
  select * into st from public.bc_session_steps where id = d.step_id;
  perform public.bc_emit_event('resolve:'||p_resolution_id, d.session_id, 'review_resolved',
    st.step_index, st.activity_key, st.level, clock_timestamp(), jsonb_build_object('resolved_by_role', 'reviewer'));
  return true;
end $$;

-- Backfill: engine-persisted outcomes -> details, and lifecycle events for existing sessions.
insert into public.bc_step_details(step_id, session_id, detail_key, status, points, max_points, response_mode)
select s.id, s.session_id, 'response', 'confirmed', least(s.score, (s.raw_response->>'max_points')::numeric),
       (s.raw_response->>'max_points')::numeric, nullif(s.raw_response->>'delivery_mode','')
  from public.bc_session_steps s
 where s.completed and s.score is not null and nullif(s.raw_response->>'max_points','') is not null
   and (s.raw_response->>'max_points')::numeric > 0
on conflict (step_id, detail_key) do nothing;

insert into public.bc_session_events(event_key, session_id, event_type, occurred_at, is_synthetic, payload)
select 'sess:'||id||':started', id, 'session_started', started_at, is_synthetic,
       jsonb_build_object('mode', mode, 'language', language, 'program_key', metadata->>'program_key') from public.bc_sessions
on conflict (event_key) do nothing;
insert into public.bc_session_events(event_key, session_id, event_type, occurred_at, is_synthetic)
select 'sess:'||id||':completed', id, 'session_completed', completed_at, is_synthetic from public.bc_sessions where completed_at is not null
on conflict (event_key) do nothing;
insert into public.bc_session_events(event_key, session_id, step_index, activity_key, level, event_type, occurred_at, is_synthetic, payload)
select 'step:'||st.id||':scored', st.session_id, st.step_index, st.activity_key, st.level, 'step_scored', st.created_at, s.is_synthetic,
       jsonb_build_object('score', st.score, 'accuracy_pct', st.accuracy_pct)
  from public.bc_session_steps st join public.bc_sessions s on s.id = st.session_id where st.completed
on conflict (event_key) do nothing;
update public.bc_sessions s set last_event_at = (select max(occurred_at) from public.bc_session_events e where e.session_id = s.id)
 where last_event_at is null;
