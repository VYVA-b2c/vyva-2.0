-- Server-only bindings and paid-period grants. No public client writes.
create table public.vyva_package_webhook_config (
 id text primary key check(id='vyva_packages'),
 endpoint_id text not null unique,
 encrypted_secret text not null,
 created_at timestamptz not null default now()
);
alter table public.vyva_package_webhook_config enable row level security;
revoke all on public.vyva_package_webhook_config from anon,authenticated;
create table public.vyva_package_checkouts (
 id uuid primary key,
 account_id text not null,
 profile_id text not null references public.profiles(id),
 plan_id text not null check (plan_id in ('essential','plus','premium')),
 session_id text unique,
 subscription_id text unique,
 status text not null default 'pending' check(status in ('pending','expired','paid')),
 expires_at timestamptz not null,
 created_at timestamptz not null default now()
);
create index vyva_package_checkouts_profile_idx on public.vyva_package_checkouts(profile_id,created_at desc);
create table public.vyva_package_periods (
 id uuid primary key default gen_random_uuid(),
 profile_id text not null references public.profiles(id),
 subscription_id text not null,
 period_start timestamptz not null,
 period_end timestamptz not null check(period_end>period_start),
 plan_id text not null check(plan_id in ('essential','plus','premium')),
 allowance_minutes integer not null check (
   (plan_id='essential' and allowance_minutes=60) or
   (plan_id='plus' and allowance_minutes=150) or
   (plan_id='premium' and allowance_minutes=300)),
 invoice_id text not null,
 created_at timestamptz not null default now(),
 unique(subscription_id,period_start)
);
create index vyva_package_periods_profile_idx on public.vyva_package_periods(profile_id,period_start desc);
alter table public.vyva_package_checkouts enable row level security;
alter table public.vyva_package_periods enable row level security;
revoke all on public.vyva_package_checkouts,public.vyva_package_periods from anon,authenticated;

