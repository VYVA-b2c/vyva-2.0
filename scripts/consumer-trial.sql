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
