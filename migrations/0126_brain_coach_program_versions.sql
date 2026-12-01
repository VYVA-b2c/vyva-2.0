-- Version the executable programme contract and record the version chosen
-- at enrolment and used by every session. Existing pilot rows start at v1.0.0.
alter table public.bc_programs
  add column version text not null default '1.0.0'
  check (btrim(version) <> '');

alter table public.bc_member_programs
  add column program_version text not null default '1.0.0'
  check (btrim(program_version) <> '');

alter table public.bc_sessions
  add column program_version text not null default '1.0.0'
  check (btrim(program_version) <> '');
