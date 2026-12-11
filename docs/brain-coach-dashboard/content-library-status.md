# Brain Coach content library — canonical release ledger

Verified against shared project `atrcywgzhbylcwxzgskt` on 11 December 2026,
for migration 0150 and the translated Spoken Riddles difficulty review. This file
is the human-readable ledger; the runtime source of truth is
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

An activity is **content-released to the shared engine** only when its
`bc_activities` row is active, it has active level rows, and its content/delivery
contract is usable. That is narrower than the active website catalogue and is
not proof that the shared Touch program runner can render it. Source rows in an
editorial, client or legacy bank do not make an activity engine-assignable by
themselves.

## Touch catalogue scope correction

The website Brain Coach catalogue contains **16 active Touch-side experiences**:
12 games, two guided exercises and two reflections. The table below counts only
the seven Touch activities registered in the shared `bc_activities` engine.
Eight additional active website experiences are not registered there: Memory
Match, Connections, Word Recall, Story Recall, Number Memory, Spatial Navigator,
Rhythm Sequence (`sequence_memory`) and Scent Memory. Curious Minds is the sixteenth website
experience and is registered in the shared database as Voice-capable.

The shared Touch program runner is narrower again: only Face–Name Match and
Number Trails are wired end to end. See
`docs/brain-coach-dashboard/touch-catalog-reconciliation.md` for the complete
content-source, persistence and release matrix. Therefore **seven must never be
quoted as the total number of Touch games or website activities**.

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
| Word Position | Memory | accepted phrase | 330 | 90 English plus 60 each in German, Spanish, French and Portuguese |
| Target Counting | Focus | spoken count | 330 | 90 English plus 60 each in German, Spanish, French and Portuguese. All 240 non-English items verified scorable through the numeric contract, 0 failures. The website runner's speech-to-number adapter is English-only — see follow-up 5 |
| Instruction Following | Focus | accepted phrase | 312 | 72 English plus 60 each in German, Spanish, French and Portuguese, across direct, selection, conditional, ordered-response, filtering and transformation mechanics |
| Opposites | Thinking | accepted phrase | 318 | 78 English plus 60 each in German, Spanish, French and Portuguese |
| Odd One Out | Thinking | accepted phrase | 315 | 75 English plus 60 each in German, Spanish, French and Portuguese |
| Number Sequences | Thinking | numeric match | 350 | 110 English plus 60 each in German, Spanish, French and Portuguese |
| Remaining-Item Arithmetic | Thinking | numeric match | 350 | 110 English plus 60 each in German, Spanish, French and Portuguese |
| Spoken Riddles | Thinking | accepted phrase | 1,160 | 232 each in de, en, es, fr and pt; 362 translated rows carry 828 conservative speech-recognition variants from 0148; all 928 translated items have an owner-authorized item-by-item AI difficulty review in 0150, without independent native-speaker certification |
| Curious Minds | Curiosity & Wellbeing | participation only | 341 | 101 English plus 60 each in German, Spanish, French and Portuguese; never presented as scored performance |

Every shared-engine registered activity is active: **18 of 18**. The engine
content library contains seven Touch registrations and eleven Voice
registrations. There are no remaining inactive or empty-placeholder activities
in that engine catalogue; this statement does not include the eight active
website Touch experiences that have not yet been migrated into it.

## Known, bounded follow-up — not hidden blockers

These do not make an activity inactive, but they must remain visible:

1. **Translated Spoken Riddles certification:** all 928 de/es/fr/pt items now
   have item-by-item AI-reviewed runtime levels, with distributions recorded
   and enforced by 0150. The source rows deliberately retain
   `difficulty_confirmed = false`: this is owner-authorized AI review, not an
   independent native-speaker certification. A later native review may refine
   individual judgements, but the prior machine-generated ordering is closed.
2. **Story Recall reconciliation:** 208 superseded pointers have no levelled
   replacement. They create 208 `alignment_gap` plus 208
   `superseded_no_replacement` findings. Removing them would remove unique
   content, so they remain a separate editorial decision.
3. **Breath Garden:** its single `active_activity_no_content` finding is the
   expected signature of a procedural activity, not missing bank content.
4. **Localization provenance:** all eleven Voice activities now cover English,
   German, Spanish, French and European Portuguese. Every translated set was
   reviewed under owner authorization and checked exhaustively against the live
   scorer; none carries independent native-speaker certification.
5. **Target Counting scores correctly in every released locale. The gap is the
   website runner's speech-to-number adapter, which knows English only.**

   The scorer is fine, and the contract is why. `parseVoiceAnswer` in
   `server/lib/brainCoach/voiceSessions.ts` rejects a `spoken_count` answer
   that is not a JSON **number** (`Expected a non-negative integer count`), the
   server hands the scorer `String(value)`, and `bc_editorial.spoken_number`
   accepts a digit string **before** it consults locale vocabulary. Verified
   2026-12-11 against every released non-English item: **de-DE, es-ES, fr-FR
   and pt-PT each 60 of 60 score 1 on their own count through the numeric
   contract, 0 failures**, and de/es each score 0 on a wrong count.

   So all 240 non-English items are released, eligible and scorable, and a
   live session does not throw on them.

   What is English-only is `rawAnswerFromTranscript` in
   `src/voice/brainCoach/runner.ts`: its `digitNames` array holds the English
   words `zero`–`nine`, so a member saying “drei” yields `null` and the runner
   stages `transcription_failed` — a retry prompt, not an error and not a wrong
   score. A member saying “3” works in any locale, and the Studio client-tool
   path succeeds whenever its tool call submits a structured number. The same
   adapter serves `kind: "digits"`, so Reverse Digits spoken as number words
   has the identical limitation.

   **This is adapter localization, not broken content and not a database
   scorer failure.** A caution for anyone re-checking it: probing
   `score_spoken_count_key` with a spoken word bypasses the contract the API
   enforces and produces a false negative. Exercise the route, not the SQL
   function alone.
6. **Localized adapter tests are the open work.** Needed: German and Spanish
   Studio tool-call tests for Target Counting, proving a structured numeric
   submission scores end to end through the real route — and, now that 0146 has
   released them, the same for French and Portuguese; plus localized unit tests
   and a fix for `rawAnswerFromTranscript`, so number words in de, es, fr and
   pt resolve on the website runner. Until the adapter lands, a non-English
   Target Counting slot depends on the member speaking numerals or on the
   Studio tool-call path.
7. **`accepted_phrase` remains accent-sensitive globally, so recognition
   tolerance belongs in versioned content.** The scorer takes no locale, and
   `score_accepted_phrase_key` returns null when key and transcript differ only
   by an accent or `ß`. `voiceSessions.ts` deliberately coerces null to `0` for
   `instruction_follow`, `odd_one_out`, `opposites`, `spoken_riddles` and
   `word_order`, because those banks carry complete accepted-answer sets and no
   review path, and raw answers are never persisted. The design is sound; the
   risk is that unaccented speech-to-text output then reads as a wrong answer.

   Items whose accept list held an accented or `ß` form with no conservative
   speech-recognition twin, counted before 0148:

   | Bank | de-DE | es-ES | fr-FR | pt-PT |
   | --- | ---: | ---: | ---: | ---: |
   | 0145/0146 seven-activity releases (`odd_one_out`, `opposites`, `word_order`) | 16 | 1 | 17 | 7 |
   | Spoken Riddles (released 10 Dec) | 65 | 131 | 87 | 79 |

   The seven-activity authoring supplied unaccented variants for most items, so
   its own bounded exposure remains **41 of 720**. Migration 0148 replaces
   exactly the 362 affected translated riddle rows and appends 828 conservative
   recognition variants: German `ae`/`oe`/`ue`/`ss` forms and lowercase
   diacritic-free variants for Spanish, French and European Portuguese. It
   leaves prompts, levels and the other 566 translated riddles unchanged.

   **The fix is reviewed variants added through versioned editorial content,
   not a silently accent-insensitive global matcher.**
   Loosening the matcher changes what the instrument counts as knowing an
   answer, for every locale and every activity at once; adding reviewed
   variants keeps that judgement with the content and with a native reviewer.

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

This closes the original **Voice** activity-release and five-locale
content-coverage backlog. It does not close the website Touch catalogue
reconciliation described above. The remaining Voice functional
gate is a **controlled German and Spanish live Voice session**, not more
content-bank work — and follow-ups 5 and 6 are what that session should be
designed to expose: whether a Studio tool call submits a structured number,
how the website runner behaves when a member speaks a number word, and whether
unaccented speech-to-text output reads as a wrong answer. Beyond it, the work
is localization, level calibration, the runner's number-word adapter, the
remaining 41 accepted-phrase variants and the explicit Story Recall editorial decision—not
another ambiguous “available activities” list.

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
