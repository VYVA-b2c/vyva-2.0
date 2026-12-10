-- 0138 — release the owner-approved English Spoken Riddles bank.
--
-- Scope is deliberately English only. The English source set has 232 unique
-- items, five confirmed difficulty levels, complete prompts and accepted
-- answers. The translated source sets remain untouched because their
-- difficulty_confirmed flags are still false.
--
-- This migration creates editorial runtime rows, reviewed active pointers and
-- activates the registered activity. It does not add a program slot or member
-- enrollment; zero active enrollments reference Spoken Riddles at the time of
-- review, so release to a member remains an explicit programme decision.

do $$
declare invalid int;
begin
  select count(*) into invalid
    from bc_editorial.riddle_bank_items
   where locale = 'en-GB'
     and (version is distinct from '2026-12-03.1'
       or review_status not in ('Needs UK native review', 'approved')
       or difficulty_confirmed is distinct from true
       or level not between 1 and 5
       or prompt is null or btrim(prompt) = ''
       or primary_answer is null or btrim(primary_answer) = ''
       or accepted_answers is null or cardinality(accepted_answers) = 0
       or not (primary_answer = any(accepted_answers)));

  if (select count(*) from bc_editorial.riddle_bank_items where locale = 'en-GB') <> 232
     or invalid <> 0 then
    raise exception '0138: English riddle source changed; expected 232 approved-ready rows, found % invalid', invalid;
  end if;

  if exists (
    select 1 from bc_editorial.riddle_bank_items
     where locale <> 'en-GB' and difficulty_confirmed
  ) then
    raise exception '0138: a translated riddle set now claims confirmed difficulty; release it in its own reviewed migration';
  end if;
end $$;

update bc_editorial.riddle_bank_items
   set review_status = 'approved'
 where locale = 'en-GB'
   and version = '2026-12-03.1'
   and review_status = 'Needs UK native review'
   and difficulty_confirmed;

insert into bc_editorial.voice_practice_seeds
  (version, seed_code, source_tier, category, subtype, source_locale,
   workbook_id, sheet_gid, source_row, source_cells)
select '2026-12-10.1-riddles-en-reviewed', 'spoken_riddles', null,
       'Logic', 'Spoken Riddles', 'en-GB', min(workbook_id), min(sheet_gid), null,
       jsonb_build_object(
         'source_version', '2026-12-03.1',
         'source_items', 232,
         'review_status', 'approved',
         'approval_source', 'owner confirmation 2026-12-10'
       )
  from bc_editorial.riddle_bank_items
 where locale = 'en-GB'
on conflict (version, seed_code) do nothing;

-- The original constraint predates Spoken Riddles. Extend the accepted-phrase
-- family without weakening any of its answer-key requirements.
alter table bc_editorial.voice_practice_items
  drop constraint voice_practice_items_check;

alter table bc_editorial.voice_practice_items
  add constraint voice_practice_items_check check (
    (activity_key = 'reverse_digits' and scorer_key = 'ordered_tokens' and max_points = 1
      and answer_key ? 'sequence' and jsonb_typeof(answer_key->'sequence') = 'array')
    or
    (activity_key = 'immediate_story_recall' and answer_key ? 'details'
      and jsonb_array_length(answer_key->'details') = max_points
      and ((scorer_key = 'distinct_details' and max_points = 2)
        or (scorer_key = 'role_responses' and scorer_version = 3 and max_points between 1 and 3)))
    or
    (activity_key = any(array['opposites','word_order','odd_one_out','instruction_follow','spoken_riddles'])
      and scorer_key = 'accepted_phrase' and scorer_version = 2 and max_points = 1
      and jsonb_typeof(answer_key->'accept') = 'array'
      and jsonb_array_length(answer_key->'accept') >= 1
      and jsonb_typeof(answer_key->'primary') = 'string'
      and (answer_key->'accept') ? (answer_key->>'primary')
      and (not (answer_key ? 'reject') or jsonb_typeof(answer_key->'reject') = 'array')
      and (activity_key <> 'instruction_follow' or jsonb_array_length(answer_key->'reject') >= 1))
    or
    (activity_key = 'target_count' and scorer_key = 'spoken_count' and scorer_version = 2
      and max_points = 1 and jsonb_typeof(answer_key->'count') = 'number')
  );

with source as (
  select r.*,
         row_number() over (order by r.source_row, r.item_id)::int as release_variant,
         md5(concat_ws('|', 'spoken-riddles-editorial', r.locale, r.item_id,
                            '2026-12-10.1-riddles-en-reviewed'))::uuid as editorial_id
    from bc_editorial.riddle_bank_items r
   where r.locale = 'en-GB' and r.version = '2026-12-03.1' and r.review_status = 'approved'
)
insert into bc_editorial.voice_practice_items
  (id, version, seed_code, locale, activity_key, delivery_mode, engine_level,
   prompt, scorer_key, scorer_version, max_points, answer_key, review_status,
   sheet_gid, source_row, variant, derives_from_source_id)
select editorial_id, '2026-12-10.1-riddles-en-reviewed', 'spoken_riddles', locale,
       'spoken_riddles', 'voice', level, prompt, 'accepted_phrase', 2, 1,
       jsonb_build_object('primary', primary_answer, 'accept', to_jsonb(accepted_answers)),
       'editorial_prototype', sheet_gid, source_row, release_variant, item_id
  from source
on conflict (id) do nothing;

-- Unknown riddle answers must be deterministically wrong, not held for a
-- manual review that cannot happen because raw answers are never stored.
create or replace function bc_editorial.voice_rehearsal_score(item uuid, transcript text)
returns integer
language plpgsql stable
set search_path = pg_catalog
as $$
declare i bc_editorial.voice_practice_items; t text; points int; merged text;
begin
  select * into strict i from bc_editorial.voice_practice_items where id=item;
  if i.scorer_version=3 and i.scorer_key='role_responses' then
    begin return bc_editorial.score_story_roles(item,transcript::jsonb);exception when invalid_text_representation then return null;end;end if;
  if i.scorer_version=1 then return bc_editorial.voice_rehearsal_score_v1(item,transcript);end if;
  if i.scorer_version<>2 then raise exception 'Unsupported scoring version'; end if;

  if i.scorer_key='spoken_count' then return bc_editorial.score_spoken_count(item,transcript); end if;
  if i.scorer_key='accepted_phrase' then
    points := bc_editorial.score_accepted_phrase(item,transcript);
    if i.activity_key = 'spoken_riddles' then return coalesce(points, 0); end if;
    return points;
  end if;

  t:=trim(regexp_replace(lower(normalize(transcript)),'[^[:alnum:]]+',' ','g'));
  if t is null or t='' then return null;end if;
  if i.scorer_key='ordered_tokens' then
    select case when bool_and(mapped ~ '^[0-9]+$') then string_agg(mapped,'' order by n) end into merged from (select n,coalesce(i.answer_key->'spoken_tokens'->>w,w) mapped from unnest(string_to_array(t,' ')) with ordinality u(w,n)) z;
    return (merged=(select string_agg(v,'' order by n) from jsonb_array_elements_text(i.answer_key->'sequence') with ordinality d(v,n)))::int;
  end if;
  if i.scorer_key<>'distinct_details' then
    raise exception 'Unsupported scorer % at version %', i.scorer_key, i.scorer_version;
  end if;
  select count(*) into points from jsonb_array_elements(i.answer_key->'details') d where exists(select from jsonb_array_elements_text(d->'variants') v where strpos(' '||t||' ',' '||trim(regexp_replace(lower(normalize(v)),'[^[:alnum:]]+',' ','g'))||' ')>0);
  if points>0 and t ~ '(^| )(not|no|never|instead|nicht|kein[a-z]*|nein|pas|non|sans|sin|não|sem|aber|but|mais|pero|mas)( |$)' then return null;end if;
  return points;
end $$;

do $$
begin
  if exists (
    select 1
      from public.bc_programs p
      join public.bc_member_programs mp on mp.program_key = p.key
     cross join lateral jsonb_array_elements(p.slots) slot
     where p.is_active and mp.state = 'active'
       and slot->>'activityKey' = 'spoken_riddles'
  ) then
    raise exception '0138: an active enrollment already references Spoken Riddles; release must remain controlled';
  end if;
end $$;

update public.bc_activities
   set scoring_type = 'accepted_phrase', is_active = true
 where key = 'spoken_riddles'
   and scoring_type in ('accepted_answers', 'accepted_phrase')
   and is_active = false;

insert into public.bc_content_items
  (activity_key, level, language, payload, is_active, content_version,
   reviewed_at, reviewed_by)
select 'spoken_riddles', i.engine_level, 'en',
       jsonb_build_object('editorial_item_id', i.id), true, i.version,
       now(), 'owner_approval_2026-12-10'
  from bc_editorial.voice_practice_items i
 where i.activity_key = 'spoken_riddles'
   and i.locale = 'en-GB'
   and i.version = '2026-12-10.1-riddles-en-reviewed'
   and not exists (
     select 1 from public.bc_content_items c
      where c.payload->>'editorial_item_id' = i.id::text
   );

do $$
declare editorial_rows int; invalid_editorial int; runtime_rows int; correct_rows int; wrong_rows int; drift_rows int;
begin
  select count(*) into editorial_rows
    from bc_editorial.voice_practice_items
   where activity_key='spoken_riddles' and locale='en-GB'
     and version='2026-12-10.1-riddles-en-reviewed'
     and scorer_key='accepted_phrase' and scorer_version=2 and max_points=1
     and engine_level between 1 and 5;

  with expected as (
    select r.*,
           row_number() over (order by r.source_row, r.item_id)::int as release_variant,
           md5(concat_ws('|', 'spoken-riddles-editorial', r.locale, r.item_id,
                              '2026-12-10.1-riddles-en-reviewed'))::uuid as editorial_id
      from bc_editorial.riddle_bank_items r
     where r.locale='en-GB' and r.version='2026-12-03.1' and r.review_status='approved'
  )
  select count(*) into invalid_editorial
    from expected e
    left join bc_editorial.voice_practice_items i on i.id=e.editorial_id
   where i.id is null
      or i.locale is distinct from e.locale
      or i.activity_key is distinct from 'spoken_riddles'
      or i.engine_level is distinct from e.level
      or i.prompt is distinct from e.prompt
      or i.answer_key is distinct from jsonb_build_object('primary',e.primary_answer,'accept',to_jsonb(e.accepted_answers))
      or i.variant is distinct from e.release_variant
      or i.derives_from_source_id is distinct from e.item_id
      or i.content_hash is null
      or i.item_family_id is null;

  select count(*) into runtime_rows
    from public.bc_content_items c
    join bc_editorial.voice_practice_items i on i.id::text=c.payload->>'editorial_item_id'
   where c.activity_key='spoken_riddles' and c.is_active and c.reviewed_at is not null
     and c.reviewed_by='owner_approval_2026-12-10'
     and c.level=i.engine_level and c.language='en' and c.content_version=i.version;

  select count(*) filter (where bc_editorial.voice_rehearsal_score(id,answer_key->>'primary')=1),
         count(*) filter (where bc_editorial.voice_rehearsal_score(id,'__vyva_unrecognised_answer__')=0)
    into correct_rows, wrong_rows
    from bc_editorial.voice_practice_items
   where activity_key='spoken_riddles' and version='2026-12-10.1-riddles-en-reviewed';

  select count(*) into drift_rows from public.bc_content_drift where activity_key='spoken_riddles';

  if editorial_rows<>232 or invalid_editorial<>0 or runtime_rows<>232 or correct_rows<>232 or wrong_rows<>232
     or drift_rows<>0
     or not exists (
       select 1 from bc_editorial.voice_practice_seeds
        where version='2026-12-10.1-riddles-en-reviewed' and seed_code='spoken_riddles'
          and source_locale='en-GB' and source_cells->>'review_status'='approved'
     )
     or not exists (select 1 from public.bc_activities where key='spoken_riddles' and is_active and scoring_type='accepted_phrase') then
    raise exception
      '0138: Spoken Riddles release verification failed (editorial %, invalid %, runtime %, correct %, wrong %, drift %)',
      editorial_rows, invalid_editorial, runtime_rows, correct_rows, wrong_rows, drift_rows;
  end if;
end $$;
