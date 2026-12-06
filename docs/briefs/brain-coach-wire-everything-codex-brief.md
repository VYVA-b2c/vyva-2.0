# Codex brief: wire the dashboard, family page, digest and scoring to the whole Brain Coach module

> Amended 6 Dec 2026 by the "one store, mapped categories" decision below. Read the Decision section first.

## Decision (6 Dec 2026)
**One system of record: the B2C engine (`bc_*`) for both touch and voice.** B2B's voice content and categories are brought
into it as content and a category mapping. There is no live cross-database link. B2B (`B2B-Vyva/OS-final`, project
`pefiqjlsfvihxesjptay`) keeps its own staff-run tables untouched; do not write to that database or call its APIs.

### Category mapping (B2B → dashboard area)
| B2B category (`cognitive_activity_definitions` / practice categories) | B2C area |
|---|---|
| memory_recall (Memory) | memory |
| attention (Focus & Attention) | focus |
| language, word_fluency, word_jumble, learning (Language & Verbal Skills) | words |
| simple_reasoning, riddle, trivia (Reasoning & Problem Solving) | thinking |
| sequencing (Everyday Thinking) | thinking |
| wellbeing_calming | calm |
| orientation | unmapped (not implemented in B2B either; do not import) |

Trivia and sequencing are judgement calls; keep the mapping in one table/constant so it can change in one place.

### Added work for this decision
- Register B2B's ten voice activity keys in `bc_activities` (inactive), with the mapped `area`. Existing voice stubs
  (`word_order`, `target_count`, `spoken_riddles`, `number_sequence`, `remaining_items`, `opposites`) are reconciled with them, not duplicated.
- Port B2B's prompt bank (`scripts/brain-coach/exercise-library.mjs` in OS-final: 156 variants per language and mode, English and Spanish only = 624 records, template-generated; row field `review_status` exists)
  into `bc_content_items` as `is_active = false`, with `language` and mode recorded. Read-only on the OS-final repo; keep original
  authorship/provenance in item metadata. Activate only after human review.
- Scoring: B2B answers are matched against `answer_key`; reuse the engine's scorers where one fits, otherwise add one. Unscored
  items record completion only.
- Do not import B2B session data, assignments or programme definitions.


Repo `VYVA-b2c/vyva-2.0`, branch `feat/brain-coach-voice-dashboard-dev`. Single database. Additive migrations only.
Ignore voice for this task. Do not touch the voice runner, `useVyvaVoice.ts` or voice routes.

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
