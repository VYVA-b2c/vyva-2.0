-- B2C journeys are owned by the active B2C profile. Express enforces access.
create table public.b2c_journey_preferences (
  profile_id text primary key references public.profiles(id) on delete cascade,
  settings jsonb not null check (jsonb_typeof(settings) = 'object'),
  next_destination text check (length(next_destination) between 1 and 80),
  keep_names boolean not null default true,
  updated_at timestamptz not null default now()
);

create table public.b2c_journey_sessions (
  conversation_id text primary key,
  profile_id text not null references public.b2c_journey_preferences(profile_id) on delete cascade,
  token_hash text,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null,
  outcome text check (outcome in ('completed', 'paused', 'declined', 'not_started', 'unknown')),
  duration_seconds integer check (duration_seconds between 0 and 86400),
  tool_calls integer not null default 0,
  tool_receipts jsonb not null default '{}'::jsonb,
  check ((outcome is null) = (duration_seconds is null))
);
create index b2c_journey_sessions_profile_idx on public.b2c_journey_sessions (profile_id, created_at desc);

create table public.b2c_journey_titles (
  profile_id text not null references public.b2c_journey_preferences(profile_id) on delete cascade,
  title text not null check (length(title) between 1 and 80),
  taken_at timestamptz not null default now(),
  primary key (profile_id, title)
);

alter table public.b2c_journey_preferences enable row level security;
alter table public.b2c_journey_sessions enable row level security;
alter table public.b2c_journey_titles enable row level security;
revoke all on public.b2c_journey_preferences, public.b2c_journey_sessions, public.b2c_journey_titles from anon, authenticated;
