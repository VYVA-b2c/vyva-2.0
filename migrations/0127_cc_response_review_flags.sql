-- 0127_cc_response_review_flags.sql
--
-- Makes the scorer's own review flags queryable, so a review queue is a query
-- rather than a table scan.
--
-- WHY THIS IS NEEDED
--
-- `cc_task_responses` has ten columns, and the entire scoring result lives
-- inside one of them. `buildScoredResponseData` writes `score`, `max_score`,
-- `scoring_method`, `scoring_version`, `needs_review` and `scoring_flags` into
-- the `response_data` JSONB, and nothing is promoted or indexed. So
-- `needs_review` — the scorer saying "a human should look at this one" — could
-- only be found by reading every response row and filtering in JavaScript.
-- That is why open issue 2's "no review queue reads needs_review" had not been
-- closed: there was nothing to read it with.
--
-- WHY A GENERATED COLUMN AND NOT A WRITTEN ONE
--
-- The scorer already owns these keys. `SCORER_OWNED_KEYS` strips whatever a
-- client sent and the scorer rewrites them on every save, so `response_data`
-- is the single source of truth. A plain column written alongside it could
-- drift; a generated column cannot, by construction. Same reasoning as
-- migration 0125's `content_hash` and `item_family_id`, which worked.
--
-- A missing key reads as false rather than null: a response the scorer never
-- flagged is not awaiting review, and `coalesce` keeps the partial index below
-- from having to reason about a third state.
--
-- WHY `scoring_flags` STAYS JSONB
--
-- A `text[]` generated column would need `jsonb_array_elements_text` in a
-- subquery, which a generated expression cannot contain. A GIN index on the
-- array itself answers the same questions — `@> '"threshold_met"'` is indexed
-- — without committing to one column per flag. That matters because what
-- SHOULD act on a PHQ-2 `threshold_met` is an open product and clinical
-- decision, not a settled one: this makes the flag findable and decides
-- nothing about escalation.
--
-- Additive. No data is read, written or moved; the column is derived from rows
-- that already exist, and the table currently holds none in Development.
-- Nothing is activated and no member-facing behaviour changes.

begin;

alter table public.cc_task_responses
  add column if not exists needs_review boolean
    generated always as (coalesce((response_data->>'needs_review')::boolean, false)) stored;

comment on column public.cc_task_responses.needs_review is
  'Derived from response_data->>''needs_review'': the scorer could not score this answer confidently and a human should adjudicate it. Generated, so it cannot drift from the JSONB the scorer owns. Set by unmatched similarity answers, a served-content mismatch, and a scoring error.';

-- The queue reads newest-first and only ever wants the flagged rows, so the
-- index is partial on exactly that predicate.
create index if not exists cc_task_responses_needs_review_idx
  on public.cc_task_responses (completed_at desc)
  where needs_review;

-- Flag lookups (`threshold_met`, `served_content_mismatch`, `scoring_error`,
-- `unmatched_answers`) without a column each. jsonb_path_ops rather than the
-- default: this index only ever answers containment, and it is the smaller of
-- the two.
create index if not exists cc_task_responses_scoring_flags_idx
  on public.cc_task_responses using gin ((response_data -> 'scoring_flags') jsonb_path_ops);

commit;
