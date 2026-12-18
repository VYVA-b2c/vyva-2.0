-- Recognise the editorial answer inside an affirmative, natural response.
-- Words outside the answer must be grammatical framing or question context.
-- This preserves role-specific answer keys, negation and competing answers.
begin;

create or replace function bc_editorial.score_story_roles(item uuid, responses jsonb)
returns integer language plpgsql stable set search_path to 'pg_catalog' as $f$
declare
  bank jsonb;
  item_locale text;
  detail jsonb;
  val jsonb;
  norm text;
  question_words text[];
  framing text[];
  blocked text[];
  pts int := 0;
  non_answers constant text[] := array[
    'nothing','i don t know','don t know','no idea','not sure','i forgot','forgot','i can t remember',
    'nada','no sé','no se','no lo sé','no lo se','ni idea','no me acuerdo','lo olvidé','lo olvide',
    'rien','je ne sais pas','aucune idée','aucune idee','j ai oublié','j ai oublie',
    'nichts','ich weiß nicht','ich weiss nicht','keine ahnung','vergessen','ich habe es vergessen',
    'não sei','nao sei','não me lembro','nao me lembro','esqueci','não faço ideia','nao faco ideia'
  ];
begin
  select answer_key->'details', split_part(locale,'-',1) into strict bank, item_locale
    from bc_editorial.voice_practice_items
    where id=item and scorer_key='role_responses' and scorer_version=3;

  if jsonb_typeof(responses) is distinct from 'object'
    or (select count(*) from jsonb_object_keys(responses)) <> jsonb_array_length(bank)
  then return null; end if;

  -- The answer itself can contain any approved wording. These lists apply
  -- only to the extra words around it, and do not add new answer synonyms.
  case item_locale
    when 'en' then
      framing := string_to_array('a an the his her its their my your our some one he she it they i we you s m was were is are be been being have has had did does do that this those these there here at in on to from for of by with beside near next under over behind between around inside outside after before because as then just actually well um uh yes yeah okay ok recall remember think believe said answer', ' ');
      blocked := string_to_array('not no never neither nor or either instead but and rather except without', ' ');
    when 'de' then
      framing := string_to_array('der die das den dem des ein eine einen einem einer eines sein seine seinen seinem seiner ihr ihre ihren ihrem ihrer mein meine er sie es ich wir du man war waren ist sind sei gewesen hatte hat haben wurde wurden werden da dort hier am an auf aus bei bis für im in ins mit neben nach vor hinter unter über zwischen zu zum zur von vom dass weil dann also ja genau äh hm glaube denke erinnere', ' ');
      blocked := string_to_array('nicht nein nie niemals kein keine keinen keinem keiner keines weder noch oder entweder aber sondern und ohne statt', ' ');
    when 'es' then
      framing := string_to_array('el la los las un una unos unas su sus mi mis tu tus de del al a en por para con sobre bajo ante junto cerca entre detrás delante después antes aquí allí ahí ella él ellos ellas yo nosotros usted se lo le les era eran fue fueron es son estaba estaban está están había ha han que porque pues entonces sí claro bueno creo recuerdo pienso', ' ');
      blocked := string_to_array('no nunca jamás ni o u pero sino y e sin excepto', ' ');
    when 'fr' then
      framing := string_to_array('le la les l un une des du de d au aux à en dans sur sous près devant derrière entre après avant pour par avec chez son sa ses mon ma mes ton ta tes leur leurs il elle ils elles je j nous vous on ce c ça cela était étaient est sont a ai avait avaient ont été que qu t parce puis donc oui voilà bien pense crois souviens', ' ');
      blocked := string_to_array('ne n pas non jamais ni ou mais et sans sauf plutôt', ' ');
    when 'pt' then
      framing := string_to_array('o a os as um uma uns umas seu sua seus suas meu minha meus minhas de do da dos das ao à aos às em no na nos nas por para com sobre sob perto junto entre atrás diante depois antes aqui ali aí ele ela eles elas eu nós você se lhe lhes era eram foi foram é são estava estavam está estão havia tinha tem tinham que porque pois então sim claro bem acho penso lembro', ' ');
      blocked := string_to_array('não nao nunca jamais nem ou mas e sem excepto exceto', ' ');
    else
      framing := array[]::text[];
      blocked := array[]::text[];
  end case;

  for detail in select value from jsonb_array_elements(bank) loop
    if not responses ? (detail->>'id') then return null; end if;
    val := responses->(detail->>'id');
    if val='null'::jsonb then continue; end if;
    if jsonb_typeof(val)<>'string' then return null; end if;
    norm := trim(regexp_replace(lower(normalize(val#>>'{}')),'[^[:alnum:]]+',' ','g'));
    if norm='' then return null; end if;

    -- Preserve exact approved replies, explicit non-answers and role swaps.
    if exists (
      select from jsonb_array_elements_text(detail->'variants') v
      where norm=trim(regexp_replace(lower(normalize(v)),'[^[:alnum:]]+',' ','g'))
    ) then
      pts := pts+1;
      continue;
    end if;
    if norm=any(non_answers) then continue; end if;
    if exists (
      select from jsonb_array_elements(bank) other
      cross join lateral jsonb_array_elements_text(other->'variants') v
      where norm=trim(regexp_replace(lower(normalize(v)),'[^[:alnum:]]+',' ','g'))
    ) then continue; end if;

    question_words := regexp_split_to_array(
      trim(regexp_replace(lower(normalize(coalesce(detail->>'question',''))),'[^[:alnum:]]+',' ','g')), ' ');

    -- Match a complete accepted phrase on word boundaries. Remove just that
    -- occurrence and validate every remaining word. In particular, "newspaper
    -- holder", "newspaper or magazine" and "not a newspaper" cannot earn credit.
    if exists (
      select from jsonb_array_elements_text(detail->'variants') v
      cross join lateral (
        select trim(regexp_replace(lower(normalize(v)),'[^[:alnum:]]+',' ','g')) as phrase
      ) answer
      cross join lateral (
        select strpos(' '||norm||' ',' '||answer.phrase||' ') as start_at
      ) hit
      where answer.phrase<>'' and hit.start_at>0
        and not exists (
          select from regexp_split_to_table(
            trim(overlay(' '||norm||' ' placing ' ' from greatest(hit.start_at,1) for length(answer.phrase)+2)), ' '
          ) as remaining(word)
          where remaining.word<>''
            and (
              remaining.word=any(blocked)
              or not (
                remaining.word=any(framing)
                or remaining.word=any(question_words)
                or (item_locale='en' and exists (
                  select from unnest(question_words) as q(word)
                  where length(q.word)>2 and (
                    remaining.word in (q.word||'s',q.word||'es',q.word||'ed',q.word||'d',q.word||'ing')
                    or (q.word like '%e' and remaining.word=left(q.word,-1)||'ing')
                    or (q.word,remaining.word) in (
                      ('leave','left'),('take','took'),('take','taken'),('give','gave'),('give','given'),
                      ('buy','bought'),('bring','brought'),('go','went'),('get','got'),('make','made'),
                      ('find','found'),('send','sent'),('keep','kept'),('choose','chose'),('choose','chosen'),
                      ('sit','sat'),('see','saw'),('see','seen'),('hold','held'),('read','read'),
                      ('write','wrote'),('write','written'),('wear','wore'),('wear','worn')
                    )
                  )
                ))
              )
            )
        )
    ) then
      pts := pts+1;
    else
      return null;
    end if;
  end loop;
  return pts;
end $f$;

-- Existing editorial regression cases must keep their reviewed outcomes.
-- The original editor fixture table is present in the production content bank.
do $verify$
declare
  example record;
  answers jsonb;
begin
  if to_regclass('bc_editorial.voice_practice_scoring_cases') is not null then
    if exists (
      select from bc_editorial.voice_practice_scoring_cases c
      join bc_editorial.voice_practice_items i on i.id=c.item_id
      where i.scorer_key='role_responses' and i.scorer_version=3
        and bc_editorial.voice_rehearsal_score(i.id,c.synthetic_text) is distinct from c.expected_points
    ) then
      raise exception '0161: reviewed story recall scoring case changed';
    end if;
  end if;

  -- Read-only release checks against the pinned question bank where present.
  for example in select * from (values
    ('81ec5e72-15a5-4b2a-b439-b8a880d921f5'::uuid,'What did Raj fold?','his newspaper',1),
    ('81ec5e72-15a5-4b2a-b439-b8a880d921f5'::uuid,'What did Raj fold?','He folded his newspaper.',1),
    ('81ec5e72-15a5-4b2a-b439-b8a880d921f5'::uuid,'What did Raj fold?','not a newspaper',0),
    ('81ec5e72-15a5-4b2a-b439-b8a880d921f5'::uuid,'What did Raj fold?','newspaper holder',0),
    ('81ec5e72-15a5-4b2a-b439-b8a880d921f5'::uuid,'What did Raj fold?','magazine',0),
    ('e05ee547-184c-4f4a-aed0-ac9fa3f052d3'::uuid,'What did the neighbour leave?','It was a pumpkin.',1),
    ('e05ee547-184c-4f4a-aed0-ac9fa3f052d3'::uuid,'What did the neighbour leave?','pumpkin or melon',0),
    ('8fc4cc38-2b53-4ccc-b794-d79d4e985ffd'::uuid,'Beside what did she leave the cup?','a lectern',1),
    ('8fc4cc38-2b53-4ccc-b794-d79d4e985ffd'::uuid,'Beside what did she leave the cup?','beside the lectern',1),
    ('8fc4cc38-2b53-4ccc-b794-d79d4e985ffd'::uuid,'Beside what did she leave the cup?','not the lectern',0),
    ('c5056baa-73d7-4a61-b962-36074d8402aa'::uuid,'Was kam in die rote Kiste?','Es waren Pfirsiche.',1),
    ('c5056baa-73d7-4a61-b962-36074d8402aa'::uuid,'Was kam in die rote Kiste?','keine Pfirsiche',0),
    ('68652a47-b2dd-47af-99ee-951518356df8'::uuid,'¿Qué puso en la caja roja?','Puso los melocotones.',1),
    ('68652a47-b2dd-47af-99ee-951518356df8'::uuid,'¿Qué puso en la caja roja?','no los melocotones',0),
    ('1f3b084c-35cd-460b-86c0-99af8806c2b2'::uuid,'Que contenait la caisse rouge ?','C’était des pêches.',1),
    ('1f3b084c-35cd-460b-86c0-99af8806c2b2'::uuid,'Que contenait la caisse rouge ?','pas des pêches',0),
    ('2a96389e-ffb6-4915-9cee-c7cb4b821f6c'::uuid,'O que ficou no caixote vermelho?','Eram os pêssegos.',1),
    ('2a96389e-ffb6-4915-9cee-c7cb4b821f6c'::uuid,'O que ficou no caixote vermelho?','não os pêssegos',0)
  ) as cases(id,question,reply,expected) loop
    select jsonb_object_agg(d->>'id',case when d->>'question'=example.question
        then to_jsonb(example.reply) else 'null'::jsonb end)
      into answers
      from bc_editorial.voice_practice_items i
      cross join lateral jsonb_array_elements(i.answer_key->'details') d
      where i.id=example.id and i.scorer_key='role_responses' and i.scorer_version=3
      having bool_or(d->>'question'=example.question);
    if answers is not null and
      coalesce(bc_editorial.score_story_roles(example.id,answers),0) is distinct from example.expected
    then raise exception '0161: natural story recall regression failed for % / %',example.id,example.reply;
    end if;
  end loop;
end $verify$;

commit;
