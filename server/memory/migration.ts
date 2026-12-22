export const migration = `-- Dedicated private database. The application role is the owner, never a browser role.
create schema if not exists shared_memory;
revoke all on schema shared_memory from public;
create table if not exists shared_memory.people (
  id uuid primary key,
  state jsonb not null,
  due_at timestamptz,
  changed_at timestamptz not null default now()
);
create index if not exists people_due on shared_memory.people(due_at) where due_at is not null;
create table if not exists shared_memory.links (
  tenant text not null, profile text not null,
  person uuid not null references shared_memory.people(id),
  owner_account text, alias uuid unique not null,
  verified_by text not null, verified_at timestamptz not null default now(),
  expires_at timestamptz, revoked_at timestamptz,
  export_ok boolean not null default false, import_ok boolean not null default false,
  primary key (tenant,profile), unique(person, tenant)
);
create table if not exists shared_memory.audit (
  seq bigint generated always as identity primary key,
  person uuid references shared_memory.people(id),
  operation text not null, decision text not null, agent text not null,
  revision integer, at timestamptz not null default now()
);
create table if not exists shared_memory.sessions (
  id uuid primary key, person uuid not null references shared_memory.people(id),
  tenant text not null, channel text not null, actor text not null, role text not null,
  method text not null, expires_at timestamptz not null, revoked_at timestamptz
);
revoke all on all tables in schema shared_memory from public;

`;
