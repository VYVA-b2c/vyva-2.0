-- Apply atomically. Forward-only audit: no backfill or updates to user records.
create schema if not exists private_account_audit;
revoke all on schema private_account_audit from public;

create table if not exists private_account_audit.account_changes (
  id bigint generated always as identity primary key,
  account_id text not null,
  operation text not null check (operation in ('INSERT','UPDATE','DELETE')),
  occurred_at timestamptz not null default clock_timestamp(),
  changed_fields text[] not null,
  before_values jsonb not null,
  after_values jsonb not null,
  actor_kind text not null,
  actor_id text,
  auth_method text,
  request_id text,
  source text not null,
  route text,
  http_method text,
  job text,
  database_user text not null,
  application_name text,
  database_client_addr inet,
  transaction_id bigint not null
);
alter table private_account_audit.account_changes enable row level security;
revoke all on all tables in schema private_account_audit from public;
revoke all on all sequences in schema private_account_audit from public;
create index if not exists account_changes_account_id_idx
  on private_account_audit.account_changes(account_id, id desc);

create or replace function private_account_audit.capture_account_change()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  old_row jsonb := case when TG_OP = 'INSERT' then '{}'::jsonb else to_jsonb(OLD) end;
  new_row jsonb := case when TG_OP = 'DELETE' then '{}'::jsonb else to_jsonb(NEW) end;
  before_data jsonb := '{}'::jsonb;
  after_data jsonb := '{}'::jsonb;
  changed text[] := array[]::text[];
  field text;
  context jsonb := '{}'::jsonb;
  -- Unknown future columns are redacted by default, not accidentally exposed.
  readable_fields text[] := array['id','email','phone_number','created_at',
    'last_seen_at','active_profile_id','onboarding_intent','reset_token_expires_at'];
begin
  if TG_OP = 'UPDATE' and old_row = new_row then return null; end if;
  for field in select key from (select jsonb_object_keys(old_row || new_row) as key) keys order by key loop
    if TG_OP <> 'UPDATE' or (old_row->field) is distinct from (new_row->field) then
      changed := array_append(changed, field);
      if old_row ? field then
        before_data := before_data || jsonb_build_object(field,
          case when field = any(readable_fields) then old_row->field else to_jsonb('[REDACTED]'::text) end);
      end if;
      if new_row ? field then
        after_data := after_data || jsonb_build_object(field,
          case when field = any(readable_fields) then new_row->field else to_jsonb('[REDACTED]'::text) end);
      end if;
    end if;
  end loop;
  begin
    context := coalesce(nullif(current_setting('vyva.account_audit_context', true), '')::jsonb, '{}'::jsonb);
  exception when invalid_text_representation then
    context := '{}'::jsonb;
  end;
  insert into private_account_audit.account_changes (
    account_id, operation, changed_fields, before_values, after_values,
    actor_kind, actor_id, auth_method, request_id, source, route, http_method, job,
    database_user, application_name, database_client_addr, transaction_id
  ) values (
    coalesce(new_row->>'id',old_row->>'id'), TG_OP, changed, before_data, after_data,
    coalesce(context->>'actor_kind','database_session_unattributed'),
    context->>'actor_id', context->>'auth_method', context->>'request_id',
    coalesce(context->>'source','database_session'), context->>'route',
    context->>'http_method', context->>'job', session_user,
    current_setting('application_name',true), inet_client_addr(), txid_current()
  );
  return null;
end;
$$;
revoke all on function private_account_audit.capture_account_change() from public;

drop trigger if exists account_change_audit on public.users;
create trigger account_change_audit after insert or update or delete on public.users
  for each row execute function private_account_audit.capture_account_change();

create or replace function private_account_audit.reject_history_mutation()
returns trigger language plpgsql set search_path = '' as $$
begin
  raise exception 'Account audit history is append-only';
end;
$$;
revoke all on function private_account_audit.reject_history_mutation() from public;
drop trigger if exists account_audit_history_immutable on private_account_audit.account_changes;
create trigger account_audit_history_immutable before update or delete on private_account_audit.account_changes
  for each row execute function private_account_audit.reject_history_mutation();
drop trigger if exists account_audit_history_no_truncate on private_account_audit.account_changes;
create trigger account_audit_history_no_truncate before truncate on private_account_audit.account_changes
  for each statement execute function private_account_audit.reject_history_mutation();

-- Supabase API roles may inherit default grants even on a newly created schema.
do $$
declare role_name text;
begin
  foreach role_name in array array['anon','authenticated','service_role'] loop
    if exists (select 1 from pg_roles where rolname = role_name) then
      execute format('revoke all on schema private_account_audit from %I',role_name);
      execute format('revoke all on all tables in schema private_account_audit from %I',role_name);
      execute format('revoke all on all sequences in schema private_account_audit from %I',role_name);
      execute format('revoke all on all functions in schema private_account_audit from %I',role_name);
    end if;
  end loop;
end;
$$;
