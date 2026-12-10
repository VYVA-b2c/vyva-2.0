-- 0142 — release the de-DE, es-ES, fr-FR and pt-PT Spoken Riddles banks, and
-- create the four locale voice programmes that can serve them.
--
-- WHAT IS AND IS NOT APPROVED HERE. Karim's content approval covers the
-- riddles. It does NOT cover their difficulty levels, and this migration does
-- not pretend otherwise:
--
--   * `riddle_bank_items.difficulty_confirmed` stays FALSE for all four
--     locales, and their `review_status` strings are left untouched. 0138's
--     guard against a translated set claiming confirmed difficulty therefore
--     still holds.
--   * the promoted pointers are stamped
--     `owner_content_approval_levels_unreviewed_2026-12-10`, which records
--     exactly that split, rather than reusing 0138's
--     `owner_approval_2026-12-10`.
--
-- Why release anyway: there are no live members (two test profiles), and
-- shipping the riddles in an arbitrary difficulty order is a quality cost
-- Karim accepted explicitly in order to have all five languages working now.
-- Audited 10 Dec 2026, levels are machine-generated with no per-item
-- judgement: de-DE and pt-PT are a sorted block (19/45/64/64/40 ascending),
-- fr-FR is a round-robin 1-2-3-4-5 repeated nine times. Re-release after the
-- native level reviews land.
--
-- These four sets are ORIGINAL per-locale content, not translations of the
-- Spanish set: verified item by item, and corresponding positions hold
-- unrelated subjects in all four locales. So there is no cross-locale item
-- mapping and none is recorded. The evidence is in the reviewer package under
-- `.review-exports/`, not here — this file is tracked.

-- ---------------------------------------------------------------------------
-- Preconditions.
-- ---------------------------------------------------------------------------
do $$
declare locales text[] := array['de-DE','es-ES','fr-FR','pt-PT']; bad int;
begin
  if (select count(*) from bc_editorial.riddle_bank_items
       where locale = any(locales) and version = '2026-12-03.1') <> 928 then
    raise exception '0142: expected 928 source rows across four locales';
  end if;

  select count(*) into bad
    from bc_editorial.riddle_bank_items
   where locale = any(locales)
     and (level not between 1 and 5
       or prompt is null or btrim(prompt) = ''
       or primary_answer is null or btrim(primary_answer) = ''
       or accepted_answers is null or cardinality(accepted_answers) = 0);
  if bad <> 0 then
    raise exception '0142: % source rows are structurally unusable', bad;
  end if;

  -- 0138 must already have released English: this reuses its constraint
  -- extension and its scorer behaviour for unrecognised riddle answers.
  if not exists (select 1 from bc_editorial.voice_practice_items
                  where activity_key = 'spoken_riddles' and locale = 'en-GB') then
    raise exception '0142: apply 0138 first — the English release carries the constraint and scorer changes';
  end if;

  if exists (select 1 from bc_editorial.voice_practice_items
              where activity_key = 'spoken_riddles' and locale = any(locales)) then
    raise exception '0142: a translated riddle set is already promoted';
  end if;
end $$;

-- ---------------------------------------------------------------------------
-- The two Portuguese items whose primary answer is absent from their own
-- accepted list (PT-124, PT-125).
--
-- `voice_practice_items_check` requires the primary to be a member of accept,
-- and at runtime a member giving the intended answer would otherwise score 0.
-- Adding the primary to its own accept list is additive: it cannot make a
-- wrong answer right, and it is verified below to change exactly two rows.
-- Which side is truly wrong is a Portuguese judgement and stays flagged for
-- the native reviewer.
-- ---------------------------------------------------------------------------
do $$
declare grew int;
begin
  select count(*) into grew
    from bc_editorial.riddle_bank_items
   where locale <> 'en-GB' and not (primary_answer = any(accepted_answers));
  if grew <> 2 then
    raise exception '0142: expected exactly 2 rows needing the primary folded in, found %', grew;
  end if;
end $$;

-- ---------------------------------------------------------------------------
-- Seeds, one per locale.
-- ---------------------------------------------------------------------------
insert into bc_editorial.voice_practice_seeds
  (version, seed_code, source_tier, category, subtype, source_locale,
   workbook_id, sheet_gid, source_row, source_cells)
select '2026-12-10.1-riddles-' || lower(split_part(r.locale,'-',1)) || '-unreviewed-levels',
       'spoken_riddles', null, 'Logic', 'Spoken Riddles', r.locale,
       min(r.workbook_id), min(r.sheet_gid), null,
       jsonb_build_object(
         'source_version', '2026-12-03.1',
         'source_items', count(*),
         'review_status', 'content approved by owner; levels not reviewed',
         'level_provenance', case when r.locale = 'fr-FR'
                               then 'round-robin 1-2-3-4-5 x9, machine-generated'
                               else 'sorted block 19/45/64/64/40, machine-generated' end,
         'approval_source', 'owner decision 2026-12-10 to release ahead of level review'
       )
  from bc_editorial.riddle_bank_items r
 where r.locale in ('de-DE','es-ES','fr-FR','pt-PT')
 group by r.locale
on conflict (version, seed_code) do nothing;

-- ---------------------------------------------------------------------------
-- Editorial runtime rows, 232 per locale.
-- ---------------------------------------------------------------------------
with source as (
  select r.*,
         row_number() over (partition by r.locale order by r.source_row, r.item_id)::int as release_variant,
         md5(concat_ws('|', 'spoken-riddles-editorial', r.locale, r.item_id,
              '2026-12-10.1-riddles-' || lower(split_part(r.locale,'-',1)) || '-unreviewed-levels'))::uuid as editorial_id,
         array(select distinct u from unnest(r.accepted_answers || r.primary_answer) u) as accept_with_primary
    from bc_editorial.riddle_bank_items r
   where r.locale in ('de-DE','es-ES','fr-FR','pt-PT')
     and r.version = '2026-12-03.1'
)
insert into bc_editorial.voice_practice_items
  (id, version, seed_code, locale, activity_key, delivery_mode, engine_level,
   prompt, scorer_key, scorer_version, max_points, answer_key, review_status,
   sheet_gid, source_row, variant, derives_from_source_id)
select editorial_id,
       '2026-12-10.1-riddles-' || lower(split_part(locale,'-',1)) || '-unreviewed-levels',
       'spoken_riddles', locale, 'spoken_riddles', 'voice', level, prompt,
       'accepted_phrase', 2, 1,
       jsonb_build_object('primary', primary_answer, 'accept', to_jsonb(accept_with_primary)),
       'editorial_prototype', sheet_gid, source_row, release_variant, item_id
  from source
on conflict (id) do nothing;

-- ---------------------------------------------------------------------------
-- Runtime pointers. Active, and stamped with what was actually approved.
-- ---------------------------------------------------------------------------
insert into public.bc_content_items
  (activity_key, level, language, payload, is_active, content_version,
   reviewed_at, reviewed_by)
select 'spoken_riddles', i.engine_level, lower(split_part(i.locale,'-',1)),
       jsonb_build_object('editorial_item_id', i.id), true, i.version,
       now(), 'owner_content_approval_levels_unreviewed_2026-12-10'
  from bc_editorial.voice_practice_items i
 where i.activity_key = 'spoken_riddles'
   and i.locale in ('de-DE','es-ES','fr-FR','pt-PT')
   and i.version like '2026-12-10.1-riddles-%-unreviewed-levels'
   and not exists (
     select 1 from public.bc_content_items c
      where c.payload->>'editorial_item_id' = i.id::text
   );

-- ---------------------------------------------------------------------------
-- One voice programme per locale.
--
-- Three slots, because those are the only activities with content in these
-- languages: `opposites`, `target_count` and `word_order` are en-GB only.
-- Story recall and reverse digits are pinned to level 1, matching
-- `voice_practice_en_v1`; riddles are left unpinned so the member's `thinking`
-- ladder reaches all five levels rather than stranding 161 of 232 items.
-- ---------------------------------------------------------------------------
insert into public.bc_programs
  (key, name, slots, sessions_week, minutes, needs_screen, is_active)
select 'voice_practice_' || lang || '_v1',
       'Voice practice (' || display || ')',
       jsonb_build_array(
         jsonb_build_object('kind','activity','activityKey','reverse_digits','deliveryMode','voice','level',1),
         jsonb_build_object('kind','activity','activityKey','immediate_story_recall','deliveryMode','voice','level',1),
         jsonb_build_object('kind','activity','activityKey','spoken_riddles','deliveryMode','voice')
       ),
       en.sessions_week, en.minutes, false, true
  from (values ('de','German'),('es','Spanish'),('fr','French'),('pt','Portuguese')) v(lang, display)
 cross join (select sessions_week, minutes from public.bc_programs
              where key = 'voice_practice_en_v1') en
on conflict (key) do nothing;

-- ---------------------------------------------------------------------------
-- Verification. Raises and rolls back on any shortfall.
-- ---------------------------------------------------------------------------
do $$
declare
  locales text[] := array['de-DE','es-ES','fr-FR','pt-PT'];
  editorial_rows int; pointer_rows int; correct_rows int; wrong_rows int;
  drift_rows int; programmes int; accept_grew int; confirmed int;
begin
  select count(*) into editorial_rows
    from bc_editorial.voice_practice_items
   where activity_key='spoken_riddles' and locale = any(locales)
     and scorer_key='accepted_phrase' and scorer_version=2 and max_points=1
     and engine_level between 1 and 5 and delivery_mode='voice';

  select count(*) into pointer_rows
    from public.bc_content_items c
    join bc_editorial.voice_practice_items i on i.id::text=c.payload->>'editorial_item_id'
   where c.activity_key='spoken_riddles' and c.is_active
     and c.reviewed_by='owner_content_approval_levels_unreviewed_2026-12-10'
     and c.level=i.engine_level and c.content_version=i.version
     and c.language = lower(split_part(i.locale,'-',1));

  select count(*) filter (where bc_editorial.voice_rehearsal_score(id, answer_key->>'primary')=1),
         count(*) filter (where bc_editorial.voice_rehearsal_score(id, '__vyva_unrecognised__')=0)
    into correct_rows, wrong_rows
    from bc_editorial.voice_practice_items
   where activity_key='spoken_riddles' and locale = any(locales);

  select count(*) into drift_rows from public.bc_content_drift
   where activity_key='spoken_riddles';

  select count(*) into programmes from public.bc_programs
   where key in ('voice_practice_de_v1','voice_practice_es_v1',
                 'voice_practice_fr_v1','voice_practice_pt_v1')
     and is_active and needs_screen=false
     and jsonb_array_length(slots)=3;

  -- the two folded-in primaries, and nothing more
  select count(*) into accept_grew
    from bc_editorial.voice_practice_items i
    join bc_editorial.riddle_bank_items r
      on r.item_id=i.derives_from_source_id and r.locale=i.locale
   where i.activity_key='spoken_riddles' and i.locale = any(locales)
     and jsonb_array_length(i.answer_key->'accept') <> cardinality(r.accepted_answers);

  -- level approval must NOT have been claimed
  select count(*) into confirmed from bc_editorial.riddle_bank_items
   where locale = any(locales) and difficulty_confirmed;

  if editorial_rows <> 928 or pointer_rows <> 928
     or correct_rows <> 928 or wrong_rows <> 928
     or drift_rows <> 0 or programmes <> 4
     or accept_grew <> 2 or confirmed <> 0 then
    raise exception
      '0142: verification failed (editorial %, pointers %, correct %, wrong %, drift %, programmes %, accept_grew %, confirmed %)',
      editorial_rows, pointer_rows, correct_rows, wrong_rows, drift_rows, programmes, accept_grew, confirmed;
  end if;
end $$;
