-- 0149: give the four non-English voice programmes a Target Counting slot.
--
-- WHY
--
-- 0145 (de, es) and 0146 (fr, pt) released Target Counting content in all four
-- non-English locales: 60 items each, every one verified scorable through the
-- numeric contract. But no programme slot ever served them, because
-- voice_practice_{de,es,fr,pt}_v1 were written when the activity was en-GB
-- only and still hold three slots: reverse_digits, immediate_story_recall and
-- spoken_riddles. English has four and includes target_count.
--
-- So 240 released, runtime-eligible, scorable items were unreachable. The
-- content arrived and the slots did not follow. This closes that.
--
-- WHAT
--
-- Adds one slot per programme, identical in shape to the English one, at
-- position 2 so the order matches English:
--
--   reverse_digits -> target_count -> immediate_story_recall -> spoken_riddles
--
-- Programmes are edited IN PLACE. There are no enrollments and no live members,
-- so there is nothing to migrate or protect: no v2 programmes, no enrollment
-- machinery. That is a deliberate choice made while it is still free, and it
-- stops being free the moment a real family signs up.
--
-- THE LEVEL PIN IS LOAD-BEARING HERE
--
-- The slot pins level 1, matching English. voiceSessions.ts honours slot.level
-- as a pin (slotFiller.ts ignores it, screen path only), so a pin to a level
-- with no content would strand the slot. Verified before writing this: every
-- non-English locale carries 12 active, Voice-reader-eligible target_count
-- items at EACH of levels 1 to 5. Level 1 therefore has 12 candidates per
-- locale, not zero. The preflight below re-checks it rather than trusting that
-- measurement.
--
-- This is why the riddle slots are deliberately left unpinned and are not
-- touched here: pinning them to level 1 would strand 161 of each locale's 232
-- items.

begin;

do $$
declare
  langs        constant text[] := array['de', 'es', 'fr', 'pt'];
  lang         text;
  prog_key     text;
  eligible     bigint;
  existing     jsonb;
  slot_count   int;
begin
  foreach lang in array langs loop
    prog_key := 'voice_practice_' || lang || '_v1';

    -- 1. The programme must exist and be active.
    select slots into existing from public.bc_programs where key = prog_key and is_active;
    if existing is null then
      raise exception
        'PREFLIGHT FAILED: % is missing or inactive; refusing to edit a programme that is not there.',
        prog_key;
    end if;

    -- 2. The slot shape must be the one this migration was written against.
    --    If someone has already changed these programmes, stop rather than
    --    inserting into a layout we have not seen.
    slot_count := jsonb_array_length(existing);
    if slot_count <> 3 then
      raise exception
        'PREFLIGHT FAILED: % has % slots, expected 3. The programme has changed since this migration was written; re-read it before editing.',
        prog_key, slot_count;
    end if;
    if existing->0->>'activityKey' <> 'reverse_digits'
       or existing->1->>'activityKey' <> 'immediate_story_recall'
       or existing->2->>'activityKey' <> 'spoken_riddles' then
      raise exception
        'PREFLIGHT FAILED: % slot order is not reverse_digits / immediate_story_recall / spoken_riddles. Refusing to insert at position 2 of an unknown layout.',
        prog_key;
    end if;

    -- 3. Duplicate guard. A second target_count slot would serve the activity
    --    twice in one session.
    if exists (
      select 1 from jsonb_array_elements(existing) s
       where s->>'activityKey' = 'target_count'
    ) then
      raise exception
        'PREFLIGHT FAILED: % already holds a target_count slot; refusing to add a second.',
        prog_key;
    end if;

    -- 4. There must be content the Voice reader can actually serve at the
    --    level this slot pins. Eligibility is the reader's own join, not just
    --    an active pointer.
    select count(*) into eligible
      from public.bc_content_items c
      join bc_editorial.voice_practice_items v
        on v.id::text = c.payload->>'editorial_item_id'
     where c.is_active
       and c.activity_key = 'target_count'
       and c.language = lang
       and c.level = 1
       and v.engine_level = c.level;

    if eligible = 0 then
      raise exception
        'PREFLIGHT FAILED: no active, Voice-reader-eligible target_count content at level 1 for %. Pinning this slot would strand it.',
        lang;
    end if;

    raise notice 'preflight ok: % has 3 expected slots and % eligible level-1 target_count items.',
      prog_key, eligible;
  end loop;
end $$;

-- Insert the slot at position 2 (0-based index 1), immediately after
-- reverse_digits, with the exact shape English uses.
update public.bc_programs
   set slots = jsonb_insert(
         slots,
         '{1}',
         jsonb_build_object(
           'kind',         'activity',
           'level',        1,
           'activityKey',  'target_count',
           'deliveryMode', 'voice'
         )
       )
 where key in ('voice_practice_de_v1', 'voice_practice_es_v1',
               'voice_practice_fr_v1', 'voice_practice_pt_v1')
   and is_active;

do $$
declare
  langs      constant text[] := array['de', 'es', 'fr', 'pt'];
  lang       text;
  prog_key   text;
  s          jsonb;
  touched    int;
  tc_count   int;
begin
  -- Exactly four programmes changed, and no others.
  select count(*) into touched
    from public.bc_programs p,
         lateral jsonb_array_elements(p.slots) x
   where p.key like 'voice_practice%'
     and x->>'activityKey' = 'target_count';
  -- en had one already, plus the four new ones.
  if touched <> 5 then
    raise exception
      'VERIFY FAILED: % target_count slots exist across voice_practice programmes, expected 5 (en plus four non-English).',
      touched;
  end if;

  foreach lang in array langs loop
    prog_key := 'voice_practice_' || lang || '_v1';
    select slots into s from public.bc_programs where key = prog_key;

    -- Exactly four slots now.
    if jsonb_array_length(s) <> 4 then
      raise exception 'VERIFY FAILED: % has % slots, expected exactly 4.',
        prog_key, jsonb_array_length(s);
    end if;

    -- Exactly one target_count slot, and it sits at position 2.
    select count(*) into tc_count
      from jsonb_array_elements(s) e where e->>'activityKey' = 'target_count';
    if tc_count <> 1 then
      raise exception 'VERIFY FAILED: % holds % target_count slots, expected exactly 1.',
        prog_key, tc_count;
    end if;
    if s->1->>'activityKey' <> 'target_count' then
      raise exception
        'VERIFY FAILED: % position 2 is %, expected target_count.',
        prog_key, coalesce(s->1->>'activityKey', 'null');
    end if;

    -- The order must now match English.
    if s->0->>'activityKey' <> 'reverse_digits'
       or s->2->>'activityKey' <> 'immediate_story_recall'
       or s->3->>'activityKey' <> 'spoken_riddles' then
      raise exception
        'VERIFY FAILED: % slot order is wrong after insert; expected reverse_digits / target_count / immediate_story_recall / spoken_riddles.',
        prog_key;
    end if;

    -- The new slot must carry the level pin and delivery mode, or the Voice
    -- reader will not serve it the way English is served.
    if (s->1->>'level')::int <> 1 then
      raise exception 'VERIFY FAILED: % target_count slot is not pinned to level 1.', prog_key;
    end if;
    if s->1->>'deliveryMode' <> 'voice' then
      raise exception 'VERIFY FAILED: % target_count slot deliveryMode is not voice.', prog_key;
    end if;
    if s->1->>'kind' <> 'activity' then
      raise exception 'VERIFY FAILED: % target_count slot kind is not activity.', prog_key;
    end if;
  end loop;

  -- English is untouched.
  select slots into s from public.bc_programs where key = 'voice_practice_en_v1';
  if jsonb_array_length(s) <> 4 or s->1->>'activityKey' <> 'target_count' then
    raise exception 'VERIFY FAILED: voice_practice_en_v1 changed; it must be left exactly as it was.';
  end if;

  raise notice
    '0149 verified: four non-English programmes now hold 4 slots with target_count pinned L1 at position 2; English unchanged.';
end $$;

commit;
