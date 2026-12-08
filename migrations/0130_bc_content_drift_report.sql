-- 0130_bc_content_drift_report.sql
--
-- Read-only reconciliation for the Brain Coach bank, plus one metadata
-- correction. Retires nothing, promotes nothing, registers nothing, edits no
-- content. Creates two views and updates one column on one row.
--
-- WHY
--
-- Touch items live natively in `public.bc_content_items`. Voice items are
-- authored in `bc_editorial` and MIRRORED into the same table as pointer rows
-- carrying `payload.editorial_item_id`. Nothing reconciled the two sides, so a
-- pointer could outlive the editorial row's servability. 370 active story
-- recall pointers had done exactly that, found by hand twice.
--
-- THE METADATA CORRECTION
--
-- `bc_activities.scoring_type` for `immediate_story_recall` said
-- `distinct_details`, the retired scorer generation. Every promoted row is
-- `role_responses`. Verified before changing it that NOTHING reads this column:
-- no app code (server/, shared/, src/), no database function, no view, no
-- check constraint. The live contract is enforced in
-- `server/lib/brainCoach/voiceSessions.ts`, which filters on the EDITORIAL
-- row's `scorer_key` and `scorer_version` and already requires
-- `role_responses` v3. So this corrects a declaration, not a runtime path —
-- and the view below is the first thing to read it, which is what gives the
-- column a job instead of leaving it inert and wrong.
--
-- WHAT THE REPORT SEPARATES
--
--   superseded_with_replacement  the same content is levelled elsewhere, so
--                               retiring the pointer loses nothing
--   superseded_no_replacement    no levelled copy exists anywhere, so retiring
--                               the pointer REMOVES that content: a content
--                               decision, not cleanup
--   scorer_contract_mismatch     the editorial row's scorer disagrees with the
--                               activity's declared scoring_type
--   alignment_gap                level, language or version disagree across
--                               the pointer and its editorial row
--   active_activity_no_content   a registered, active activity with nothing
--                               servable
--
-- Counts when applied (8 Dec 2026):
--   superseded_with_replacement  162
--   superseded_no_replacement    208
--   alignment_gap                370  (the same rows, flagged for asserting a
--                                      level their editorial row no longer holds)
--   scorer_contract_mismatch      78  (3 activities, AFTER the story recall fix
--                                      below: word_order declares ordered_tokens
--                                      but uses accepted_phrase; target_count
--                                      declares count_match, uses spoken_count;
--                                      opposites declares accepted_answers, uses
--                                      accepted_phrase. In each the editorial row
--                                      is right and the declaration is stale.
--                                      Left alone deliberately: out of scope.)
--   active_activity_no_content     1  (breath_garden, procedural by design)
--
-- WHO CAN ACTUALLY SERVE A DRIFTED POINTER
--
-- Not the voice reader. `ACTIVE_VOICE_QUESTION_SQL` joins on
-- `i.engine_level = c.level`, which a null editorial level cannot satisfy, so
-- 0 of the 370 are reachable through it; 1,598 of 1,968 active voice rows are
-- genuinely servable.
--
-- The ENGINE path can. `listContentItems` reads bc_content_items directly with
-- no editorial join, and two programs hold UNPINNED immediate_story_recall
-- slots: studio_story_rehearsal_v1 (level 2) and voice_practice_en_v1
-- (level 1). At level 2 English the candidate split is 90 drifted to 30 clean,
-- so that slot mostly selects pointers the voice reader will then refuse — a
-- broken session rather than wrong content. That asymmetry is the argument for
-- the release gate.

begin;

update public.bc_activities
set scoring_type = 'role_responses'
where key = 'immediate_story_recall' and scoring_type = 'distinct_details';

create or replace view public.bc_content_drift as
with pointer as (
  select c.id as runtime_id, c.activity_key, c.level, c.language, c.content_version,
         c.reviewed_by, a.scoring_type, a.is_active as activity_active,
         v.id as editorial_id, v.content_hash, v.version, v.locale,
         v.engine_level, v.scorer_key, v.scorer_version
  from public.bc_content_items c
  join public.bc_activities a on a.key = c.activity_key
  join bc_editorial.voice_practice_items v on v.id::text = c.payload->>'editorial_item_id'
  where c.is_active
)
-- A pointer whose editorial row is no longer servable (engine_level null).
-- Split by whether the same content is levelled under any other version.
select 'superseded_with_replacement' as finding, p.activity_key, p.runtime_id,
       p.language, p.level, p.version as editorial_version,
       'same content is levelled elsewhere; retiring the pointer loses nothing' as note
from pointer p
where p.engine_level is null
  and exists (select 1 from bc_editorial.voice_practice_items s
              where s.content_hash = p.content_hash and s.engine_level is not null)

union all
select 'superseded_no_replacement', p.activity_key, p.runtime_id,
       p.language, p.level, p.version,
       'no levelled copy anywhere; retiring the pointer removes this content'
from pointer p
where p.engine_level is null
  and not exists (select 1 from bc_editorial.voice_practice_items s
                  where s.content_hash = p.content_hash and s.engine_level is not null)

union all
select 'scorer_contract_mismatch', p.activity_key, p.runtime_id,
       p.language, p.level, p.version,
       'editorial scorer ' || p.scorer_key || ' v' || p.scorer_version
         || ' but activity declares ' || p.scoring_type
from pointer p
where p.scoring_type is not null and p.scorer_key <> p.scoring_type

union all
-- language is the locale prefix; content_version mirrors the editorial version;
-- a pointer must not assert a level its editorial row no longer holds.
select 'alignment_gap', p.activity_key, p.runtime_id,
       p.language, p.level, p.version,
       concat_ws('; ',
         case when p.language is distinct from split_part(p.locale, '-', 1)
              then 'language ' || coalesce(p.language,'null') || ' vs locale ' || p.locale end,
         case when p.content_version is distinct from p.version
              then 'content_version ' || p.content_version || ' vs ' || p.version end,
         case when p.engine_level is null
              then 'pointer asserts level ' || p.level || ' but editorial level is null'
              when p.engine_level is distinct from p.level
              then 'level ' || p.level || ' vs editorial ' || p.engine_level end)
from pointer p
where p.language is distinct from split_part(p.locale, '-', 1)
   or p.content_version is distinct from p.version
   or p.engine_level is distinct from p.level

union all
select 'active_activity_no_content', a.key, null, null, null, null,
       case when a.scoring_type = 'engagement_metadata'
            then 'procedural or engagement activity; may legitimately have no item rows'
            else 'registered and active with nothing servable' end
from public.bc_activities a
where a.is_active
  and not exists (select 1 from public.bc_content_items c
                  where c.activity_key = a.key and c.is_active);

comment on view public.bc_content_drift is
  'Row-level reconciliation between voice pointer rows in bc_content_items and their bc_editorial sources, plus registered activities with no servable content. Read-only; retires nothing.';

create or replace view public.bc_content_drift_summary as
select finding, count(*) as rows, count(distinct activity_key) as activities
from public.bc_content_drift
group by finding
order by finding;

comment on view public.bc_content_drift_summary is
  'Counts per drift finding. The baseline in bc-content-drift-baseline.json records the known figures; anything above them is new drift.';

commit;
