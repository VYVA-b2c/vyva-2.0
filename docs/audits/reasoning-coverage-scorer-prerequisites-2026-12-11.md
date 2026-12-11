# The reasoning-task gap is two scorer gaps, not a translation job

Verified 11 Dec 2026 against `vyva-b2c-v2` by probing the live scorer functions
with synthetic answer keys. No real content appears here.

## The gap, as it was framed

`CLAUDE.md` records that the five activities carrying actual reasoning are 165
items and **all 165 are en-GB only**: `instruction_follow` (72), `word_order`
(30), `target_count` (30), `opposites` (18), `odd_one_out` (15). A German,
Spanish, French or Portuguese member therefore gets digits, stories and riddles
and no reasoning task at all, and the file concludes that translating those 165
buys more than generating another digit span.

**That conclusion is right about the priority and wrong about the work.**
Authoring those items in the other four locales today would produce content
that cannot be scored. Two prerequisites sit underneath, both in code, and
neither is visible from the content side.

## Prerequisite 1 — `spoken_number` knows English only

`target_count` scores through `spoken_count`, and
`bc_editorial.score_spoken_count_key(answer_key, item_locale, transcript)` does
take a locale. It then calls `bc_editorial.spoken_number(word, locale)`, which
**raises** for anything but English:

```sql
select bc_editorial.score_spoken_count_key('{"count":3}'::jsonb,'de-DE','drei');
-- ERROR: P0001: No spoken-number vocabulary for locale de-DE
--   CONTEXT: PL/pgSQL function bc_editorial.spoken_number(text,text) line 12
```

English works both as a word and as a digit, and the short tag resolves too:

```sql
select bc_editorial.score_spoken_count_key('{"count":3}'::jsonb,'en-GB','three'); -- 1
select bc_editorial.score_spoken_count_key('{"count":3}'::jsonb,'en-GB','3');     -- 1
select bc_editorial.score_spoken_count_key('{"count":3}'::jsonb,'en','three');    -- 1
```

So the 30 `target_count` items cannot be served in de, es, fr or pt until that
vocabulary exists. Not mis-scored — **it throws**. Content authored first would
sit unservable, and the failure would surface as an exception in a member's
session rather than as a wrong answer.

That the function takes a locale at all is a good sign: `0140` built it
locale-aware and left the vocabulary for later. This is the "later".

## Prerequisite 2 — `accepted_phrase` is case-tolerant but not accent-tolerant

The other 135 reasoning items — `opposites`, `word_order`, `odd_one_out`,
`instruction_follow` — all score through `accepted_phrase` v2. Note the
signature: `score_accepted_phrase_key(answer_key, transcript)` takes **no
locale**. Phrase matching is locale-blind, and the probes show what that costs:

| Probe | Result |
|---|---|
| key `melon`, spoken `MELON` | **1** — case is normalised |
| key `melón`, spoken `melón` | 1 — exact match fine |
| key `melón`, spoken `melon` | **null** — no match |
| key `melon`, spoken `melón` | **null** — no match |
| key `el melon`, spoken `melon` | **null** — no article tolerance |

A null is not a wrong answer; it is no decision, which lands the response in
review rather than scoring it. For English that edge case is rare. For Spanish,
Portuguese and French it is the common case: speech-to-text routinely returns
unaccented forms, and a member who answers correctly would get no score and
would quietly fill the review queue instead.

Article tolerance is the same shape in a different disguise. In German,
Spanish and French an answer to "the opposite of X" arrives with or without an
article depending on the speaker, and today only the exact stored form matches.

## What this means for sequencing

The content work is real and still the highest-value content investment. It is
just second.

1. **Give `spoken_number` de/es/fr/pt vocabulary.** Self-contained, testable
   without any new content, and `score_spoken_count_key` already threads the
   locale through. Unblocks 30 items × 4 locales.
2. **Decide what `accepted_phrase` should normalise**, then make it so. Accent
   folding is the minimum; article tolerance is a judgement, because stripping
   leading articles could make a wrong answer right in some languages. This one
   is a measurement decision, not just an implementation: loosening a matcher
   changes what the instrument counts as knowing the answer.
3. **Then author the content**, locale by locale, and gate release on
   `bc_editorial.native_review_status.natively_approved` (migration `0144`).

## One framing correction

These five activities are **not uniformly translatable**, and the answer-key
shapes say so:

| Activity | Answer-key keys | Travels? |
|---|---|---|
| `target_count` | `count` | The answer is a number — the most portable of the five, once the scorer can read number words |
| `opposites` | `accept`, `primary` | Mostly; antonym strength and register shift between languages |
| `word_order` | `accept`, `primary`, `position_asked`, `reject` | Structure travels, the word list does not |
| `odd_one_out` | `accept`, `primary`, `reason`, `reject` | Carries a prose `reason` — per-language authoring |
| `instruction_follow` | `accept`, `primary`, `reject`, `suppressed` | Carries a `suppressed` phrase the member must not say — per-language authoring |

The riddle banks turned out the same way: what looked like four translations
were four independently authored sets. Expect that here too, and do not plan
the work as "translate 165 items".
