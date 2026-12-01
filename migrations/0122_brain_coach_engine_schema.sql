-- The Brain Coach programme engine. Eleven tables replacing the per-game
-- pattern (x_sessions + x_user_state, seventeen times over). Additive: the
-- old tables stay until 1c.

create table if not exists public.bc_activities (
  key              text primary key,
  name             text not null,
  area             text not null check (area in ('memory','words','focus','thinking','calm')),
  mechanic         text not null,
  needs_screen     boolean not null default false,
  voice_capable    boolean not null default false,
  scoring_type     text not null default 'normalized_operational',
  response_fields  jsonb not null default '[]'::jsonb,
  baseline_relevant boolean not null default false,
  is_active        boolean not null default true,
  created_at       timestamptz not null default now()
);

create table if not exists public.bc_activity_levels (
  activity_key text not null references public.bc_activities(key) on delete cascade,
  level        integer not null check (level between 1 and 5),
  params       jsonb not null default '{}'::jsonb,
  created_at   timestamptz not null default now(),
  primary key (activity_key, level)
);

create table if not exists public.bc_content_assets (
  id              uuid primary key default gen_random_uuid(),
  activity_key    text not null references public.bc_activities(key) on delete cascade,
  kind            text not null,
  attributes      jsonb not null default '{}'::jsonb,
  labels          jsonb not null default '{}'::jsonb,
  is_active       boolean not null default true,
  content_version text not null,
  created_at      timestamptz not null default now()
);
create index if not exists bc_content_assets_activity_idx
  on public.bc_content_assets (activity_key, is_active);

create table if not exists public.bc_content_items (
  id              uuid primary key default gen_random_uuid(),
  activity_key    text not null references public.bc_activities(key) on delete cascade,
  level           integer not null check (level between 1 and 5),
  language        text,
  payload         jsonb not null,
  is_active       boolean not null default false,
  content_version text not null,
  reviewed_at     timestamptz,
  reviewed_by     text,
  created_at      timestamptz not null default now()
);
create index if not exists bc_content_items_pick_idx
  on public.bc_content_items (activity_key, level, language, is_active);

create table if not exists public.bc_member_state (
  profile_id   text primary key references public.profiles(id) on delete cascade,
  origin       text not null default 'direct' check (origin in ('direct','operator')),
  workspace_id text,
  mode_ratio   text not null default 'mixed' check (mode_ratio in ('mostly_voice','mostly_screen','mixed')),
  has_screen   boolean not null default true,
  updated_at   timestamptz not null default now()
);

create table if not exists public.bc_member_area_levels (
  profile_id text not null references public.profiles(id) on delete cascade,
  area       text not null check (area in ('memory','words','focus','thinking','calm')),
  level      integer not null default 1 check (level between 1 and 5),
  updated_at timestamptz not null default now(),
  primary key (profile_id, area)
);

create table if not exists public.bc_programs (
  key            text primary key,
  name           text not null,
  slots          jsonb not null,
  sessions_week  integer not null,
  session_target integer,
  minutes        integer not null,
  ramp_weeks     integer not null default 2,
  signature_activity_key text references public.bc_activities(key),
  needs_screen   boolean not null default false,
  check_every    integer,
  is_active      boolean not null default true,
  created_at     timestamptz not null default now()
);

create table if not exists public.bc_member_programs (
  id                 uuid primary key default gen_random_uuid(),
  profile_id         text not null references public.profiles(id) on delete cascade,
  program_key        text not null references public.bc_programs(key),
  state              text not null default 'active' check (state in ('active','completed','paused','closed')),
  sessions_completed integer not null default 0,
  started_at         timestamptz not null default now(),
  ended_at           timestamptz,
  assigned_by        text
);
create unique index if not exists bc_one_active_program_idx
  on public.bc_member_programs (profile_id) where state = 'active';

create table if not exists public.bc_sessions (
  id                 uuid primary key default gen_random_uuid(),
  profile_id         text not null references public.profiles(id) on delete cascade,
  member_program_id  uuid references public.bc_member_programs(id) on delete set null,
  mode               text not null check (mode in ('screen','voice')),
  channel            text not null default 'in_app' check (channel in ('in_app','phone')),
  source             text not null default 'program' check (source in ('program','library','assignment','warmup')),
  language           text not null default 'es',
  started_at         timestamptz not null default now(),
  completed_at       timestamptz,
  abandoned          boolean not null default false,
  duration_seconds   integer not null default 0,
  client_result_id   text,
  metadata           jsonb not null default '{}'::jsonb
);
create unique index if not exists bc_sessions_client_result_idx
  on public.bc_sessions (profile_id, client_result_id) where client_result_id is not null;

create table if not exists public.bc_session_steps (
  id              uuid primary key default gen_random_uuid(),
  session_id      uuid not null references public.bc_sessions(id) on delete cascade,
  step_index      integer not null,
  activity_key    text not null references public.bc_activities(key),
  area            text not null,
  level           integer not null check (level between 1 and 5),
  content_item_id uuid references public.bc_content_items(id),
  content_version text,
  raw_response    jsonb,
  score           numeric,
  accuracy_pct    numeric,
  completed       boolean not null default false,
  duration_seconds integer not null default 0,
  created_at      timestamptz not null default now(),
  unique (session_id, step_index)
);

create table if not exists public.bc_assignments (
  id            uuid primary key default gen_random_uuid(),
  profile_id    text not null references public.profiles(id) on delete cascade,
  activity_key  text references public.bc_activities(key),
  program_key   text references public.bc_programs(key),
  assigned_by   text not null,
  assigned_name text,
  workspace_id  text,
  state         text not null default 'pending' check (state in ('pending','consumed','cancelled')),
  consumed_session_id uuid references public.bc_sessions(id) on delete set null,
  created_at    timestamptz not null default now(),
  check (activity_key is not null or program_key is not null)
);
create index if not exists bc_assignments_pending_idx
  on public.bc_assignments (profile_id, state) where state = 'pending';

-- RLS on, no policies: authorisation lives in Express, as migration 0120
-- established. auth.uid() returns NULL in this database.
do $$
declare t text;
begin
  foreach t in array array[
    'bc_activities','bc_activity_levels','bc_content_assets','bc_content_items',
    'bc_member_state','bc_member_area_levels','bc_programs','bc_member_programs',
    'bc_sessions','bc_session_steps','bc_assignments'
  ] loop
    execute format('alter table public.%I enable row level security', t);
  end loop;
end
$$;
