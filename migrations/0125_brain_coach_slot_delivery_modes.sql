-- Per-slot delivery modes for Brain Coach programs.
-- Hybrid is a session preference; each served slot persists its actual mode.
begin;

alter table public.bc_activities
  add column if not exists screen_capable boolean not null default true;

alter table public.bc_sessions
  drop constraint if exists bc_sessions_mode_check;
alter table public.bc_sessions
  add constraint bc_sessions_mode_check check (mode in ('screen','voice','hybrid'));

alter table public.bc_session_steps
  add column if not exists delivery_mode text;
update public.bc_session_steps st
   set delivery_mode = case when s.mode = 'voice' then 'voice' else 'screen' end
  from public.bc_sessions s
 where s.id = st.session_id
   and st.delivery_mode is null;
alter table public.bc_session_steps
  alter column delivery_mode set default 'screen';
alter table public.bc_session_steps
  alter column delivery_mode set not null;
alter table public.bc_session_steps
  drop constraint if exists bc_session_steps_delivery_mode_check;
alter table public.bc_session_steps
  add constraint bc_session_steps_delivery_mode_check check (delivery_mode in ('screen','voice'));

commit;
