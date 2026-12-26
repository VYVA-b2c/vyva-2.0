-- Which modules a person chose in onboarding or settings. A choice never grants
-- a paid feature or any consent.
create table if not exists public.profile_modules (
  profile_id text not null references public.profiles(id) on delete cascade,
  module_key text not null check (module_key ~ '^[a-z_]{3,40}$'),
  selected boolean not null,
  -- Set once the Life Book was opened, so turning it off also reaches VYVA OS.
  opened_at timestamptz,
  updated_at timestamptz not null default now(),
  primary key (profile_id, module_key)
);
alter table public.profile_modules enable row level security;
revoke all on public.profile_modules from public, anon, authenticated;
