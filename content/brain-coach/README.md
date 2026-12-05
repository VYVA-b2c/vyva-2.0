# VYVA B2C Cognitive Content Inventory

**Snapshot date:** 2026-12-02  
**Scope:** B2C cognitive content in the public `VYVA-b2c/vyva-2.0` repository and Development database. B2B content and its care-programme runtime are separate and are not represented here.

This inventory distinguishes where content is stored, whether people have reviewed it, whether its database row is active, and whether a member-facing activity or programme is wired to use it. Those are different states.

## Current inventory

| Content bank | Location and state | What it means |
|---|---|---|
| **New Brain Coach engine bank** | Development: `bc_content_items` has **5,600 active, reviewed items** across six activities. `bc_content_assets` has **132 active assets**. `bc_activities` has **7 active definitions**, `bc_activity_levels` has **31 levels**, and `bc_programs` has **2 programme definitions**. | Content is integrated in the engine database. This does not by itself prove every activity is wired end to end into a member programme. All seven activity definitions currently require a screen and have `voice_capable = false`; these are touch/screen assets, not voice scripts. |
| **Curious Minds — Spanish** | Development: 50 hooks + 41 prompts; all 91 rows reviewed and active. | Available on the existing Curious Minds path. |
| **Curious Minds — German** | Development: 50 hooks + 41 prompts; all 91 rows loaded, inactive and unreviewed. | Not available to German members until reviewed and activated through the review surface. |
| **Curious Minds Spanish draft files** | Several JSON/SQL draft artifacts in `scripts/`; privately archived by source filename. The current draft JSON contains 50 hooks + 50 prompts. | Drafts are not the same thing as the 50 + 41 rows in the Development database. Batch and sample files overlap the current draft; do not add their counts together. |
| **Scent Memory** | 150 English prompts in `public/content/scent-memory.en.json`; Development table has 0 rows and the app does not fetch this file. | Generated and staged, not integrated. The prompts contain no answer key. |
| **Riddles** | 232 Spanish riddles in the owner-only private Drive archive. No riddles table exists in Development. | Generated, not loaded. The answers and accepted-answer variants are scoring keys; voice answer matching is a prerequisite to using this bank. |
| **Spatial Navigator** | 600 maps in the owner-only archive, 200 each in German, English and Spanish. Development table has 0 rows. The source file was removed from the current tree in PR #1328; historical Git objects may remain. | Generated, not loaded. The seed uses 10 tiers while the engine uses 5 levels, so it needs reshaping before use. |
| **en-GB voice practice bank** | Development, private editorial schema: `bc_editorial.voice_practice_items`, revision `2026-12-04.6-uk-editorial`, **105 items** across Opposites, Word Order, Target Counting, Odd One Out and Instruction Following. All at `review_status = 'editorial_prototype'`; 642 synthetic scoring cases stored alongside. | Loaded and server-scored, not reviewed and not read by anything. Separate from `bc_content_items`: this schema holds voice prompts and their answer keys, scored by Postgres functions in `bc_editorial`, and no application code references it. |
| **Faces and Names — legacy bank** | Development: 60 legacy personas and 1,200 legacy sets. Source SQL exists in both `schema/face_name_match.sql` and migration `0013_face_name_match.sql`; exact copies are in the private archive. | Keep distinct from the newer engine content/assets and programme wiring. |
| **Cognitive Compass — legacy assessment** | Development: 35 active/reviewed item-bank rows, 20 active rotation forms, and 12 active task definitions. | Separate legacy assessment instrument. Some task definitions support voice; this is not the new Brain Coach activity bank. |
| **Older optional packs** | Five private Drive copies: chess (400), trivia (398), games (400), cognitive assessment (573), and memory (400), **2,171 items total**. | Kept optional and separate. No decision to use or integrate them has been made. |

### Engine-bank breakdown

The 5,600 `bc_content_items` are distributed as follows:

- `category_sort`: 400 each in German, English and Spanish
- `dual_task_walk`: 400 each in German, English and Spanish
- `face_name_match`: 400 each in German, English and Spanish
- `number_trails`: 400 each in German, English and Spanish
- `listen_closely`: 400 with no language value
- `remember_later`: 400 with no language value

The 132 active assets are 72 category-sort cards and 60 face-name personas. Development counts are a snapshot from a read-only audit on 2026-12-02.

## Programme and channel fit

The current proposed B2C Memory & Focus pilot is a screen-and-touch sequence, Face-Name Match followed by Number Trails (PR #1325). The new engine activity definitions are currently screen-dependent and not voice-capable. Voice or hybrid delivery therefore needs activity-specific design and implementation; it should not be inferred from content being present in the database.

The en-GB voice practice bank in `bc_editorial` is the one bank built for voice, and it has the same gap from the other direction: the content and its scorers exist and agree, but no route, client or activity definition reads the schema. A grep of the repository for `bc_editorial` returns nothing. So neither bank is voice-ready today — one has no voice content, the other has no consumer.

Cognitive Compass remains separate. B2B assignment, staff participation tracking and reporting live in the B2B product and need their own audit before claiming cross-product compatibility.

## Private source archive

The owner-only Drive folder **VYVA Cognitive Content - Private Source** contains the answer-bearing source banks, the Scent Memory source, Curious Minds draft artifacts, Faces and Names SQL copies, and the five older optional packs. It is the private file archive, not the live database. The live engine and legacy banks remain in Development.

The archive files were copied from their repository sources without editing and verified by file size and Git blob hash. No database rows were changed or exported by this inventory work.

## Public-repository exposure and follow-up

This GitHub repository is public. Moving a file out of the current tree or closing a PR does not erase Git history or GitHub's retained pull-request refs.

- PR #1326 was closed unmerged, but its retained head ref still exposes the earlier riddle blob. A GitHub Support purge request is still needed.
- PR #1328 was merged on 2026-12-02 to remove the Spatial Navigator seed from the current tree; historical copies may persist.
- Seven Curious Minds draft JSON/SQL files contain answer fields. PR #1329 proposes removing them from the current tree and changing the manual importer to read a local file; until that merges, those drafts remain publicly accessible in the repository. Their Git history will still be public after deletion.
- Do not add answer keys, accepted-answer lists or route solutions to this public repository.
- Removing old migration files is not a safe history-cleanup strategy; determine separately whether any public seed needs a GitHub history purge while preserving the database migration record.

## Data boundaries

Only content tables were included in the database audit. Session, participation, profile and other member data were not exported. No migration, app code, database row, review status or activation state was changed in this inventory update.
