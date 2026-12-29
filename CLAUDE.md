# VYVA — Project Context for Claude Code

## Who and what

**Karim**, founder of Moka Digiteck SL (Tarifa, Andalucía). Working solo with
AI assistants — no separate development team. Supabase is the database and
Vercel is the deployment environment. Replit is out.

**VYVA** is a voice-first AI companion for seniors 65+. Deployments in
progress: Cruz Roja Alemana / DRK (Germany), Diputación de Zamora (Spain),
Telefónica partnership in development.

**No live users yet.** Nothing is user-facing in production. Breaking changes
are cheap right now — take advantage while it lasts.

### Working style

- Interpret direction and execute autonomously. Minimal back-and-forth.
- Low verbosity. Get to the point.
- Tell it straight — don't soften bad news about the codebase.
- Strong opinions welcome. Practical above all.
- Formal but relaxed.

---

## Stack and environment

Supabase Postgres · Express · Drizzle ORM · React · TypeScript/Vite ·
ElevenLabs (TTS) · OpenAI · Mem0 · Vercel (deployment)

**Repo:** `VYVA-b2c/vyva-2.0` on GitHub.

**Database:** Supabase, project `vyva-b2c-v2` (`atrcywgzhbylcwxzgskt`),
eu-west-1. **One database only** (decided 5 Dec 2026): no separate
Development/Production split while there are no live users. Seeds, smoke tests
and migrations run against it; synthetic rows are flagged (`is_synthetic`,
`dev-synthetic-*` profile ids) and kept. **Revisit before the first real family
signs up:** split into a separate Development project then.

`auth.users` is **empty** — Supabase Auth is not in use on the B2C side.
Authentication runs on `public.users` and `public.profiles`, both TEXT.
`auth.uid()` returns NULL in this database, so any RLS policy written against
it denies every request.

RLS is enabled on application tables and carries **zero policies** by design:
migration `0120_backend_only_rls_cleanup` dropped every policy in `public`
deliberately, so the anon and authenticated Supabase roles cannot read
application data directly. Authorisation lives in Express. Do not add policies.

### Where the database connection comes from

Production runs on Vercel. `DATABASE_URL` is a Vercel environment variable
holding the Supabase connection string. `server/db.ts` also accepts
`POSTGRES_URL`, `POSTGRES_PRISMA_URL` and `POSTGRES_URL_NON_POOLING` — the Vercel
Postgres integration names — in that order.

For any shell work, including an agent shell: copy `.env.example` to `.env` and
set `DATABASE_URL` to the Supabase pooler URL. `server/db.ts` says exactly this
in its own startup error. Once that file exists, migrations and content
checks can be verified from any shell.

Replit is out. Two dead leftovers from it are still in the tree and should be
ignored rather than followed: the `.replit` file, and the hostname `helium`,
which still has explicit handling in `server/routes/auth.ts:403` and two test
files. An `ENOTFOUND helium` error means `DATABASE_URL` is unset or stale —
create or fix `.env`. It does not mean the shell is the wrong one.

Never paste a connection string or service-role key into a chat window, a
commit, or an issue.

### Known pre-existing test failures — not yours, don't chase them

These fail on `origin/main` independently of any current branch. Verified.

- `realRouterParity.test.ts` — 2 side-effect mismatches
- `voiceContext.test.ts` — expects `health`, receives `wellness`
- `advisors.test.ts` — response shape mismatch
- `callback-onboarding.test.ts` — 500s, DB-connection-dependent
- `games.test.ts` — expects `garden`, receives `cake`

Roughly 42 further server test failures are purely the `127.0.0.1:1`
placeholder and resolve when run with a real connection.

If client tests fail en masse with missing `node_modules/tsx/dist/cli.mjs`,
run `npm ci` — dependencies drift after merging main.

### CI runs 3 of the 235 server tests. Check before trusting a green build

Found 8 Dec 2026 while placing a new guard, which silently did not execute.

`vitest.config.ts` builds the `server` project — `include:
["server/**/*.test.ts"]` — **only when `DATABASE_URL` is set**. CI does not set
it. What runs instead is the `brain-coach-core` project, whose include is
`server/lib/brainCoach/core/**/*.test.ts`: three files.

So 232 of 235 `server/**/*.test.ts` files never run in CI. That covers the
route tests, the consent gate, the abandon ordering test, the cognitive
assessment suites — everything written for the gaps closed in #1347–#1350 and
#1354. They pass locally with a real connection and are invisible to the
pipeline. A green `checks` job says the client, shared and migration suites
passed and says nothing about the server.

Two consequences:

- **A new server-side guard must be added to the `brain-coach-core` include**
  (and must pass with no database) or it is decoration. That project's comment
  says so at the point of use.
- **Don't read a green CI as server coverage.** Run the server suite locally
  with `DATABASE_URL` set before relying on it.

Not fixed here: switching the whole server suite on in CI would turn the ~42
placeholder failures above into a permanently red build, which needs the
connection story solved first, not a config flip.

### Typecheck

`npm run typecheck` is real now. It used to be `tsc --noEmit` with no project
argument, which resolves to the root `tsconfig.json` — a solution file with
`files: []` — and therefore checked **nothing** and exited 0 in silence. Every
"typecheck passed" on #1315 through #1333 was that silence. `server/` and
`shared/` had no config of their own either.

It now runs `tsconfig.app.json` and `tsconfig.server.json` through a per-file
ratchet against `typecheck-baseline.json`: **2,097 pre-existing errors across
297 files** (measured 8 Dec 2026, after #1362; it was 2,108 across 300), half of them in `server/lib/socialGameRounds.ts` (629) and
`shared/schema.ts` (434). A file may not gain errors, and a file with none must
stay at none. Takes about 90 seconds.

- `npm run typecheck:summary` — the worst files and commonest codes
- `npm run typecheck:raw` — unfiltered tsc output
- `npm run typecheck -- --update` — rewrite the baseline. Only to record a
  genuine reduction. Updating it to get a red build green defeats the check;
  the baseline is debt that predates the ratchet, not debt added after it.

**Read its exit code, not a pipeline's.** `npm run typecheck | grep … | head`
reports the exit status of the *last* command in the pipe, so a filter that
matches nothing looks identical to a pass. Cost real confusion on 8 Dec 2026:
a wrapper's `exit 0` was read as the ratchet's. Run it bare, or capture
`${PIPESTATUS[0]}`. On success it says so explicitly — `typecheck: no new type
errors. N pre-existing across M files` — so if that line is absent, the check
did not pass, whatever the shell reports.

**It cannot run in an agent session, and the failure looks like a branch
problem.** `prisma generate` needs `binaries.prisma.sh`, which the agent proxy
refuses with 403, so `@prisma/client`'s generated types never exist and tsc
reports around 26 errors in `src/lib/vyva-intelligence-service.ts` and
`server/routes/vyvaDemo.ts`. Found 10 Dec 2026 on #1397, where it first read as
a regression the branch had introduced; stashing showed the untouched branch
failed identically. Don't chase those, and don't claim a ratchet pass from such
a session — CI's run is the real one. Confirm a branch adds nothing by
inspecting the error list for your own files.

---

## Two separate systems — do not conflate them

### 1. Brain Coach — 13 games

Training and enjoyment. Played voluntarily, 3–5 minutes each. Four
member-facing pillars:

| Pillar | Games |
|---|---|
| Strengthen Memory | Face-Name Match, Story Builder |
| Train Reflexes | Dual Task Walk, Sequences, Rhythm Tap, Number Trails |
| Boost Intelligence | Category Sort, Spatial Navigator |
| Sharpen Senses | Listen Closely, Breath Garden, Scent Memory |

Plus Remember Later (prospective memory), Opinion Circle (social engagement,
unscored), Curious Minds (divergent thinking, unscored).

Each is grounded in a published paradigm — Number Trails is Trail Making,
Category Sort is Wisconsin Card Sorting, Face-Name Match comes from Harvard
Aging Brain Study work on associative binding.

**Two paths per game.** Each game still runs standalone on its own page, with
its own state and its own per-game tables — the legacy path, unchanged. The
engine path is additive: the engine picks the activity, level and content item
per slot, and the component only renders what it is handed and reports what the
member did.

- Programs/runner: `src/games/shared/BrainCoachProgramRunner.tsx` — its
  exported `WIRED` map is the registry of activities reachable through the
  engine. Two are wired (`number_trails`, `face_name_match`); the rest open on
  their own pages until they take the same two props.
- Session hook: `src/games/shared/useEngineProgram.ts`. Every exit goes
  through `leave()` — an unclosed session row stays open for good, because
  `startSession` mints a new row rather than adopting an orphan.
- Engine schema and seeds: migrations `0122`–`0124`.
- Contract: `src/games/shared/engineContract.test.tsx` — see the hard rule
  below. `remember_later` is deliberately unwired pending the time-target copy
  decision; the reason is recorded in `WIRED` itself.

### `area` and `category` are different columns with different jobs

Both sit on `bc_activities` and neither is a synonym for the other. Confusing
them has cost time twice, so: **`area` is load-bearing, `category` is
presentation.**

- **`area`** is what the engine routes on. `slotFiller.ts` calls
  `listActivitiesByArea(slot.area)` to choose an activity for a slot, and
  `getAreaLevel(profileId, activity.area)` to decide the level it is served at.
  Change an activity's `area` and you change which slot it fills and which
  level ladder it climbs. Five values in use: `memory`, `focus`, `thinking`,
  `words`, `calm`.
- **`category`** is the member-facing grouping and routes nothing. Four values:
  `memory`, `focus`, `logic`, `growth`.

They do not line up, deliberately. `breath_garden` is `area = calm` /
`category = growth`; `curious_minds` is `area = words` / `category = growth`.
So there are five areas and four categories, and an activity's category tells
you nothing about which slot will serve it.

The code's copy of the member-facing mapping is
`shared/brainCoachDashboard.ts` — `VOICE_ACTIVITIES`, `TOUCH_ACTIVITIES`,
`CATEGORY_LABEL`, `categoryOf()`. Keep it in step with `bc_activities.category`;
all 21 registered rows carry the right value.

**The internal keys and the member-facing labels differ, and that is
deliberate.** Karim's final mapping (7 Dec 2026) is applied: `CATEGORY_LABEL`
renders `logic` as **Thinking** and `growth` as **Curiosity & Wellbeing**. The
keys themselves stay `memory` `focus` `logic` `growth` — they are what
`bc_activities.category` stores and what the dashboard filters pass around, so
renaming them would be a data migration for a wording change.

Which means: don't "fix" an apparent mismatch between a `logic` key and a
"Thinking" label. `CATEGORY_LABEL` is the only place that mapping lives, and
`server/lib/brainCoach/dashboard/family.test.ts` pins it — that assertion is
one of the 232 server tests CI does not run, so change it locally with the
server project enabled or nothing will tell you it broke.

### Shared engine: 21 registered, 21 active — not the whole website catalogue

The six that were registered-but-inactive were released over 8–10 Dec by
migrations `0137`–`0142`; the controlled Touch memory batch later added three
more registrations. `bc_activities` now holds **21 rows, every one
`is_active = true`**, and only `breath_garden` has no content (procedural by
design).

Do not describe those 21 rows as the complete product catalogue. The website
Brain Coach catalogue separately has 16 active Touch-side experiences. Five
of them — `association_memory`, `story_recall`, `number_memory`,
`spatial_navigator` and `scent_memory` — are not in `bc_activities`.
`curious_minds` is present there as Voice-capable. Nine of the ten registered
Touch activities are wired into the shared Touch program runner; Breath Garden
is the exception. The canonical reconciliation is
`docs/brain-coach-dashboard/touch-catalog-reconciliation.md`.

**`docs/brain-coach-dashboard/content-library-status.md` is the canonical
ledger** for what is released and how much supply each activity has, per
locale. Read it rather than this file for inventory, and don't copy its numbers
back here — two places holding the same counts is how the 1,598/1,625 confusion
started. What stays here is the reasoning the ledger does not carry.

**Registering was never releasing, and that distinction still matters** even
though nothing is left inactive to demonstrate it. `0133` registered
`instruction_follow` and `odd_one_out` with `is_active = false`; their 27
en-GB items stayed unreachable until `0139` minted the pointer rows and the
`bc_activity_levels` entries. A future activity goes the same way: register,
then promote. Don't read the 18/18/18 above as meaning a registered key is
servable.

Two things that were easy to get wrong here, recorded so they are not
rediscovered:

- **`bc_activities.is_active` defaults to `true`.** Omitting it registers and
  releases in one step.
- **`scoring_type` must match the editorial scorer.** Both are
  `accepted_phrase`. Copying the neighbouring `opposites` row — which declares
  `accepted_answers` while its content uses `accepted_phrase` — would have
  added a fourth row to `scorer_contract_mismatch` on day one.

**A latent hole worth knowing.** `bc_content_drift` inner-joins
`bc_activities`, so a pointer row whose `activity_key` has no activity row is
invisible to the whole report. Today that hides nothing — verified zero orphan
rows — but promote content against an unregistered key and the drift report
will not see it. Register the activity first; that ordering is the reason this
migration came before any promotion.

### Pointer drift between `bc_editorial` and `bc_content_items`

Voice items are authored in `bc_editorial.voice_practice_items` and mirrored
into `public.bc_content_items` as pointer rows carrying
`payload.editorial_item_id`. Nothing reconciled the two sides, so a pointer
could outlive its editorial row's servability. 370 active story recall pointers
had; it was found by hand twice before migration `0130` made it a view.

`public.bc_content_drift` and `public.bc_content_drift_summary` report it.
Run the ratchet with `npm run check:bc-drift` (`-- --detail` to list rows,
`-- --update` to record a genuine reduction). Baseline:
`bc-content-drift-baseline.json`.

Live figures, verified 10 Dec 2026. Baseline total **417**, down from 819.

| Finding | Rows | What it means |
|---|---|---|
| `superseded_no_replacement` | 208 | **No levelled copy anywhere** — retiring the pointer removes the content. All `immediate_story_recall`, all English |
| `alignment_gap` | 208 | The same 208 rows, flagged for asserting a level the editorial row no longer holds |
| `active_activity_no_content` | 1 | `breath_garden`, procedural by design |
| `superseded_with_replacement` | 0 | **Resolved by `0132`** — the 162 rows that had levelled replacements were retired |
| `scorer_contract_mismatch` | 0 | **Resolved by `0136`** — the three declarations now match their editorial scorers |
| `missing_editorial_source` | 0 | Pointer references an editorial row that does not exist |

**A resolved finding is removed from the baseline, never zeroed.** Both
reductions took the key out of `bc-content-drift-baseline.json` entirely, so a
single returning row is "not in the baseline at all" and goes red at one row
rather than being absorbed by a stale allowance.

That is not a style preference — the allowance *was* stale for two days.
`0136` emptied `scorer_contract_mismatch` on 8 Dec and the baseline went on
allowing 78 of them until #1402 lowered it on 10 Dec, so in that window all 78
could have come back green. **A ratchet whose baseline outlives the fix is a
ratchet that is no longer holding anything**, and nothing warns you: the run
reports an improvement, which reads like good news. When a migration resolves a
finding, lower the baseline in the same PR.

`missing_editorial_source` follows the same rule for the same reason — it is
empty today, 0 unmatched, and has never been in the baseline. Don't add it with
a zero.

The view is **left-joined** (migration `0131`) and that is load-bearing. The
reference lives in JSON so no foreign key constrains it, and `0130`'s inner
join dropped a dangling pointer from every finding — which does not merely miss
it, it makes the per-activity counts *fall*, so the ratchet reports an
improvement and `--update` would bake the lower number in. Meanwhile
`listContentItems` still serves that pointer and the voice reader refuses it, so
the member gets a broken session. Two branches had to be guarded on
`editorial_id is not null` as well: with the editorial columns null,
`superseded_no_replacement` and `alignment_gap` both evaluate true and would
mislabel the dangling row. Verified by simulating one.

**The 162/208 split was the whole point, and it is why 208 are still here.**
The first group was cleanup and `0132` retired it; the second is a content
decision and remains open. An earlier reading of this called all 370 stale
duplicates, which would have deleted 208 items that exist nowhere else with a
level. Judge before retiring — that judgement is what saved these 208.

**Who can actually serve a drifted pointer.** Not the voice reader:
`ACTIVE_VOICE_QUESTION_SQL` joins on `i.engine_level = c.level`, which a null
editorial level cannot satisfy, so none of the 208 is reachable that way. The
**engine path can** —
`listContentItems` reads `bc_content_items` with no editorial join, and two
programs hold unpinned `immediate_story_recall` slots
(`studio_story_rehearsal_v1` level 2, `voice_practice_en_v1` level 1). At level
2 English the candidate split is 90 drifted to 30 clean, so that slot mostly
selects pointers the voice reader then refuses — a broken session rather than
wrong content.

**That exposure is real but so far unexercised, and the session rows are not
evidence of it.** `studio_story_rehearsal_v1` is `is_active = false` with zero
sessions. `voice_practice_en_v1` is active with 19 sessions, 5 completed — and
**all 19 were synthetic, across two synthetic profiles.** The 14 incomplete ones
were abandoned deliberately during testing, 10 at `reverse_digits` and 4 at
`target_count`; story recall ran and completed in the 5 that finished and never
appeared in the 14 that did not. At level 1 English, 21 of 38 active story
recall pointers were drifted, so an unpinned slot there would have hit one 55%
of the time — but none was served in those abandoned sessions. Migration 0160
later retired those shadow pointers; this is historical pilot context, not the
current content inventory.

Do not read 19/5 as a completion rate or 74% as dropout. It was misread that
way once already, as a product signal with a drift cause, and both halves were
wrong. These are test artifacts to inspect, not product statistics.

**`bc_activities.scoring_type` is metadata, not a scorer selector.** The
runtime contract is the editorial row's `scorer_key` and `scorer_version`.
Nothing in `server/`, `src/`, `shared/` or `scripts/` reads `scoring_type`, and
`server/lib/brainCoach/voiceScorerContract.test.ts` keeps it that way.

The three stale declarations are **fixed** by migration `0136` — `word_order`
and `opposites` now declare `accepted_phrase` and `target_count` declares
`spoken_count`, each matching the scorer its editorial rows actually use
(verified against the live view, 10 Dec 2026). They were reported for two days
before being corrected, which is the right order: because nothing reads the
column, a mismatch was never a runtime bug, only a lie in the metadata.

### The Voice library — editorial source behind a release gate

The largest content store in the project. Application code never reads it as a
standalone bank: `server/lib/brainCoach/voiceSessions.ts` reaches an editorial
row only through its active `public.bc_content_items` pointer and the complete
activity, version, level, locale, delivery and scorer gates.

**Query `bc_editorial.voice_practice_current` for authored-current supply and
the release-gated join in the canonical ledger for runtime supply. Never treat
the base table as availability.** At the 13 Dec 2026 reconciliation the view
held 5,688 current source rows out of 9,887 base rows, while the Voice reader
could serve 5,326 active pointer rows.

**No figure for this library belongs in this file.** Three different totals
have been written here in a week — 1,625, then 1,598, then 1,625 again — and
each was correct for a different question: items authored, items with a
`bc_activities` row, active pointer rows in `public.bc_content_items`, or rows
the view calls current. `0142` and `0143` then moved all of them again inside
one evening. Riddles and Curious Minds used to be described as separate banks;
they are promoted into this view now, so counting them separately double-counts.
Run the query, and say which of those four things you are counting.

Per-activity supply, released state and locales live in
`docs/brain-coach-dashboard/content-library-status.md`.

**Why browsers cannot read it.** Not a runtime problem. The schema has no `USAGE`
for `anon`, `authenticated` or `service_role` — deliberate, so the Supabase
REST API can never expose answer keys, and it should stay that way — but
Express connects through `pg.Pool` as the schema owner and reads only released
rows through the gated session query. All eleven Voice activities have level
rows and active runtime pointers across five locales.

**To wire it, promote into `public.bc_content_items`** — don't serve from
`bc_editorial`. That table is already wired, has levels and languages, and
`listContentServes` already tracks per-member exposure through
`bc_session_steps.content_item_id`. Keep the answer keys behind the wall.

**Identity, from migration `0125`.** `content_hash` (generated, over locale +
activity + prompt + answer_key) carries a partial unique index on servable rows
only: history may hold duplicate copies, but no item can be served twice.
`item_family_id` (generated, from version + activity + variant) groups an item
with its translations **within one version** — 790 families resolve to a
complete five-locale set. `variant` is not stable across versions, so it is not
an item key and row position does not correspond across locales; both mislead.
`voice_practice_version_audit` reports what a cleanup would destroy.

**Retired: the `distinct_details` scorer generation.** Story recall ran
`distinct_details` (v1, then v2) through version `2026-12-04.2`, then switched
wholesale to `role_responses` v3 in `.3`. Both still work — the dispatcher
handles `distinct_details` inline — but they are different *task designs*:
`distinct_details` reads the questions aloud inside the prompt, takes one free
retelling and returns only a count, and its CHECK constraint locks
`max_points = 2`, so it cannot express a level 1 or a level 5.
`role_responses` scores each detail separately, which tells you *which* detail
was lost rather than how many. For an instrument that exists to track change
that is decisive, so the last 160 `distinct_details` rows (32 stories × 5
locales) had their levels cleared and left `voice_practice_current`. The rows
remain as load history; the stories can be re-cut onto `role_responses` later
with their levels already decided. Don't reinstate a second story-recall format
without a reason — it would need a second rendering path in the component and
a second engine contract fixture, permanently.

**Do not delete the redundant rows.** Versions `2026-12-03.1`,
`2026-12-04.1`, `2026-12-04.2`, `2026-12-04.3` and `2026-12-04.5-uk-story`
hold zero servable rows between them, and an earlier reading of this file
called those 2,550 rows safe to retire. They are not:

- **11,287 of the 20,906 `voice_practice_scoring_cases` — 54% — reference
  them**, through an `ON DELETE NO ACTION` foreign key. The delete fails
  outright, and forcing it would destroy over half the scorer regression
  corpus, which is the only evidence the five scorers agree with their
  expected outputs.
- **125 story texts exist in `2026-12-04.2` and nowhere else.** They are the
  retired `distinct_details` stories, which is exactly the content that would
  be re-cut onto `role_responses` if that is ever wanted.

Nothing needs cleaning up. The duplication was never the problem — the
problem was having no way to tell which rows were current, and
`voice_practice_current` fixed that. Everything servable lives in
`2026-12-04.4` (1,220) and `2026-12-04.6-uk-editorial` (405); the rest is load
history that earns its place by anchoring the scorer corpus. Judge the library
by `voice_practice_current`, not by `count(*)`.

**`review_status` is not a review workflow field.** An earlier reading of this
file said "nothing here is reviewed, all 4,455 rows sit at
`review_status = 'editorial_prototype'`". That column is **pinned to that one
value by a CHECK constraint**, so it cannot record that anything was reviewed
and says nothing either way. Don't read it as a review signal, and don't try
to update it.

Review state lives in `public.bc_content_items` — `reviewed_at` and
`reviewed_by` on the promoted row. As of 6 Dec 2026, 1,168 voice rows are
promoted, `is_active = true` and stamped: 1,164 as `karim` and 4 as
`controlled-voice-pilot-2026-12-05`. The second of those is a process label,
not a person.

**That stamp is deliberate.** Karim confirmed on 6 Dec 2026 that he reviewed
those rows; the `karim` stamp is his own approval, not a promotion script
filling in whoever ran it. So this is not the `cc_item_bank` pattern, and the
1,168 promoted rows stand as approved content.

One distinction to carry forward rather than rediscover: owner approval is not
the same as native-speaker review. The sibling riddle bank still carries review
notes asking in each non-English language for a native speaker. That is fine
while there are no live users. Before DRK Germany or Diputación de Zamora see
this content, the de and es sets want a native reader, and fr/pt before any
deployment in those languages.

**Review the current rows, not the superseded copies.** Re-verified 10 Dec
2026: the German and Spanish native review is **100 story recall items each**,
and it is now unambiguous — `0132` retired the 38 superseded copies per locale,
so for de/es/fr/pt active and current are the same 100 rows and there is
nothing to tell apart. An earlier version of this file said 138 each, and
another said 414 across languages; both were wrong.

English is the exception: 328 active story recall pointers, 120 current, and
the 208 difference is the entire remaining drift baseline. There, and only
there, `bc_content_drift` is still how you tell a reviewable row from a
superseded one.

Per-locale supply for everything else is in the content ledger, not here.

**The reasoning-coverage gap is closed. Don't plan from the old version of
this section.** It used to say the five reasoning activities were 165 items,
all en-GB only, and that widening them was the main content gap. Migrations
`0145` (de, es) and `0146` (fr, pt) released all of them, so `word_order`,
`target_count`, `opposites`, `odd_one_out`, `number_sequence`,
`remaining_items` and `curious_minds` now carry content in all five locales.
`0147_bc_release_ai_reviewed_instruction_follow_locales` then closed the last
one, so **`instruction_follow` reaches all five locales too** — verified 11 Dec
2026: 72 en plus 60 each in de, es, fr and pt. No reasoning activity is
English-only any more. Per-activity supply is in the content ledger, not here.

**Two claims that were written here and are disproven — do not reinstate
either.** Both came from probing a scoring function in isolation, with input
the live route rejects:

- **"`spoken_number` knows English only, so `target_count` cannot be served in
  de/es/fr/pt and would throw."** False. `parseVoiceAnswer` requires a
  `spoken_count` answer to be a JSON **number**, the server passes the scorer
  `String(value)`, and `spoken_number` accepts a digit string before it
  consults locale vocabulary. All 240 non-English items score correctly through
  that contract — verified 11 Dec 2026, 60 of 60 in each of de, es, fr and pt,
  zero failures. What is English-only is `rawAnswerFromTranscript` in
  `src/voice/brainCoach/runner.ts`, whose `digitNames` array holds the English
  words only: a member saying a number word in another language yields `null`
  and the runner stages `transcription_failed`, which is a retry prompt, not an
  error and not a wrong score. Numerals work everywhere, and the Studio
  client-tool path works whenever it submits a structured number. That adapter
  also serves `kind: "digits"`, so Reverse Digits has the same limitation.
- **"An unmatched `accepted_phrase` answer is no decision and fills the review
  queue."** False. `voiceSessions.ts` coerces null to `0` for
  `instruction_follow`, `odd_one_out`, `opposites`, `spoken_riddles` and
  `word_order`, deliberately, because those banks have complete accepted-answer
  sets and no review path and raw answers are never persisted. So an accent
  mismatch is recorded as a **wrong answer**, not held. The accent sensitivity
  is real and the per-locale exposure is in the ledger; the fix is reviewed
  unaccented and `ss` variants through versioned editorial content, never a
  silently accent-insensitive global matcher, which would change what the
  instrument counts as knowing an answer for every locale and activity at once.

The lesson underneath both: **probing a scorer in isolation with input the
route rejects produces a false negative.** Exercise the route. Same shape as
the `timestamptz` round-trip trap recorded below, hit from the other side.

### Spoken Riddles are released in all five locales, with translated levels AI-reviewed

Migrations `0138` (en-GB) and `0142` (de-DE, es-ES, fr-FR, pt-PT) promoted the
whole 1,160-item riddle bank into `public.bc_content_items`: 232 editorial rows
and 232 active pointers per locale. Karim's decision of 10 Dec 2026 initially
accepted provisional machine-generated ordering so five languages could work
before the item-level review was complete. Migration `0150` replaces that
ordering with 928 owner-authorized item-by-item AI difficulty judgements.

**Content and runtime levels are owner-approved; independent native-speaker
certification is not claimed.** That distinction is carried in the data rather
than in a comment:

- `bc_editorial.riddle_bank_items.difficulty_confirmed` remains **false** on
  all 928 translated source rows and `review_status` is untouched. 0150 asserts
  `confirmed = 0`, so AI review cannot silently become native certification.
- 0150 pointers are stamped
  `owner_authorized_ai_level_review_no_independent_native_2026-12-11`.
- the reviewed distributions are de-DE `80/85/41/20/6`, es-ES
  `15/78/79/49/11`, fr-FR `55/80/51/36/10`, and pt-PT
  `79/86/40/23/4` across levels 1–5. These are review outcomes, not quotas.
- 0150 changes level metadata only. It copies prompts, answer variants and
  scorer contracts byte-for-byte from the active rows and verifies identical
  content hashes before committing.

**The four translated sets are original per-locale content, not translations of
each other or of the Spanish set.** Verified item by item against the source
workbook; corresponding positions hold unrelated subjects. An earlier audit
revision claimed de/pt mapped to Spanish by position and was wrong — the two
signals supporting it were artefacts of mechanically generated level columns
and a too-weak en-GB control. So there is no cross-locale item mapping, none is
recorded, and a reviewer package cannot be built by pairing positions.

**`PT-124` and `PT-125` store a primary answer absent from their own accepted
list.** That violates the CHECK and would score the intended answer 0. 0142
folds each row's own primary into its accept list — additive, cannot make a
wrong answer right, and it asserts the fold touches exactly 2 rows. Which side
is actually wrong is a Portuguese content judgement, still open.

**0142 is applied with no tracking row, like `0126`.** It was applied through
raw SQL rather than `apply_migration`, so `supabase_migrations.schema_migrations`
carries a row for 0138 and for the English releases that followed, and none for
this one. Judge it by its effects, as with `0126`. It is idempotent, so
re-running it is harmless but changes nothing.

It was renumbered twice while open — 0139, 0140, then 0142 — because the
English releases kept taking the next number. That was free only because there
was no tracking row to detach; the usual rule against renumbering an applied
file still holds everywhere else, and a duplicate prefix would have been
acceptable too.

Programmes `voice_practice_{de,es,fr,pt}_v1` carry the only three activities
with content in these languages (`opposites`, `target_count` and `word_order`
are en-GB only). **English has no riddle slot** — it was added and then removed
on 10 Dec at Karim's request — so en is the one locale where the riddles are
released but unreachable.

### `slot.level` is load-bearing in one runtime and inert in the other

Worth knowing before pinning anything. `voiceSessions.ts` honours it as a pin:
`c.level = coalesce($3::int, (select level from bc_member_area_levels …), 1)`
with `$3 = slot.level ?? null`. `slotFiller.ts` never reads it — the `Slot`
type does not even declare it — and always calls
`getAreaLevel(profileId, activity.area)`.

So the same key changes what a voice session serves and changes nothing on the
screen path. The riddle slots are deliberately **unpinned** for that reason:
pinning level 1 would strand 161 of each locale's 232 items on the voice path.

### 2. Cognitive Compass — the assessment

A recurring check-in that **measures**. Nobody plays it for fun. 12 tasks,
~15 minutes, currently wizard-only (tap and type).

**No shared tables, routes, or scoring between the two.** Games write to
per-game tables. The assessment writes to `cc_*`.

---

## Current state of Cognitive Compass

Established by audit, June 2026, and the English content audit in
`docs/audits/cognitive-compass-en-content-audit.md` (October 2026). Trust
these over older brief documents.

### The 12 live tasks — all active

1. `orientation` · 2. `story_recall_immediate` · 3. `fluency_semantic` ·
4. `fluency_phonemic` · 5. `digit_span` · 6. `similarities` ·
7. `clock_drawing` · 8. `story_recall_delayed` · 9. `mood_screen` ·
10. `sleep_energy` · 11. `function_iadl` · 12. `subjective_concern`

### Content inventory per language

The numbers below describe **Production**. Development does not match them, and
the gap is not cosmetic — see the next section before planning any work that
needs to run the assessment.

| Task | Items |
|---|---|
| Story recall | 120 |
| Similarities | 60 |
| Semantic fluency | 4 |
| Phonemic fluency | 3 |
| Orientation forms | 4 |
| Static tasks | 1 config each |

935 rows in `cc_item_bank` (audit predates the single-database decision; Production/Development copies below may no longer be distinct, verify before relying on it), all `is_active = true`, **none
reviewed**. Stories and similarities were LLM-generated and bulk-uploaded with
the admin "Skip admin review" checkbox, which defaults to on and stamps rows
`source = 'human_written'`. Production still carries that false label; the
Development copy is relabelled `ai_generated` with `reviewed_at/by` cleared
(still active so the runner works).

Export for review with `npm run export:cc-content` (`-- de` for another
language, `-- --out /tmp/x en` for a path outside the repo). **It writes to the
gitignored `.review-exports/` and refuses any destination git would track.** It
used to write into `docs/audits/` and end by telling you to commit the result,
which would have published the scoring key for the whole instrument — every
story's idea units, the similarities answer examples and rubric, the
semantic-fluency acceptable-response reference. No such blob ever reached any
ref (verified), so that was a latent hazard, not an incident.

The refusal lives in `scripts/exportGuard.mjs` and is the real protection, not
`check:content-exposure` — see the blind spot recorded under the answer-key
hard rule below.

### Development has no story or similarities content — the assessment cannot run there

Verified 6 Dec 2026 against `vyva-b2c-v2` by direct query. Development's
`cc_item_bank` holds **35 rows in total**, not 935:

| Task | Items in Development (every language) |
|---|---|
| `fluency_phonemic` | 3 per language, 15 total |
| `fluency_semantic` | 4 per language, 20 total |
| `story_recall_immediate` | **0** |
| `story_recall_delayed` | **0** |
| `similarities` | **0** |

Readiness requires story recall ≥ 1 and similarities ≥ 4 per language, so
**all five languages fail readiness** and no check-in can be started in
Development. `cc_sessions`, `cc_task_responses` and the rotation forms confirm
it: 20 active orientation forms, and zero sessions or responses ever recorded.

Consequences for planning, which cost an hour to rediscover:

- Any change to the runner, item selection or scoring is **unverifiable
  end-to-end in Development** until story and similarities content exists
  there. Unit tests against synthetic item lists still work.
- Every row in the bank is `difficulty_tier = 1` and every `item_family_id` is
  null, so a tier- or family-aware change has nothing to act on today and
  cannot be shown to work.
- The content pipeline rule still applies: anything AI-generated lands
  `is_active = FALSE` and needs human review. Seeding this is a content
  decision, not a coding task — do not bulk-activate to unblock a branch.

Trust a direct query over this table and over any older brief.

### The runner must not hand the member the answer (Stage 0, 8 Dec 2026)

Every scoring key in the instrument used to reach the browser — not drawn on
screen, but in the JSON the page fetches, so devtools or a proxy read it. The
worst case was `story_recall_delayed`, which sent the story's `idea_units` to
the very page asking the member to recall it without looking back. Same bug
class as the Brain Coach rule *the engine serves, the client renders*, which
has a contract test; Cognitive Compass had none.

`shared/cognitiveAssessmentRedaction.ts` is that contract. It strips
`idea_units`, `abstract_answer_examples`, `concrete_answer_examples`,
`scoring_rubric`, `acceptable_responses_reference`, `target_times`,
`target_time_options`, `forward_trials` and `backward_trials` **recursively**,
because `similarities` nests its four
items' content a level down — a top-level strip misses the rubric, which is
the largest answer key in the payload.

**Applied at the response boundary ONLY, and that is load-bearing.**
`cc_session_served_content` pins the task as served and `scoreWithServedContent`
scores from that pin, so the pin must keep the full content. Redact before the
pin is written and the server deletes the key it needs to score with.
`runnerTaskFromPin` is deliberately un-redacted because it feeds scoring as
well as the response. The route test asserts the pin still contains every
stripped key; moving the redaction one statement earlier fails that test and
nothing else.

Two keys were checked rather than assumed, against a recursive walk of every
key at every depth in the live database:

- `one` / `two` under `similarities` sit **inside** `scoring_rubric`, so they
  go with their parent. Not siblings of `pair`.
- `orientation.items[].expected` is non-null on all 100 rows but is a
  **symbolic resolver token, not an answer** — 100 rows hold 20 distinct
  values, all matching `^[a-z][a-z0-9_]*$`. The answer is derived at scoring
  time from `now`, timezone and profile.

`scoring_config` never leaves the server: `runnerTaskBase` omits it, so
`letter_examples_*`, `category_examples` and `target_time_options` are
unreachable by this path. The route test asserts that rather than assuming it.

**`digit_span` Stage 0b is live.** Migration `0135` is applied (tracking row
`20261209074055`) and #1374 merged on 10 Dec, so the route, the client and the
table are all in place and the caveat that used to sit here — "do not deploy
the route/client half before 0135" — no longer applies. The session payload
strips both complete ladders. `POST /current`
issues or replays one durable trial, and `POST /answer` scores the raw digits
against the immutable pin without storing the answer. Progression is rebuilt
from server-issued rows only: correct advances, the first failure uses the
second sequence at that length, and the second failure changes direction or
ends the task. The generic response save ignores client digit history and
persists only the server-derived summary.

**It was validated against a real deployment, not just its tests**, and that is
why it merged: an ephemeral HTTPS deployment over an isolated Postgres 18
database, through the actual Express auth middleware and router. Replay
returned the same trial; a wrong answer forced the same-length retry with the
*second* sequence; duplicate consume returned `alreadyAnswered`; a never-issued
UUID 404'd; forged client progression was ignored; the run completed forward
span 9 and backward span 8 with 15/15 trials answered; and all 22 distinct
sequence values were checked absent from the saved response. The route tests
mock the pool, so they prove the statements issued and not what Postgres does
with them — the same gap recorded for the abandonment path below. This one was
closed.

### Key tables

`cc_task_definitions` · `cc_item_bank` · `cc_rotation_forms` ·
`cc_sessions` · `cc_task_responses` · `cc_user_consents` ·
`cc_program_enrollments`

**Raw SQL, not Drizzle.** `shared/schema.ts` has no `cc_*` definitions.
Deliberate architectural split — don't "fix" it without asking.

### Where the code lives

- Migrations: `migrations/0050–0053_cognitive_compass_*.sql`, `0060`, `0062`,
  `0105` (scoring_config alignment). Series currently ends at `0143`
  (`0122` Brain Coach engine schema, `0123` content seed, `0124` program seed,
  `0125` voice item identity, `0126` activity delivery + voice levels,
  `0127` response review flags, `0128` served-content pin, `0129` story scorer
  non-answers, `0130` content drift report, `0131` dangling-pointer reporting,
  `0132` superseded-pointer retirement, `0133–0134` inactive voice activity
  registration assertions, `0135` authoritative digit-span trial state,
  `0136` scorer-declaration correction, `0137` staging for
  `instruction_follow`/`odd_one_out`, `0138` English riddles released,
  `0139` English `instruction_follow`/`odd_one_out` released, `0140` numeric
  voice scorer, `0141` English numeric activities released, `0142` Curious
  Minds participation + translated riddles, `0143` Instruction Following
  broadened).

  Nine of those ten landed on 10 Dec. **If this list looks short against the
  directory, trust the directory** — it went stale twice in one evening while
  the PR that wrote it was open.

**Duplicate prefixes are real and are not a problem to fix by renumbering.**
Four numbers carry two files each: `0126` (`activity_delivery_and_voice_levels`
+ `brain_coach_voice_activities_registered`), `0127` (`cc_response_review_flags`
+ `brain_coach_family_digest`), `0128` (`cc_session_served_content` +
`bc_activities_category`) and `0142` (`bc_release_curious_minds_participation`
+ `bc_release_translated_spoken_riddles`). Supabase tracks migrations in
`supabase_migrations.schema_migrations` by **timestamp version, not filename
prefix**, so a duplicate prefix is cosmetic and renumbering an applied file
would only detach it from its tracking row. Verified 8 Dec 2026: the first six
are applied; the `0142` pair is applied too, though only one of them has a
tracking row — see the riddle release section above.

The `0142` collision is a worked example of why chasing the next free number is
not worth it. That release was renumbered 0139 → 0140 → 0142 on 10 Dec because
three English releases merged while its PR was open, each taking the number it
had just claimed; the fourth collision was left alone. On a single-maintainer
repo shipping several migrations an hour, the prefix is a label, not an
ordering.

**One exception worth knowing.**
`0126_brain_coach_voice_activities_registered.sql` has **no tracking row under
its own name**, yet all seven activities it inserts are present in
`bc_activities` — it was applied out of band. This is the `db-sync.mjs` hazard
warned about below in practice: judge a migration by its effects, not by the
tracking table. Don't re-run it expecting a change (it is
`on conflict do nothing` anyway), and don't renumber it.

That file is also where the three stale `scoring_type` declarations came from:
it writes `count_match` for `target_count`, `accepted_answers` for `opposites`
and `ordered_tokens` for `word_order`, none of which matched the editorial
scorers those activities use. Migration `0136` corrected them and
`scorer_contract_mismatch` is empty — but `0126`'s own text still says the
wrong thing, because an applied migration is never edited. Read the live
column, not this file.
- Readiness: `server/lib/cognitiveAssessmentReadiness.ts`
- Runner API: `server/routes/cognitiveAssessment.ts`
- Runner UI: `src/pages/CognitiveAssessmentRunnerPage.tsx`
- Scoring: `shared/cognitiveAssessmentScoring.ts` — the only scorer. The server
  scores every response on save from the content it served; clients send raw
  answers only. Voice must go through the same function.
- Trends: `server/lib/cognitiveAssessmentTrends.ts`
- Report UI: `src/pages/CognitiveAssessmentReportPage.tsx`
- Admin upload validation: `shared/contentBulkUpload.ts`

---

## Open issues — ranked

**1. Resolved — the game layer exists; the tracking table under-reports.**
Verified 29 Nov 2026 against `vyva-b2c-v2`. All ten tables previously listed as
possibly unapplied are physically present, `cognitive_session_index` included.
Verify object existence directly; do not trust `db-sync.mjs` output.

The remaining UUID mismatch is limited to 24 per-game `*_sessions` and
`*_user_state` tables scheduled for phase 1 removal. The three surviving
assessment tables — `cc_program_enrollments`, `cc_sessions` and
`cc_user_consents` — were converted to `user_id text references
profiles(id)` in migration `0121_cc_user_id_canonical`. The five
`cognitive_*` tables are also deferred to phase 1.

**2. Scoring — moved into one module (`cc_scoring_v2`), gaps remain.**
Orientation, similarities, clock, fluency, digit span and questionnaires are now
scored for correctness on the server (migration 0105 aligns `scoring_config`).
Still open: story idea units are the legacy word-dump lists (scored, but
`needs_review`); semantic fluency has no validity lists (`needs_review`);
similarities match against the flawed example lists (unmatched answers held for
review).

**The review queue is now readable** (#1349). The reason nothing read
`needs_review` was that there was nothing to read it with: the whole scoring
result — `score`, `max_score`, `scoring_method`, `scoring_version`,
`needs_review`, `scoring_flags` — lives inside the `response_data` JSONB, and
`cc_task_responses` has ten columns and had no index on any of it. `threshold_met`
is not even a field; it is a string pushed into the `flags` array.

Migration 0127 promotes `needs_review` to a **generated** column (so it cannot
drift from the JSONB the scorer owns, same reasoning as 0125) with a partial
index, and adds a `jsonb_path_ops` GIN index over `scoring_flags`.
`GET /api/admin/cognitive-assessment/review-queue` reads the queue, or one
named flag with `?flag=`. Read-only on purpose, and two things follow from that:

- **What a human does about a flagged response is still undecided.** The three
  things that set the flag — an unmatched similarity answer, a served-content
  mismatch, a scoring error — each need a content or scoring decision first.
  Adjudicating from the queue is a separate change.
- **What acts on a PHQ-2 `threshold_met` is Karim's decision, not a coding
  task.** A PHQ-2 at threshold is a positive depression screen; inventing who
  gets notified, in what words, under what consent would break both the
  wellness positioning and the no-invented-norms rule. `function_iadl` and
  `subjective_concern` carry the same question. `?flag=threshold_met` makes
  those rows findable and countable and decides nothing.

Not verifiable end to end: `cc_task_responses` holds zero rows and cannot gain
any until the Development content gap below is closed, so the queue has nothing
to display and no admin UI was built on it.

**3. Content unreviewed and unpaired, and absent entirely in Development.**
All Production rows active without review; `item_family_id` is always null so
cross-language equivalence can't be checked. Development has no story or
similarities items at all, so every language fails readiness — see the section
above. Fix the content gap before the selection work below, because nothing
there can be verified end to end until then.

Item selection also ignores difficulty tier and prior exposure, but these are
two different problems and only one is a bug:

- **Prior exposure is a bug, and now unblocked.** `stablePick` hashes
  `sessionId:taskId:language` and takes it modulo the pool size, so an item a
  member saw last month can come round again at the birthday rate. Controlling
  that is the whole reason the item bank exists (locked decision 2).

  The scoring path that had to be pinned first **is pinned** (#1350, migration
  0128). `cc_session_served_content` holds one write-once row per
  (session, task) with the content as served; selection therefore runs once per
  check-in, on the session-create fetch, and every later fetch replays it.
  `scoreWithServedContent` reads that pin and no longer derives; a missing pin
  is held with `served_content_missing` rather than scored.

  Two things that cost time to work out, so don't re-derive them:

  - **Pinning by id would not have been enough.** An item's `content` is
    editable — the content pipeline exists so AI-written items get reviewed and
    corrected — so an id stops meaning a fixed prompt. The snapshot is the
    authority; the ids are provenance.
  - **`similarities` recorded nothing at all.** It serves four items via
    `itemBankIds` and sets `itemBankId` null, while `cc_task_responses` has one
    `item_bank_id` column. So its four prompts were unrecoverable, and its
    mismatch check was *vacuous*: the predicate needs both sides non-null and
    both were null, so `served_content_mismatch` could never fire for the one
    task that produces the `unmatched_answers` review flag.

  What remains is the exposure-aware selection itself: when pinning, exclude
  items this member has been served before. `cc_session_served_content.item_bank_ids`
  carries a GIN index for that query. It is safe now in a way it was not
  before — with re-derivation, history at score time is not history at serve
  time, so a history-dependent `stablePick` was guaranteed to diverge.
- **Difficulty tier is a product decision, not a fix.** There is no per-member
  tier anywhere in the schema, and `cc_item_bank.difficulty_tier` is 1 on every
  row. Adapting difficulty to the member breaks cross-session comparability
  outright; holding it constant is defensible but still picks a tier for each
  member. Don't invent a ladder — this needs deciding first.

### Resolved — do not re-investigate

- **A saved report reads as of itself** (#1348). `/reports/:sessionId` renders
  an older check-in, but `CognitiveAssessmentReportPage` always fetched
  `/api/cognitive-assessment/history`, which is the latest window — so
  `baselineBands`, `trendPoints`, `domainTrends` and `taskSignals` on a saved
  report came from checks that happened **after** it, including ones that moved
  the range the report claimed to sit in. Found by Codex on #1342, which fixed
  only the instance that branch introduced.

  `/history` now takes `asOf=<sessionId>` and cuts the window there, so the
  trends module needs no change: it already reads the last of whatever it is
  given. The cut had to be server-side, because the 24-session limit and the
  band arithmetic apply to the window — filtering client-side would leave the
  bands computed from the wrong population and merely hide the rows.

  Four details worth not relitigating. The cut is row-wise over
  `(completed_at, id)`, because two checks can share a timestamp and a
  timestamp alone is not a total order. **The cut's own timestamp is read
  inside SQL from the session id and never passed in** — see the trap below.
  An `asOf` that names no completed check of that member's gets the empty
  payload, never the latest window — answering a cut request with uncut data is
  the original bug wearing a parameter. And the response echoes
  `asOfSessionId`, which the page checks against the session it is rendering: a
  server that ignores `asOf` answers null and the page draws no trend rather
  than the wrong one.

- **A `timestamptz` that has been through Node cannot be used as a bound on
  itself.** Found by Codex on #1348 and worth carrying beyond this route.
  Postgres `now()` writes microseconds; the `pg` default parser returns a
  JavaScript `Date`, which holds milliseconds. So `.123456` comes back
  `.123000`, and as a `<=` bound that value is *less* than the row it came
  from — the row is excluded from its own window. Here that made a saved
  report describe the previous check while still naming itself, silently.

  Read such a value in SQL from its key, or carry it as text. A value that is
  never read cannot be truncated on the way.

  The verification lesson is the sharper one: an earlier Postgres check of this
  same cut passed, because the timestamps were literals inside the SQL and
  never crossed the driver. **Verifying the statement is not verifying the
  round trip.** Where a value's precision matters, the check has to include the
  trip through Node, or the guard has to make the trip impossible — which is
  what the test asserts now: no `Date` and no timestamp string may reach the
  window query's parameters, and the cut query may not return `completed_at`.

- **The premature trend display is fixed** (#1342). The band called a check
  "above" or "below recent usual range" from three earlier checks using their
  raw min–max. Under exchangeability a stable member lands outside the min–max
  of n priors with probability exactly **2/(n+1)**, so at n = 3 the verdict was
  wrong half the time — and `primaryPracticeKey` picks the first `below` band
  as what to suggest the member practise, so the noise chose the advice.

  Bands are now directional only from 19 earlier checks (2/20 = 10%); below
  that they report `context`, which shows the range and no verdict. The band
  window is separate from the display window and wider (24 vs 12), because the
  route loaded 12 sessions and the payload sliced to 12, which would have left
  the directional statuses unreachable. "Baseline ready", "Baseline ready for
  future comparison" and "Complete baseline" all claimed a baseline from a
  single check-in and now describe coverage instead.

  `MIN_PRIORS_FOR_DIRECTION` in `server/lib/cognitiveAssessmentTrends.ts`
  carries the arithmetic. Raising it is safe; lowering it needs a different
  statistic, not a different constant.

- **Migration 0062** is applied and verified. `interaction_logs_outcome_check`
  contains `REMINDER_QUEUED`, `REMINDER_SKIPPED`, `TEST_REMINDER_QUEUED`
  alongside the original five outcomes. Earlier audits reporting it missing
  were run from a shell with no database access.

- **The abandonment write path exists** (#1333). `POST
  /sessions/:sessionId/abandon` sets `abandoned` and `coalesce`s
  `abandon_task_id`, never over a completed row;
  `src/hooks/useAbandonCognitiveAssessment.ts` reports it on `pagehide` and on
  unmount with `keepalive`. A reload also fires `pagehide` and
  `sessionStorage` survives it, so `reactivateIfAbandoned` clears the flag
  before the session read on load and again inside the `/responses`
  transaction — otherwise a member who reloaded would be refused at
  `/complete`, which filters `abandoned = false`. Covered by
  `server/routes/cognitiveAssessmentAbandon.test.ts`, which asserts that
  ordering. **Still unverified:** the SQL semantics against the database
  itself. The route tests mock the pool, so they prove the statements issued,
  not what Postgres does with them.

---

## Licensing status

| Instrument | Status |
|---|---|
| PHQ-2 (`mood_screen`) | **Public domain.** Pfizer released the PHQ family. No permission needed. Keep attribution. |
| Lawton IADL (`function_iadl`) | GSA holds copyright. Verify commercial terms. |
| `wechsler_logical_memory_adapted` | Cosmetic only — stories are original content. Renamed to `narrative_recall_idea_units` in migration 0105. |
| Sunderland (clock drawing) | Scoring method reference, not reproduced items. Fine. |
| Word lists (CERAD / RAVLT) | Not sourced. Licensing conversation in progress. |
| Digit span sequences | Provenance undocumented. |

---

## Immediate task

**Build the voice input path for the assessment** — after the fixes in the
content audit §7 (pipeline, shared scoring, selection).

`supports_voice` is `true` on every task definition, but the runner only uses
the wizard path. **Additive.** The wizard path stays. Both modes run the
identical task sequence and write identical `cc_task_responses` rows.

Reuse the existing Web Speech API pattern from Story Builder's retell phase
and the `DualInput` component built for Curious Minds. Don't build new
dictation plumbing.

---

## Hard rules

**UID discipline — non-negotiable.**

- The canonical user identity is `public.profiles(id)` (TEXT). Every login path resolves to it.
- New tables: `user_id text not null references public.profiles(id) on delete cascade`.
- Never reference `auth.users(id)` in Replit Postgres. The `auth` schema is Supabase-only and is not
  guaranteed to exist here. Tables still on the old rule: 0070, 0071, 0075 (pending review).
- Never mix UUID and TEXT user ids in one join; cast explicitly (`user_id::text`) where a legacy UUID
  column has to meet `profiles.id`.
- Access control lives in Express (`requireUser` + domain access checks), not in RLS, for this database.
- Run a UID audit before any merge touching a table with a `user_id`.

**Migrations.** Additive only. Never edit an applied migration — write a new
one. Single database: apply directly, verify the result. Note that
`db-sync.mjs` can silently skip migrations when the tracking table believes
it is current — verify constraints directly rather than trusting its output.

**Member-facing language.** This is a measurement instrument, and age-based
stereotype threat measurably depresses cognitive test performance. The copy
is part of the instrument.

Never use: *test, score, correct, wrong, assessment, performance, failed,
normal, abnormal, pass, fail, risk score*, or any age reference.

Use instead: *check-in, tracking signal, change since last check, areas
checked, coverage, context*.

Frame as maintenance, not demonstration. "Let's keep things sharp" beats
"let's see how well you do."

Standing disclaimer where appropriate: *Tracking signals are not a diagnosis.
They are intended to support reflection and better conversations with a
healthcare professional.*

**Scientific integrity.** No invented norms, cutoffs, sensitivity figures or
citations. Every scientific claim either carries a verifiable source or is
labelled explicitly as product-design rationale. Positioned as wellness, not
a medical device — EU MDR registration is a later-stage decision.

**Content pipeline.** AI-generated content lands `is_active = FALSE` and
requires human review before activation. Read RLS policies filter on
`is_active = TRUE`. The admin review surface already exists — extend it
rather than building a second one.

**Answer keys never enter this repository.** It is public, and a deletion does
not undo publishing: GitHub keeps the blob and the pull-request ref until
Support purges them. This rule was already written down when answer-bearing
content reached the tree three times (#1256, #1326, #1329), so it is now
enforced by `npm run check:content-exposure`, which CI runs before anything
else. If it fires, move the content to private storage or to the `bc_editorial`
schema in Development — do not widen its allowlist to get green.

**That check has a measured blind spot: it does not cover Cognitive Compass
content at all.** Verified 8 Dec 2026 by running `findSignals` over a fixture
carrying the real key names. None of `idea_units`,
`abstract_answer_examples`, `concrete_answer_examples`, `scoring_rubric`,
`acceptable_responses_reference`, `target_times`, `forward_trials` or
`backward_trials` is in its `SIGNALS` list, so a committed `cc` export passes
green. Two reasons not to simply widen the list:

- **It could never cover all of it by key name.** A story's text sits under
  `body` and `title`. Those cannot be signal words without firing on every
  file in the repository.
- **Widening it would turn CI permanently red on applied migrations.**
  `migrations/0050_cognitive_compass_foundation.sql` carries, as JSON values
  inside `content_static`, the complete digit-span forward and backward trial
  sequences, the four clock-drawing target times, the phonemic letter examples
  and the semantic category examples. `0051` and `0105` carry more. These are
  applied, public and may not be edited, and a delete would not undo
  publishing — so they are a **standing exposure awaiting Karim's decision**
  (the remedy is a Support purge, per
  `docs/security/github-history-purge-request.md`), not something a signal
  list should be made to fail on.

So for `cc` content the destination refusal in `scripts/exportGuard.mjs` is
the protection that actually holds. Treat the exposure check as a net under
the tree and the guard as the lock on the door.

**Two ways that lock can be picked, both found by review on #1369 and both
closed — don't reintroduce either.** Each was reproduced on a scratch
repository before being fixed, and each has a mutation case in
`scripts/exportGuard.test.ts`.

- **Ask about the file you are writing, never a probe.** The first version
  checked a hidden `.exportguard-probe`. An operator ignore rule of `.*`
  matches that probe while leaving `cc-content-export-en.json` perfectly
  trackable, so the guard answered "gitignored" for a committable directory.
  `classifyDestination` now takes the real filenames and **throws** if given
  none, so there is no default to fall back to.
- **Resolve symlinks on both sides before comparing paths.** `--out /tmp/x`
  where `/tmp/x` links to `docs/audits` compares as outside the repository
  while `writeFileSync` follows the link into the tracked tree. Resolution
  starts from the deepest existing ancestor, because the destination usually
  does not exist yet.

One lesson beyond this guard: the injected-double tests passed both bypasses,
and the scratch-repository test is what caught that `isIgnored` was asking
whichever repository the process sat in rather than the one whose root had
just been compared. **Doubles prove the logic; only the real call proves the
wiring.** Same shape as the `timestamptz` round-trip trap above.

**The engine serves; the client renders.** On the engine path an activity
renders the values the engine served, adds nothing the engine did not serve,
touches no legacy per-game table, and puts no verdict in its trace — the
server scores from the content item it served and discards anything the client
sends. This bug has shipped six times in six disguises (#1319 ×4, #1322's
study-duration override and its injected distractors, Remember Later's
`matches_rule` gate), so it is enforced by
`src/games/shared/engineContract.test.tsx`, which imports the runner's `WIRED`
registry rather than copying it. **Wiring a new activity requires a contract
fixture there, or the suite fails.** A fixture declares phases: assert in the
phase where the served value is on screen, never after driving the round, and
prove a new assertion catches something by making it fail before trusting it.

**A guard is not verified until it has failed on purpose.** Three checks
shipped in a row claiming coverage they did not have — the content gate could
not read YAML or CSV (#1334), the typecheck ratchet failed open and reported
every file improved when tsc crashed (#1335), and the contract test passed
with the exact regression it was written for (#1336). All three were verified
by running the check and seeing it green, which proves nothing. Before
claiming a gate works, break the thing it guards and watch it go red.

---

## Design decisions already locked

Six decisions for Cognitive Compass. Don't relitigate without reason:

1. **Task selection** — 8 cognitive + 4 whole-person modules
2. **Practice effects** — hybrid: item banks for high-signal tasks, rotation
   for the rest
3. **Voice biomarkers** — not in v1. Acoustic feature capture needs VAD and
   an audio-quality gate first, plus separate explicit consent
4. **Clinical report** — 1-page PDF, VYVA composite plus an approximate
   MoCA-equivalent band, no interpretations. The clinician interprets
5. **Regulatory** — wellness positioning now, MDR later
6. **Structure** — single anchored weekly session

### About the brief documents in `/docs/`

Earlier briefs may describe a leaner task set — word lists replacing story
recall, several tasks dropped. That design was written before the audit
revealed the full system was already built. Where a brief and the database
disagree, **the database is correct.**
