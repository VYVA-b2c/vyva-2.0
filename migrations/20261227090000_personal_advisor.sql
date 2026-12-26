-- Personal Advisor: settings, sessions and saved comparisons. Additive; no existing row changes.
-- Not `if not exists`: `advisor_sessions` already belongs to the My Team experts, and a name clash must fail loudly.
-- Authorisation lives in Express: RLS is on with no policies, as in the rest of Core.
create table public.personal_advisor_preferences (
  profile_id text primary key references public.profiles(id) on delete cascade,
  topics jsonb not null check (jsonb_typeof(topics) = 'array' and jsonb_array_length(topics) > 0),
  language text not null check (language in ('fr','en','es','de','pt')),
  country text not null default '' check (country in ('','ES','FR','DE','PT')),
  budget text not null default '' check (length(budget) <= 60),
  priorities jsonb not null default '[]' check (jsonb_typeof(priorities) = 'array'),
  practical_needs text not null default '' check (length(practical_needs) <= 200),
  consent_at timestamptz,
  consent_by text,
  updated_at timestamptz not null default now(),
  check ((consent_at is null) = (consent_by is null)),
  constraint personal_advisor_preferences_need_consent
    check (consent_at is not null or (budget = '' and priorities = '[]'::jsonb and practical_needs = ''))
);

create table public.personal_advisor_sessions (
  id uuid primary key default gen_random_uuid(),
  realm text not null check (realm in ('b2c','b2b')),
  profile_id text references public.profiles(id) on delete cascade,
  organisation_id text,
  workspace_id text,
  person_id text,
  actor_id text,
  bridge_jti text unique,
  conversation_id text unique,
  language text not null check (language in ('fr','en','es','de','pt')),
  topics jsonb not null check (jsonb_typeof(topics) = 'array'),
  document jsonb,
  calculation jsonb,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null,
  ended_at timestamptz,
  constraint personal_advisor_sessions_one_owner check (
    (realm = 'b2c' and profile_id is not null and num_nonnulls(organisation_id, workspace_id, person_id, actor_id, bridge_jti) = 0)
    or (realm = 'b2b' and profile_id is null and num_nulls(organisation_id, workspace_id, person_id, actor_id, bridge_jti) = 0)
  )
);
create index personal_advisor_sessions_profile_idx on public.personal_advisor_sessions (profile_id, created_at desc);
create index personal_advisor_sessions_person_idx on public.personal_advisor_sessions (workspace_id, person_id, created_at desc);

create table public.personal_advisor_comparisons (
  id uuid primary key default gen_random_uuid(),
  profile_id text not null references public.profiles(id) on delete cascade,
  session_id uuid references public.personal_advisor_sessions(id) on delete set null,
  idempotency_key text not null unique,
  title text not null check (length(title) between 1 and 80),
  category text not null,
  language text not null check (language in ('fr','en','es','de','pt')),
  content jsonb not null,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null
);
create index personal_advisor_comparisons_profile_idx on public.personal_advisor_comparisons (profile_id, created_at desc);

alter table public.personal_advisor_preferences enable row level security;
alter table public.personal_advisor_sessions enable row level security;
alter table public.personal_advisor_comparisons enable row level security;
