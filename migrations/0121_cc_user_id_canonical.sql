-- The assessment tables were created with user_id uuid and no foreign key.
-- The canonical identity is public.profiles(id), TEXT. These three survive the
-- phase 1 schema collapse, so they are the only ones worth converting now.

do $$
declare target text;
  targets text[] := array['cc_program_enrollments', 'cc_sessions', 'cc_user_consents'];
begin
  foreach target in array targets loop
    if to_regclass('public.' || target) is null then
      raise notice 'skipping %: not present', target;
      continue;
    end if;

    if exists (
      select 1 from information_schema.columns
       where table_schema = 'public' and table_name = target
         and column_name = 'user_id' and data_type = 'uuid'
    ) then
      execute format(
        'alter table public.%I alter column user_id type text using user_id::text',
        target);
    end if;

    if not exists (
      select 1 from information_schema.table_constraints tc
        join information_schema.key_column_usage k
          on k.constraint_name = tc.constraint_name and k.table_schema = tc.table_schema
       where tc.table_schema = 'public' and tc.table_name = target
         and tc.constraint_type = 'FOREIGN KEY' and k.column_name = 'user_id'
    ) then
      execute format(
        'alter table public.%I add constraint %I foreign key (user_id)
           references public.profiles(id) on delete cascade',
        target, target || '_user_id_profiles_fkey');
    end if;
  end loop;
end
$$;
