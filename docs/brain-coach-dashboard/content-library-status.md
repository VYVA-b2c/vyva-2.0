# Brain Coach content library — canonical release ledger

Verified against shared project `atrcywgzhbylcwxzgskt` on 13 December 2026 at
17:50 Europe/Madrid, after the controlled Touch releases and runner wiring.
The database was at migration `20261213122625` and repository `main` at
`f9029cad`. This file is the human-readable ledger; the runtime source of truth is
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
12 games, two guided exercises and two reflections. Ten Touch activities now
have active registrations in the shared `bc_activities` engine. Five active
website experiences remain outside it: Connections, Story Recall, Number
Memory, Spatial Navigator and Scent Memory. Curious Minds is the sixteenth
website experience and is registered in the shared database as Voice-capable,
not as a Touch engine activity.

The shared Touch program runner wires nine of the ten registered Touch
activities end to end. Breath Garden is the sole registered Touch activity not
yet wired into that runner. See
`docs/brain-coach-dashboard/touch-catalog-reconciliation.md` for the complete
content-source, persistence and release matrix. These counts describe the
shared engine, not the larger website catalogue.

## Touch — released

| Activity | Category | Active runtime items | Locales / notes |
| --- | --- | ---: | --- |
| Faces and Names | Memory | 20 | controlled English release; 4 per level |
| Memory Match | Memory | 100 | 20 each in de, en, es, fr and pt |
| Word Recall | Memory | 100 | 20 each in de, en, es, fr and pt |
| Remember Later | Memory | 20 | controlled language-neutral release; 4 per level |
| Sequence Memory / Rhythm Sequence | Focus | 100 | 20 each in de, en, es, fr and pt |
| Dual Task | Focus | 20 | controlled English release; 4 per level |
| Listen Closely | Focus | 20 | controlled language-neutral release; 4 per level |
| Number Trails | Focus | 20 | controlled English release; 4 per level |
| Category Sort | Thinking | 20 | controlled English release; 4 per level |
| Breath Garden | Curiosity & Wellbeing | procedural | no item rows by design |

The Touch table counts **active runtime pointers**, not the much larger reviewed
source banks that remain closed. The ten Touch registrations therefore total
420 active pointers; reopening surplus rows is a separate reviewed release.

## Voice — released

| Activity | Category | Scoring / reporting | Active runtime supply | Release qualification |
| --- | --- | --- | ---: | --- |
| Reverse Digits | Memory | ordered tokens | 1,000 | 200 each in de, en, es, fr and pt |
| Immediate Story Recall | Memory | server-scored story roles | 520 | 120 English plus 100 each in German, Spanish, French and Portuguese; obsolete shadow pointers were retired by migration 0160 |
| Word Position | Memory | accepted phrase | 330 | 90 English plus 60 each in German, Spanish, French and Portuguese |
| Target Counting | Focus | spoken count | 330 | 90 English plus 60 each in German, Spanish, French and Portuguese. All 240 non-English items verified scorable through the numeric contract, 0 failures. The website runner's speech-to-number adapter is English-only — see follow-up 4 |
| Instruction Following | Focus | accepted phrase | 312 | 72 English plus 60 each in German, Spanish, French and Portuguese, across direct, selection, conditional, ordered-response, filtering and transformation mechanics |
| Opposites | Thinking | accepted phrase | 318 | 78 English plus 60 each in German, Spanish, French and Portuguese |
| Odd One Out | Thinking | accepted phrase | 315 | 75 English plus 60 each in German, Spanish, French and Portuguese |
| Number Sequences | Thinking | numeric match | 350 | 110 English plus 60 each in German, Spanish, French and Portuguese |
| Remaining-Item Arithmetic | Thinking | numeric match | 350 | 110 English plus 60 each in German, Spanish, French and Portuguese |
| Spoken Riddles | Thinking | accepted phrase | 1,160 | 232 each in de, en, es, fr and pt; 362 translated rows carry 828 conservative speech-recognition variants from 0148; all 928 translated items have an owner-authorized item-by-item AI difficulty review in 0150, without independent native-speaker certification |
| Curious Minds | Curiosity & Wellbeing | participation only | 341 | 101 English plus 60 each in German, Spanish, French and Portuguese; never presented as scored performance |

Every shared-engine registered activity is active: **21 of 21**. The engine
content library contains ten Touch registrations and eleven Voice
registrations. Active pointers total **5,746**: 420 Touch and 5,326 Voice. Nine
Touch registrations are runner-wired; the three multilingual memory games are
active but deliberately excluded from automatic area-slot filling while their
controlled release is evaluated. There are no inactive or empty-placeholder
activities in the engine catalogue.

## Known, bounded follow-up — not hidden blockers

These do not make an activity inactive, but they must remain visible:

1. **Translated Spoken Riddles certification:** all 928 de/es/fr/pt items now
   have item-by-item AI-reviewed runtime levels, with distributions recorded
   and enforced by 0150. The source rows deliberately retain
   `difficulty_confirmed = false`: this is owner-authorized AI review, not an
   independent native-speaker certification. A later native review may refine
   individual judgements, but the prior machine-generated ordering is closed.
2. **Breath Garden:** its single `active_activity_no_content` finding is the
   expected signature of a procedural activity, not missing bank content.
3. **Localization provenance:** all eleven Voice activities now cover English,
   German, Spanish, French and European Portuguese. Every translated set was
   reviewed under owner authorization and checked exhaustively against the live
   scorer; none carries independent native-speaker certification.
4. **Target Counting scores correctly in every released locale. The gap is the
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
5. **Localized adapter tests are the open work.** Needed: German and Spanish
   Studio tool-call tests for Target Counting, proving a structured numeric
   submission scores end to end through the real route — and, now that 0146 has
   released them, the same for French and Portuguese; plus localized unit tests
   and a fix for `rawAnswerFromTranscript`, so number words in de, es, fr and
   pt resolve on the website runner. Until the adapter lands, a non-English
   Target Counting slot depends on the member speaking numerals or on the
   Studio tool-call path.
6. **`accepted_phrase` remains accent-sensitive globally, so recognition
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
  migration. The observed and reviewed baseline is **1 finding**: the expected
  procedural Breath Garden `active_activity_no_content` row. Any other finding
  is new drift and must fail closed.
- Never promote a source bank merely because it exists. Release requires a
  named version, scorer compatibility, reviewed status/provenance, active
  pointers, level coverage and a synthetic session check.
- Voice clients send raw answers only. They never send transcripts, audio,
  points or answer keys; the server scores against the item it served.
- Touch and Voice participation is combined in reporting, while performance is
  grouped by activity, level, language and mode.

This closes the original **Voice** activity-release and five-locale
content-coverage backlog. It does not close the five website Touch activities
still outside the shared engine, Breath Garden runner wiring, or a decision to
widen any controlled Touch release. The remaining Voice functional
gate is a **controlled German and Spanish live Voice session**, not more
content-bank work — and follow-ups 4 through 6 are what that session should be
designed to expose: whether a Studio tool call submits a structured number,
how the website runner behaves when a member speaks a number word, and whether
unaccented speech-to-text output reads as a wrong answer. Beyond it, the work
is localization, level calibration, the runner's number-word adapter and the
remaining 41 accepted-phrase variants—not another ambiguous “available
activities” list.

## Inventory queries

Four layers, four scopes, four queries. Run these rather than quoting a figure
from this file. State the scope and the observation time with any number, and
never add or compare totals across scopes.

Start by measuring the activity registry itself:

```sql
select count(*) as registered,
       count(*) filter (where is_active) as active,
       count(*) filter (where voice_capable and not needs_screen) as voice,
       count(*) filter (where needs_screen and supports_screen
                          and not voice_capable) as touch,
       count(*) filter (where area_slot_eligible) as area_slot_eligible
  from public.bc_activities;
```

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
select c.activity_key,
       count(*) filter (where language = 'en') as en,
       count(*) filter (where language = 'de') as de,
       count(*) filter (where language = 'es') as es,
       count(*) filter (where language = 'fr') as fr,
       count(*) filter (where language = 'pt') as pt,
       count(*) filter (where language is null) as no_lang,
       count(*) as total
  from public.bc_content_items c
  join public.bc_activities a on a.key = c.activity_key
 where c.is_active and a.is_active
 group by 1 order by 1;
```

**3. Voice-reader eligible** — rows passing the activity, delivery, locale,
version, level and scorer gates used by `ACTIVE_VOICE_QUESTION_SQL`. Voice path
only. **Eligibility is not scorer capability** — see follow-up 4.

```sql
select c.activity_key, c.language, count(*)
  from public.bc_content_items c
  join public.bc_activities a on a.key = c.activity_key
  join bc_editorial.voice_practice_items v
    on v.id::text = c.payload->>'editorial_item_id'
   and v.activity_key = c.activity_key
   and v.version = c.content_version
   and v.engine_level = c.level
 where c.is_active and a.is_active
   and a.voice_capable and not a.needs_screen
   and v.delivery_mode = 'voice'
   and c.language = split_part(v.locale, '-', 1)
   and (
     (v.scorer_key in
        ('ordered_tokens','spoken_count','accepted_phrase','numeric_match')
       and v.max_points = 1)
     or (v.scorer_key = 'role_responses' and v.scorer_version = 3)
     or (v.scorer_key = 'engagement_only' and v.max_points = 0)
   )
 group by 1, 2 order by 1, 2;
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

Verified 2026-12-13. The editorial side keys on `locale` with full tags
(`en-GB`, `de-DE`, `es-ES`, `fr-FR`, `pt-PT`); the pointer side keys on
`language` with two-letter codes (`en`, `de`, `es`, `fr`, `pt`). A query that
filters `bc_content_items.language = 'en-GB'` returns zero rows and looks like
missing content. 40 active pointers carry `language = NULL` by design — the
controlled language-neutral Listen Closely and Remember Later releases, 20
each — so a per-language breakdown that omits the null bucket loses them
silently.
