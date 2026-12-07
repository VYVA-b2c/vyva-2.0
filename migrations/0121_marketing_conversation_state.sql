create table if not exists public.marketing_conversation_state (
  conversation_key text primary key,
  last_read_inbound_id uuid,
  updated_at timestamptz not null default now(),
  updated_by text
);

create index if not exists marketing_conversation_state_updated_idx
  on public.marketing_conversation_state(updated_at desc);
alter table public.marketing_conversation_state enable row level security;
revoke all on table public.marketing_conversation_state from anon, authenticated;
