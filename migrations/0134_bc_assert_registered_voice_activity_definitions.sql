-- 0134 — fail closed on a conflicting definition for the two registered
-- voice activities.
--
-- THE HOLE IN 0133, found in review
--
-- `0133` inserts `instruction_follow` and `odd_one_out` with
-- `on conflict (key) do nothing`, which is the right no-overwrite behaviour,
-- and then verifies three things: that 2 rows exist, that neither is active,
-- and that the declared `scoring_type` agrees with the editorial scorer.
--
-- Those three are not enough. If a row for either key already exists, the
-- insert is skipped silently — and a pre-existing row could be inactive, carry
-- a matching `scoring_type`, and still differ in `area`, `category`,
-- `mechanic`, `needs_screen`, `supports_screen`, `voice_capable`,
-- `response_fields` or `baseline_relevant`. All three of 0133's assertions
-- would pass and the migration would report success over a definition it did
-- not write.
--
-- `area` makes that more than cosmetic: `slotFiller` routes on it and level
-- ladders key off it, so a stored `area` of `memory` instead of `focus` would
-- put Instruction Following in the wrong slot pool the moment it is activated.
--
-- WHY A SEPARATE MIGRATION RATHER THAN A FIX TO 0133
--
-- 0133 is already applied. Editing an applied migration leaves the file
-- disagreeing with what the database recorded, so the rule here is to write a
-- new one. This also behaves correctly in both orders: on a fresh database
-- 0133 inserts cleanly and this verifies; on a database that already held
-- conflicting rows, 0133's insert is skipped and this raises.
--
-- It changes nothing. It is an assertion, it is idempotent, and it needs no
-- rollback — there is nothing to undo. Re-running it is the point.
--
-- NULL-SAFE ON PURPOSE
--
-- `category` is nullable and `response_fields` is jsonb, so every comparison
-- uses `is distinct from` rather than `<>`. With `<>`, a stored NULL would
-- compare as unknown, the row would not appear in the mismatch set, and the
-- check would fail open in exactly the way it is meant to prevent.

do $$
declare
  diffs text;
  missing int;
begin
  -- Both keys must be present. 0133 is what inserts them; this only asserts.
  select count(*) into missing
    from (values ('instruction_follow'), ('odd_one_out')) as want(key)
   where not exists (select 1 from public.bc_activities a where a.key = want.key);

  if missing <> 0 then
    raise exception
      '0134: % of the two voice activities are not registered. Apply 0133 first.', missing;
  end if;

  -- Field-by-field against the complete expected definition. Anything that
  -- differs is named, so the failure says what is wrong rather than only that
  -- something is.
  with expected(key, name, area, category, mechanic,
                needs_screen, supports_screen, voice_capable,
                scoring_type, response_fields, baseline_relevant, is_active) as (
    values
      ('instruction_follow', 'Instruction Following', 'focus',    'focus',
       'voice_instruction_follow', false, false, true, 'accepted_phrase',
       '[]'::jsonb, false, false),
      ('odd_one_out',        'Odd One Out',           'thinking', 'logic',
       'voice_odd_one_out',        false, false, true, 'accepted_phrase',
       '[]'::jsonb, false, false)
  )
  select string_agg(line, '; ' order by line) into diffs
  from (
    select e.key || '.' || f.field
             || ' is ' || coalesce(f.actual, 'null')
             || ', expected ' || coalesce(f.wanted, 'null') as line
    from expected e
    join public.bc_activities a on a.key = e.key
    cross join lateral (
      values
        ('name',              a.name,                       e.name),
        ('area',              a.area,                       e.area),
        ('category',          a.category,                   e.category),
        ('mechanic',          a.mechanic,                   e.mechanic),
        ('needs_screen',      a.needs_screen::text,         e.needs_screen::text),
        ('supports_screen',   a.supports_screen::text,      e.supports_screen::text),
        ('voice_capable',     a.voice_capable::text,        e.voice_capable::text),
        ('scoring_type',      a.scoring_type,               e.scoring_type),
        ('response_fields',   a.response_fields::text,      e.response_fields::text),
        ('baseline_relevant', a.baseline_relevant::text,    e.baseline_relevant::text),
        ('is_active',         a.is_active::text,            e.is_active::text)
    ) as f(field, actual, wanted)
    where f.actual is distinct from f.wanted
  ) as mismatches;

  if diffs is not null then
    raise exception
      '0134: stored definition conflicts with the expected one — %. '
      'A pre-existing row was left in place by 0133''s ON CONFLICT DO NOTHING. '
      'Reconcile it deliberately; this migration will not overwrite it.', diffs;
  end if;

  -- The scorer contract, re-asserted here so this migration stands alone as
  -- the complete statement of the contract rather than depending on 0133.
  select string_agg(distinct a.key || ' declares ' || a.scoring_type
                      || ' but editorial uses ' || v.scorer_key, '; ')
    into diffs
    from public.bc_activities a
    join bc_editorial.voice_practice_items v on v.activity_key = a.key
   where a.key in ('instruction_follow', 'odd_one_out')
     and v.scorer_key is distinct from a.scoring_type;

  if diffs is not null then
    raise exception '0134: scorer contract disagreement — %.', diffs;
  end if;

  raise notice
    '0134: both voice activity definitions match the expected contract, '
    'inactive, with scoring_type agreeing with their editorial scorer.';
end $$;
