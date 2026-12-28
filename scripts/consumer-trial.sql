-- Apply separately with the runtime role as owner. Never purge on STOP or rescheduling.
create schema if not exists vyva_private;
create table if not exists vyva_private.consumer_trial (
  subject text primary key,
  ends_at timestamptz not null default (clock_timestamp() + interval '168 hours'),
  messages integer not null default 0 check (messages between 0 and 50),
  seconds integer not null default 0 check (seconds between 0 and 600),
  claims jsonb not null default '{}'
);
revoke all on vyva_private.consumer_trial from public;

-- Med usage counters only. consumer_trial owns the common deadline. Keep usage on STOP and schedule replacement.
create table if not exists vyva_private.med_trial (
  subject text primary key,
  zone text not null,
  ends_at timestamptz not null default (clock_timestamp() + interval '168 hours'),
  reminders integer not null default 0 check (reminders between 0 and 28),
  days jsonb not null default '{}',
  slots jsonb not null default '{}'
);
create table if not exists vyva_private.med_delivery (
  ticket uuid primary key,
  subject text not null,
  sender text not null,
  account text not null,
  kind text not null,
  receipt text unique,
  state text not null,
  error_code bigint,
  changed_at timestamptz not null default clock_timestamp()
);
-- Also upgrade installations provisioned before trial notices.
alter table vyva_private.med_delivery
  drop constraint if exists med_delivery_kind_check,
  add constraint med_delivery_kind_check check (kind in ('schedule','reminder','ending','ended'));
create index if not exists med_pending_delivery on vyva_private.med_delivery(changed_at)
  where state in ('reserved','accepted','sent');
revoke all on vyva_private.med_trial, vyva_private.med_delivery from public;
