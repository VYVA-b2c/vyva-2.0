-- Story recall (role_responses v3): explicit non-answers ("nothing", "I don't know", ...) score 0
-- instead of being held. Every other behaviour is unchanged; verified against all 6,494
-- authored scoring cases in bc_editorial.voice_practice_scoring_cases. Speech is never stored,
-- so held answers cannot be reviewed; only genuinely ambiguous answers should be held.
create or replace function bc_editorial.score_story_roles(item uuid, responses jsonb) returns integer language plpgsql stable set search_path to 'pg_catalog' as $f$
declare bank jsonb; d jsonb; val jsonb; norm text; pts int:=0;
  non_answers constant text[] := array['nothing','i don t know','don t know','no idea','not sure','i forgot','forgot','i can t remember',
    'nada','no sé','no se','no lo sé','no lo se','ni idea','no me acuerdo','lo olvidé','lo olvide',
    'rien','je ne sais pas','aucune idée','aucune idee','j ai oublié','j ai oublie',
    'nichts','ich weiß nicht','ich weiss nicht','keine ahnung','vergessen','ich habe es vergessen',
    'não sei','nao sei','não me lembro','nao me lembro','esqueci','não faço ideia','nao faco ideia'];
begin
 select answer_key->'details' into strict bank from bc_editorial.voice_practice_items where id=item and scorer_key='role_responses' and scorer_version=3;
 if jsonb_typeof(responses) is distinct from 'object' or (select count(*) from jsonb_object_keys(responses))<>jsonb_array_length(bank) then return null;end if;
 for d in select value from jsonb_array_elements(bank) loop
 if not responses ? (d->>'id') then return null;end if;
 val:=responses->(d->>'id');if val='null'::jsonb then continue;end if;
 if jsonb_typeof(val)<>'string' then return null;end if;
 norm:=trim(regexp_replace(lower(normalize(val#>>'{}')),'[^[:alnum:]]+',' ','g'));
 if norm='' then return null;end if;
 if exists(select from jsonb_array_elements_text(d->'variants') v where norm=trim(regexp_replace(lower(normalize(v)),'[^[:alnum:]]+',' ','g'))) then pts:=pts+1;
 elsif norm = any(select trim(regexp_replace(lower(normalize(x)),'[^[:alnum:]]+',' ','g')) from unnest(non_answers) x) then continue;
 elsif not exists(select from jsonb_array_elements(bank) other cross join lateral jsonb_array_elements_text(other->'variants') v where norm=trim(regexp_replace(lower(normalize(v)),'[^[:alnum:]]+',' ','g'))) then return null;end if;
 end loop;return pts;end $f$;
drop function if exists bc_editorial.score_story_roles_candidate(uuid, jsonb);
