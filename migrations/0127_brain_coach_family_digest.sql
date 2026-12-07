-- Weekly family digest for Brain Coach voice practice. Additive. Development first.
create table if not exists public.bc_family_digest_optouts (
  user_id    text not null references public.profiles(id) on delete cascade,
  profile_id text not null references public.profiles(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (user_id, profile_id)
);
create table if not exists public.bc_family_digest_sends (
  user_id    text not null references public.profiles(id) on delete cascade,
  profile_id text not null references public.profiles(id) on delete cascade,
  week_start date not null,
  status     text not null default 'claimed' check (status in ('claimed','sent','failed','skipped')),
  detail     text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (user_id, profile_id, week_start)
);
alter table public.bc_family_digest_optouts enable row level security;
alter table public.bc_family_digest_sends enable row level security;
