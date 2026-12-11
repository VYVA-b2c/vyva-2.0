# Brain Coach content library — canonical release ledger

Verified against shared project `atrcywgzhbylcwxzgskt` on 11 December 2026,
after migration 0146 and the French/Portuguese seven-activity release. This file
is the human-readable ledger; the runtime source of truth is
`public.bc_content_items` joined to `bc_editorial.voice_practice_items` for
Voice pointer rows.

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
| Word Position | Memory | accepted phrase | 330 | 90 English plus 60 each in German, Spanish, French and Portuguese |
| Target Counting | Focus | spoken count | 330 | 90 English plus 60 each in German, Spanish, French and Portuguese |
| Instruction Following | Focus | accepted phrase | 72 | English; 60-item broad bank plus the original 12, across direct, selection, conditional, ordered-response, filtering and transformation mechanics |
| Opposites | Thinking | accepted phrase | 318 | 78 English plus 60 each in German, Spanish, French and Portuguese |
| Odd One Out | Thinking | accepted phrase | 315 | 75 English plus 60 each in German, Spanish, French and Portuguese |
| Number Sequences | Thinking | numeric match | 350 | 110 English plus 60 each in German, Spanish, French and Portuguese |
| Remaining-Item Arithmetic | Thinking | numeric match | 350 | 110 English plus 60 each in German, Spanish, French and Portuguese |
| Spoken Riddles | Thinking | accepted phrase | 1,160 | 232 each in de, en, es, fr and pt; content approved, translated level assignments remain explicitly unconfirmed |
| Curious Minds | Curiosity & Wellbeing | participation only | 341 | 101 English plus 60 each in German, Spanish, French and Portuguese; never presented as scored performance |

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
   German, Spanish, French and European Portuguese. Every translated set was
   reviewed under owner authorization and checked exhaustively against the live
   scorer; none carries independent native-speaker certification. Instruction
   Following remains English-only.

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

This closes the original activity-release backlog. Future work is localization,
level calibration and the explicit Story Recall editorial decision—not another
ambiguous “available activities” list.
