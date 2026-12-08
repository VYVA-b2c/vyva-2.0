-- 0135: authoritative per-trial state for digit span (Stage 0b)
--
-- WHY THIS TABLE EXISTS
--
-- Digit span is the one Cognitive Compass task Stage 0a could not fix by
-- redaction. It is an adaptive ladder, not a selection: a correct answer moves
-- to the next longer length, a wrong one retries the same length using the
-- SECOND sequence for that length. Both sequences per length are therefore in
-- use, so a stable per-session pick of one-per-length would change the
-- measurement rather than the payload.
--
-- So the whole set — 28 sequences — was sent to the browser on every session.
-- Two consequences, not one:
--
--   * disclosure: the stimulus space was readable from the network tab;
--   * integrity: `scoreDigitSpan` counts a trial only if it is `correct` AND
--     `served`, where `served` is every sequence in the pinned content. With
--     all 28 served, a client could post all 28 as correct and claim a perfect
--     span.
--
-- WHY IT NEEDS DATABASE STATE AT ALL
--
-- An earlier design carried the ladder position in the request and re-derived
-- it server-side. That does not work, and the reason is worth recording: a
-- client-supplied history is an assertion, not proof. It can fabricate earlier
-- correct trials, replay an issued trial, or take several attempts at the same
-- length. Only authoritative state can show that the server itself issued a
-- trial, once, and consumed it once.
--
-- No existing table could hold it safely. Verified 8 Dec 2026:
--
--   * `cc_sessions` has no jsonb column.
--   * `cc_task_responses` has NO unique constraint on (session, task) — only a
--     primary key on `id` — so it cannot be a one-row-per-task state holder;
--     and `needs_review` is a GENERATED column over `response_data`, so
--     in-progress rows would materialise into the review-queue index.
--   * `cc_session_served_content` is write-once by its unique constraint, and
--     that write-once property is what protects scoring. Mutable state there
--     would break it.
--
-- All three tables held ZERO rows when this was written, so this costs no
-- backfill and carries no migration risk. That is why it is being done now
-- rather than after the first real check-in.
--
-- WHAT IS DELIBERATELY NOT STORED
--
--   * not the sequence, and not the expected answer. `sequence_index` points
--     into the immutable pin; the server resolves the digits from the pin when
--     it needs them. The table is therefore safe even if its contents leak.
--   * not the member's answer. The server scores on submission and keeps only
--     the verdict. A cognitive response value is sensitive data this table has
--     no reason to retain.

-- The composite foreign keys below need unique constraints that do not exist
-- yet. Both are additive, on empty tables.

-- Lets (session_id, user_id) be a real foreign key rather than something the
-- route promises to filter on.
alter table public.cc_sessions
  add constraint cc_sessions_id_user_id_key unique (id, user_id);

-- Lets one foreign key tie a pin's identity, its session and its task
-- together. `session_id` alone does not say which pinned task owns a
-- `sequence_index`.
alter table public.cc_session_served_content
  add constraint cc_session_served_content_id_session_task_key
  unique (id, session_id, task_definition_id);

create table if not exists public.cc_session_digit_trials (
  id                 uuid primary key default gen_random_uuid(),

  -- Denormalised from the session because the UID rule is non-negotiable: the
  -- canonical identity is public.profiles(id), TEXT. The composite foreign key
  -- below is what keeps it honest — it cannot disagree with the session.
  user_id            text        not null references public.profiles(id) on delete cascade,
  session_id         uuid        not null,

  -- The exact immutable pin that `sequence_index` indexes into.
  served_content_id  uuid        not null,
  task_definition_id text        not null default 'digit_span',

  direction          text        not null,
  length             integer     not null,
  attempt            smallint    not null,
  ordinal            integer     not null,
  sequence_index     smallint    not null,

  issued_at          timestamptz not null default now(),
  answered_at        timestamptz,
  correct            boolean,

  constraint cc_digit_trials_task_is_digit_span
    check (task_definition_id = 'digit_span'),
  constraint cc_digit_trials_direction
    check (direction in ('forward', 'backward')),
  constraint cc_digit_trials_attempt
    check (attempt in (1, 2)),
  constraint cc_digit_trials_length_positive
    check (length > 0),
  constraint cc_digit_trials_ordinal_nonneg
    check (ordinal >= 0),
  constraint cc_digit_trials_sequence_index_nonneg
    check (sequence_index >= 0),

  -- A trial is either outstanding or scored. Never answered-without-a-verdict
  -- (the score was lost) and never scored-without-being-answered (the verdict
  -- was invented).
  constraint cc_digit_trials_answered_iff_scored
    check ((answered_at is null) = (correct is null)),

  -- No extra attempts, ever. One row per (session, direction, length,
  -- attempt), so a repeated issuance request conflicts instead of creating a
  -- second chance at the same rung.
  constraint cc_digit_trials_one_per_rung
    unique (session_id, direction, length, attempt),

  -- One ordering per session, so "the next trial" is a single well-defined row.
  constraint cc_digit_trials_one_per_ordinal
    unique (session_id, ordinal),

  -- user + session must belong together.
  constraint cc_digit_trials_session_belongs_to_user
    foreign key (session_id, user_id)
    references public.cc_sessions (id, user_id) on delete cascade,

  -- pin + session + task must belong together.
  constraint cc_digit_trials_pin_belongs_to_session_task
    foreign key (served_content_id, session_id, task_definition_id)
    references public.cc_session_served_content (id, session_id, task_definition_id)
    on delete cascade
);

-- `POST /current` reads exactly this: the one outstanding trial, by ordinal.
create index if not exists cc_digit_trials_outstanding_idx
  on public.cc_session_digit_trials (session_id, ordinal)
  where answered_at is null;

/**
 * Everything but the verdict is fixed at issuance.
 *
 * A CHECK constraint cannot see OLD, so immutability needs a trigger. Without
 * it, an UPDATE could rewrite which rung a row represents or which sequence it
 * points at after the fact — which is precisely the fabrication this table
 * exists to make impossible.
 *
 * `answered_at` and `correct` are the only mutable columns, and they move once:
 * from null to a verdict.
 */
create or replace function public.cc_digit_trials_immutable()
returns trigger
language plpgsql
as $$
begin
  if new.user_id            is distinct from old.user_id
  or new.session_id         is distinct from old.session_id
  or new.served_content_id  is distinct from old.served_content_id
  or new.task_definition_id is distinct from old.task_definition_id
  or new.direction          is distinct from old.direction
  or new.length             is distinct from old.length
  or new.attempt            is distinct from old.attempt
  or new.ordinal            is distinct from old.ordinal
  or new.sequence_index     is distinct from old.sequence_index
  or new.issued_at          is distinct from old.issued_at
  then
    raise exception
      'cc_session_digit_trials: trial identity is immutable after issuance (row %)', old.id
      using errcode = 'integrity_constraint_violation';
  end if;

  -- A consumed trial stays consumed. The answer path updates only where
  -- answered_at is null, so this is the backstop for anything that does not.
  if old.answered_at is not null
  and (new.answered_at is distinct from old.answered_at
       or new.correct is distinct from old.correct)
  then
    raise exception
      'cc_session_digit_trials: trial % was already answered', old.id
      using errcode = 'integrity_constraint_violation';
  end if;

  return new;
end;
$$;

drop trigger if exists cc_digit_trials_immutable_trg on public.cc_session_digit_trials;
create trigger cc_digit_trials_immutable_trg
  before update on public.cc_session_digit_trials
  for each row execute function public.cc_digit_trials_immutable();

-- Enabled with zero policies, as every application table in this database is:
-- the anon and authenticated roles must not read it directly. Authorisation
-- lives in Express. Do not add policies.
alter table public.cc_session_digit_trials enable row level security;

comment on table public.cc_session_digit_trials is
  'Authoritative per-trial state for digit span. Holds trial identity and the '
  'verdict only — never the sequence (see sequence_index, a pointer into the '
  'immutable pin) and never the member''s answer.';
