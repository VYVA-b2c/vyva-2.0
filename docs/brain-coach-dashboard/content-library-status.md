# Brain Coach content library — canonical release ledger

Verified against shared project `atrcywgzhbylcwxzgskt` at **2026-12-11
10:31 UTC**, after migration `20261211102413_bc_release_ai_reviewed_de_es_voice_banks`
(0145) and the German/Spanish seven-activity release. This file is the
human-readable ledger; the runtime source of truth is
`public.bc_content_items` joined to `bc_editorial.voice_practice_items` for
Voice pointer rows.

**Every count here is an observation at that timestamp, not a standing fact.**
Re-run the queries under “Inventory queries” below before quoting a figure, and
state the scope with the number. Four layers are measured separately and
**must never be added together or compared across scopes**: editorial source
rows (authored, drafts and superseded loads included), active
`bc_content_items` pointers (Touch and Voice together), rows eligible under
the actual Voice-reader gates, and content actually served in sessions.
Served counts are historical usage only — pilots and programme slots
deliberately restrict selection, so a low number means the pilots were
narrow, never that the library is unreachable or defective.

An activity is **released** only when its `bc_activities` row is active, it has
active level rows, and its content/delivery contract is usable. Source rows in
an editorial or legacy bank do not make an activity available by themselves.

## Touch — released

| Activity | Category | Active runtime items | Locales / notes |
| --- | --- | ---: | --- |
| Faces and Names | Memory | 1,200 | 400 each in de, en and es |
| Remember Later | Memory | 400 | language-neutral |
| Dual Task | Focus | 1,200 | 400 each in de, en and es |
| Listen Closely | Focus | 400 | language-neutral |
| Number Trails | Focus | 1,200 | 400 each in de, en and es |
| Category Sort | Thinking | 1,200 | 400 each in de, en and es |
| Breath Garden | Curiosity & Wellbeing | procedural | no item rows by design |

## Voice — released

| Activity | Category | Scoring / reporting | Active runtime supply | Release qualification |
| --- | --- | --- | ---: | --- |
| Reverse Digits | Memory | ordered tokens | 1,000 | 200 each in de, en, es, fr and pt |
| Immediate Story Recall | Memory | server-scored story roles | 728 pointers | 520 current servable items across five locales; 208 superseded pointers have no levelled replacement and are deliberately retained but rejected by the Voice reader |
| Word Position | Memory | accepted phrase | 210 | 90 English plus 60 each in German and Spanish |
| Target Counting | Focus | spoken count | 210 | 90 English plus 60 each in German and Spanish. **The 120 German/Spanish items are pointer-active and Voice-reader eligible but not scorable** — `bc_editorial.spoken_number` has vocabulary for English only. See follow-up 5 |
| Instruction Following | Focus | accepted phrase | 72 | English; 60-item broad bank plus the original 12, across direct, selection, conditional, ordered-response, filtering and transformation mechanics |
| Opposites | Thinking | accepted phrase | 198 | 78 English plus 60 each in German and Spanish |
| Odd One Out | Thinking | accepted phrase | 195 | 75 English plus 60 each in German and Spanish |
| Number Sequences | Thinking | numeric match | 230 | 110 English plus 60 each in German and Spanish |
| Remaining-Item Arithmetic | Thinking | numeric match | 230 | 110 English plus 60 each in German and Spanish |
| Spoken Riddles | Thinking | accepted phrase | 1,160 | 232 each in de, en, es, fr and pt; content approved, translated level assignments remain explicitly unconfirmed |
| Curious Minds | Curiosity & Wellbeing | participation only | 221 | 101 English plus 60 each in German and Spanish; never presented as scored performance |

Every registered activity is active: **18 of 18**. The released library is
seven Touch activities and eleven Voice activities. There are no remaining
inactive or empty-placeholder activities in the registered catalogue.

## Known, bounded follow-up — not hidden blockers

These do not make an activity inactive, but they must remain visible:

1. **Translated Spoken Riddles levels:** de/es/fr/pt content is released by
   owner decision, but all 928 translated items retain
   `difficulty_confirmed = false`. Native level review may improve their
   distribution; it must not be described as already completed.
2. **Story Recall reconciliation:** 208 superseded pointers have no levelled
   replacement. They create 208 `alignment_gap` plus 208
   `superseded_no_replacement` findings. Removing them would remove unique
   content, so they remain a separate editorial decision.
3. **Breath Garden:** its single `active_activity_no_content` finding is the
   expected signature of a procedural activity, not missing bank content.
4. **Localization provenance:** the seven broad Voice banks now cover English,
   German and Spanish. The German and Spanish sets received two AI linguistic
   passes under owner authorization plus exhaustive scorer checks; they do not
   carry independent native-speaker certification. Instruction Following
   remains English-only. French and Portuguese remain the next localization
   backlog for these activities.
5. **`spoken_count` has no German or Spanish number vocabulary.** Probed
   2026-12-11 with a synthetic key:
   `bc_editorial.score_spoken_count_key('{"count":3}','de-DE','drei')` raises
   `No spoken-number vocabulary for locale de-DE` from
   `bc_editorial.spoken_number`. The 120 German/Spanish Target Counting items
   released by 0145 therefore pass the level-join eligibility check and still
   cannot be scored: a live session would throw rather than score wrongly.
   **Eligibility is the level join, not scorer capability** — the two must not
   be read as one gate. By this ledger's own release definition ("content and
   delivery contract usable") those 120 items do not qualify; they are left
   recorded as released pending an owner decision rather than silently
   reclassified. Number vocabulary is self-contained and should land before any
   German or Spanish Target Counting slot is served.
6. **`accepted_phrase` is case-tolerant but not accent-tolerant, and an
   unmatched answer is recorded as zero, not held.** The scorer takes no
   locale, and `score_accepted_phrase_key` returns null when key and transcript
   differ only by an accent or `ß`. `voiceSessions.ts` then coerces null to `0`
   for `instruction_follow`, `odd_one_out`, `opposites`, `spoken_riddles` and
   `word_order`, so a correct answer spoken without the accent is recorded as
   wrong rather than queued for review. That is a measurement-integrity
   question, not a content one.

   Exposure counted 2026-12-11 as items whose accept list holds an accented
   form with no unaccented twin:

   | Bank | de-DE | es-ES |
   | --- | ---: | ---: |
   | 0145 seven-activity release (`odd_one_out`, `opposites`, `word_order`) | 16 | 1 |
   | Spoken Riddles (released 10 Dec) | 65 | 131 |

   The 0145 Spanish authoring supplied unaccented variants almost throughout,
   so 0145's own exposure is 17 items of 360 and 16 of those are German. The
   larger figure sits in the riddle bank released the day before. Loosening the
   matcher changes what the instrument counts as knowing an answer, so it is a
   measurement decision to take deliberately — not a quiet widening.

## Release controls

- Run `npm run check:bc-drift` against the linked database after every content
  migration. The reviewed baseline is 417 findings: 416 Story Recall findings
  representing 208 rows, plus the procedural Breath Garden finding.
- Never promote a source bank merely because it exists. Release requires a
  named version, scorer compatibility, reviewed status/provenance, active
  pointers, level coverage and a synthetic session check.
- Voice clients send raw answers only. They never send transcripts, audio,
  points or answer keys; the server scores against the item it served.
- Touch and Voice participation is combined in reporting, while performance is
  grouped by activity, level, language and mode.

This closes the original activity-release backlog. The remaining functional
gate is a **controlled German and Spanish live Voice session**, not more
content-bank work — and follow-ups 5 and 6 are what that session should be
designed to expose. Beyond it, the work is localization, level calibration,
the `spoken_number` vocabulary, the phrase-matching decision and the explicit
Story Recall editorial decision—not another ambiguous “available activities”
list.

## Inventory queries

Four layers, four scopes, four queries. Run these rather than quoting a figure
from this file. State the scope and the observation time with any number, and
never add or compare totals across scopes.

**1. Voice editorial rows** — the authored Voice bank, unreleased drafts and
superseded loads included. Not runtime availability. Voice only.

```sql
select count(*) as base_rows from bc_editorial.voice_practice_items;
select activity_key, locale, count(*)
  from bc_editorial.voice_practice_current
 group by 1, 2 order by 1, 2;
```

**2. Active pointers** — what the engine can select, Touch and Voice together.
Keep the null-language bucket; it is the language-neutral banks.

```sql
select activity_key,
       count(*) filter (where language = 'en') as en,
       count(*) filter (where language = 'de') as de,
       count(*) filter (where language = 'es') as es,
       count(*) filter (where language = 'fr') as fr,
       count(*) filter (where language = 'pt') as pt,
       count(*) filter (where language is null) as no_lang,
       count(*) as total
  from public.bc_content_items
 where is_active
 group by 1 order by 1;
```

**3. Voice-reader eligible** — only rows passing the level join the reader
itself makes. Voice path only. **Eligibility is not scorer capability** — see
follow-up 5.

```sql
select c.language, count(*)
  from public.bc_content_items c
  join bc_editorial.voice_practice_items v
    on v.id::text = c.payload->>'editorial_item_id'
 where c.is_active and v.engine_level = c.level
 group by 1 order by 1;
```

**4. Ever served** — historical usage only. Not availability, not quality, not
an inventory gap. Count content-carrying steps separately from all steps; the
two are different scopes.

```sql
select count(*) as all_steps,
       count(content_item_id) as steps_with_content,
       count(distinct content_item_id) as distinct_items
  from public.bc_session_steps;
```

**Release provenance, not review.** `reviewed_by` records which authorization
released a row, never that a human read it. `bc_editorial` `review_status` is
pinned to `editorial_prototype` by a CHECK constraint and cannot record review
either.

```sql
select reviewed_by, count(*)
  from public.bc_content_items
 where is_active
 group by 1 order by 2 desc;
```

## Two column names that are easy to conflate

Verified 2026-12-11. The editorial side keys on `locale` with full tags
(`en-GB`, `de-DE`, `es-ES`, `fr-FR`, `pt-PT`); the pointer side keys on
`language` with two-letter codes (`en`, `de`, `es`, `fr`, `pt`). A query that
filters `bc_content_items.language = 'en-GB'` returns zero rows and looks like
missing content. 800 active pointers carry `language = NULL` by design — the
language-neutral Listen Closely and Remember Later banks, 400 each — so a
per-language breakdown that omits the null bucket loses them silently.
