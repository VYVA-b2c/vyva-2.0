-- 0140 — add the shared numeric scorer required by Number Sequences and
-- Remaining-Item Arithmetic. This changes no activity, content or program
-- state; release remains a separate reviewed migration.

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
    or
    (activity_key = any(array['number_sequence','remaining_items'])
      and scorer_key = 'numeric_match' and scorer_version = 2 and max_points = 1
      and jsonb_typeof(answer_key->'number') = 'number'
      and (answer_key->>'number')::integer between 0 and 1000)
  );

create or replace function bc_editorial.score_numeric_match_key(
  answer_key jsonb,
  item_locale text,
  raw_answer text
)
returns integer
language plpgsql immutable
set search_path = pg_catalog
as $$
declare
  normalised text;
  said integer[];
  expected integer;
begin
  normalised := bc_editorial.norm_text(raw_answer);
  if normalised is null or bc_editorial.has_negation(normalised) then return null; end if;

  if normalised ~ '^[0-9]{1,4}$' then
    said := array[normalised::integer];
  else
    select array_agg(distinct n) into said
      from (
        select bc_editorial.spoken_number(token, item_locale) n
          from unnest(string_to_array(normalised, ' ')) token
      ) parsed
     where n is not null;
  end if;

  if said is null or array_length(said, 1) <> 1 then return null; end if;

  expected := (answer_key->>'number')::integer;
  if expected is null then
    raise exception 'numeric_match key carries no number';
  end if;
  return (said[1] = expected)::integer;
end $$;

create or replace function bc_editorial.score_numeric_match(item uuid, raw_answer text)
returns integer
language sql stable
set search_path = pg_catalog
as $$
  select bc_editorial.score_numeric_match_key(i.answer_key, i.locale, raw_answer)
    from bc_editorial.voice_practice_items i
   where i.id = item
$$;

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
  if i.scorer_key='numeric_match' then return bc_editorial.score_numeric_match(item,transcript); end if;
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
  if bc_editorial.score_numeric_match_key('{"number":7}'::jsonb, 'en-GB', '7') is distinct from 1
     or bc_editorial.score_numeric_match_key('{"number":7}'::jsonb, 'en-GB', 'seven') is distinct from 1
     or bc_editorial.score_numeric_match_key('{"number":7}'::jsonb, 'en-GB', '8') is distinct from 0
     or bc_editorial.score_numeric_match_key('{"number":7}'::jsonb, 'en-GB', 'seven or eight') is not null
     or bc_editorial.score_numeric_match_key('{"number":7}'::jsonb, 'en-GB', '') is not null then
    raise exception '0140: numeric scorer self-test failed';
  end if;
end $$;
