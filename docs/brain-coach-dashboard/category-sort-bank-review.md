# Category Sort bank review and controlled release

Category Sort is a Touch-only Thinking activity. The imported bank contained
1,200 active rows in German, English and Spanish, but only 200 distinct
payloads. The English import contains all 200 distinct exercises: 40 at each
of levels 1–5. The other 1,000 rows are exact payload copies.

The release migration reviews all 200 canonical English exercises against the
runtime contract and keeps the 1,000 copies closed. It verifies:

- card counts stay inside each level's configured range;
- every exercise has three supported rules and a 2–4 correct-answer switch;
- every referenced card resolves to one of the 72 active card assets;
- direct and semantic rules have the attributes needed for server scoring;
- each level retains exactly 40 distinct canonical exercises.

Runtime access is deliberately narrower than the reviewed bank: four distinct
English exercises at each level (20 total) are active. The remaining 1,180
rows stay inactive. `touch_thinking_pilot_v1` contains only Category Sort and
is enrolled only to the approved synthetic Development profile.

## Scoring contract

The client sends only `choices`, an ordered list of `card_id` and
`chosen_category`. The server uses the served payload and card assets to
derive correctness, rule switches and switch handling. It accepts only the
first choice for each served card, counts missing choices as incorrect, and
ignores client accuracy, flexibility, verdict and score fields.

The dashboard accuracy remains the activity's established composite: the
mean of card accuracy and rule-switch flexibility. Its activity score remains
the established 0–1000 weighting (60% card accuracy, 40% flexibility). Both
are now computed by the server.

This does not release the unreconciled bank, add languages, or widen any
existing area-based program.
