# Codex brief: wire the dashboard, family page, digest and scoring to the whole Brain Coach module

> Amended 6 Dec 2026 by the "one store, mapped categories" decision below. Read the Decision section first.

## Decision (6 Dec 2026, corrected)
**One system of record: the B2C engine (`bc_*`) for touch and voice.** The voice library already lives in this database, in
schema `bc_editorial` (not `public`), and is the source to promote. Do **not** import anything from B2B
(`B2B-Vyva/OS-final`, project `pefiqjlsfvihxesjptay`): its small template bank (en/es, 624 records) is a different, much
smaller thing. B2B stays untouched; do not write to it or call its APIs.

### Voice library in `bc_editorial` (counted 6 Dec 2026)
- `voice_practice_items` 4,455 (reverse_digits 3,265; immediate_story_recall 1,085; target_count 30; word_order 30;
  opposites 18; odd_one_out 15; instruction_follow 12), five locales (en-GB, de-DE, es-ES, fr-FR, pt-PT), all
  `review_status = 'editorial_prototype'` (none human-reviewed). Only reverse digits and story recall exist outside en-GB.
- `riddle_bank_items` 1,160 (232 per locale, pending native review); `curious_minds_items` 455 (91 per locale).
- `voice_practice_scoring_cases` 20,906 synthetic replies (0 scorer disagreements); `voice_audio_source_items` 126;
  `voice_practice_seeds` 55.
- Nothing in `server/`, `src/` or `shared/` reads `bc_editorial`. Scorer keys (`ordered_tokens`, `distinct_details`,
  `role_responses`, `spoken_count`, `accepted_phrase`) match the ones `voiceSessions.ts` already uses.

### Categories
The voice categories are the family page's: **Memory, Focus, Logic, Growth** (`bc_editorial.voice_activity_categories`, 11 rows:
Memory = story recall, reverse digits, word order; Focus = target count, instruction follow; Logic = number sequence, odd one out,
opposites, remaining items, spoken riddles; Growth = curious minds). **Keep these as the member/family-facing categories.**
Engine touch areas map onto them: memory → Memory, focus → Focus, thinking → Logic, words → Growth, calm → Growth
(confirm calm with product). Keep this mapping in one constant.

### Added work for this decision
- Promote `bc_editorial` items into `bc_content_items` / `bc_activities` through a reviewed, additive migration or script:
  inactive until human review (`CLAUDE.md` content-pipeline rule). Keep locale, version and review status; do not activate
  `editorial_prototype` rows. Reconcile the 2 placeholder rows already in `bc_content_items` for reverse_digits/story recall.
- Register the missing voice activity keys (`odd_one_out`, `instruction_follow`) alongside the existing stubs.
- Add a review surface or script to flip items to reviewed per locale; the existing admin review surface is extended, not duplicated.
- Do not import B2B session data, assignments or programme definitions.

## Where we are (verified)
Two paths exist for Brain Coach activities:
1. **Engine path (screen)**: `BrainCoachProgramRunner` + `src/games/shared/engineSession.ts` → `/api/brain-coach/sessions` →
   `bc_sessions / bc_session_steps / bc_step_details`. Server scores from the content served; clients send a trace, never a score.
   Engine content exists and is active for: `dual_task_walk`, `listen_closely`, `number_trails`, `face_name_match`,
   `remember_later`, `category_sort` (plus `reverse_digits` and `immediate_story_recall`, 2 items each). Programs
   `memory_and_focus` and `calm_and_clear` are active (`needs_screen = true`). `breath_garden` is registered with zero items.
2. **Legacy path**: games call `gameData` (`src/games/shared/gameDataApi.ts`) and write per-game tables, clients post their
   own `accuracy_pct`. **Nothing from the legacy path reaches `bc_*`.**

The dashboard (`/api/admin/brain-coach-dashboard`), the family page (`/api/caregiver/brain-coach/:profileId/voice-practice`,
`src/pages/CaregiverVoicePracticePage.tsx`), and the weekly digest (`server/lib/brainCoach/dashboard/familyDigest.ts`, Monday
sweep in `api/cron/operations.ts`) read **only `bc_*`**. So they see engine sessions in both modes, and nothing else.

## Goal
Every Brain Coach activity a member plays shows up in the dashboard, the family page and the Monday digest, scored
server-side, with no client-supplied scores.

## Work
1. **Prove the engine path end to end first.** Run a screen program (`memory_and_focus`) as a test member through the real
   routes. Confirm the session appears in `GET /api/caregiver/brain-coach/:profileId/voice-practice` and in the digest builder
   (`buildDigest`). Fix anything that assumes `mode = 'voice'`. The family page route and copy are named "voice practice":
   rename user-facing copy (all 5 languages, `src/i18n/voicePractice.ts`) to "practice" / Brain Coach and keep the URL working.
   Mode is a detail on a session, not the page's subject.
2. **Move the legacy games onto the engine path, in this order** (members' most-played first; confirm order with product):
   Story Builder, Sequences, Rhythm Tap, Spatial Navigator, Scent Memory, Curious Minds. For each:
   a. register the activity in `bc_activities` (additive migration) and seed content into `bc_content_items`
      (`is_active = false` until reviewed, per project rule; activate only reviewed items);
   b. add a server scorer in `server/lib/brainCoach/core/scoring/` (pattern: `numberTrails.ts`), tested;
   c. switch the component to take its content from the engine step and send a trace (pattern: `RememberLater.jsx`,
      `NumberTrails.jsx`). Unscored games (Curious Minds, Opinion Circle, Breath Garden) record completion and duration only.
   Keep the legacy path intact until its replacement is verified; remove it per game afterwards, not before.
3. **Legacy history.** Do not migrate or mirror old per-game rows (no live users, nothing worth carrying over).
4. **Scoring gaps the family page depends on.** Progress needs per-area scored sessions (≥12 sessions over ≥6 weeks).
   Confirm every activity that feeds an area has a scorer; list any area that cannot produce a progress line.
5. **Digest.** After step 1, send one digest through `runBrainCoachFamilyDigestSweep(pool, { force: true })` for a seeded
   caregiver membership. Check unsubscribe works. Needs `DIGEST_SECRET` (or `SESSION_SECRET`) and the Resend key in the env.
6. **Admin dashboard.** Verify it counts both modes and all activities; remove the "voice" framing from titles.

## Rules
- Server scores everything; ignore any accuracy-shaped field from a client. UID discipline: `user_id text references profiles(id)`.
- Member-facing language per `CLAUDE.md`: no test/score/correct/wrong/performance/pass/fail/normal; no age references.
- Family view is aggregates only: no answers, transcripts, answer keys.
- Tests: fake-pool unit tests for each scorer and migration; one real-DB HTTP smoke test per migrated game
  (existing pattern: `scripts/bc-smoke-voice-dashboard.ts`), fixtures flagged synthetic.
- Known pre-existing test failures in `CLAUDE.md` are not yours.

## Done when
A test member plays one session of each migrated activity; the family page shows each, areas fill in, the digest email
renders from real data, the admin dashboard matches, and no legacy per-game table is written by a migrated game.


## Addendum (6 Dec 2026): categories in the database, touch + voice in the dashboard

- Migration `0128_bc_activities_category.sql` (applied) adds `bc_activities.category` (memory/focus/logic/growth) and fills all 16 activities. New activities must set it.
- Code registry: `ALL_ACTIVITIES` in `shared/brainCoachDashboard.ts` (voice + touch). Keep it and `bc_activities.category` in sync.
- Approved mapping: Memory = reverse_digits, immediate_story_recall, word_order, face_name_match, remember_later. Focus = target_count, listen_closely, number_trails, dual_task_walk. Logic = spoken_riddles, number_sequence, remaining_items, opposites, category_sort. Growth = curious_minds, breath_garden (unscored).
- Touch steps usually carry no per-answer points; the family page falls back to `bc_session_steps.accuracy_pct`. When moving legacy games onto the engine, write `accuracy_pct` and `completed` on every step.
- The admin content inventory remains voice-only (it reads `bc_editorial`); filters and score tables cover all activities.
