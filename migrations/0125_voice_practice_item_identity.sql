-- 0125_voice_practice_item_identity.sql
--
-- Gives bc_editorial.voice_practice_items an identity it has never had, and
-- makes the version history legible.
--
-- WHY
--
-- The table's only uniqueness rule is
--   unique (version, locale, activity_key, variant)
-- which stops two rows colliding in a variant slot inside one load and says
-- nothing whatever about content. Five cumulative reloads later (2026-12-03.1
-- through 2026-12-04.4, each a near-superset of the last, none retired),
-- 2,670 of 4,455 rows were redundant copies: 69% of reverse_digits and 37% of
-- immediate_story_recall. The five hand-authored en-GB activities, loaded once,
-- are 0% redundant. This is a loader problem, not an authoring problem.
--
-- The absence of identity had knock-on costs. With no stable key, `variant`
-- looked like a story key but is only unique inside one version, so the same
-- story carries different variant numbers across generations; and row position
-- does not correspond across locales. Both of those mislead anyone trying to
-- treat the five locales as parallel.
--
-- WHAT THIS ADDS
--
-- 1. content_hash — generated, so it cannot drift from the content it
--    describes. Over (locale, activity_key, prompt, answer_key): a revised
--    answer key is a different item, which is correct. Version 2026-12-04.6
--    re-cut 95 en-GB answer keys from 2026-12-04.5 (widening accepted
--    variants), and those are properly two items, not one.
--
--    The unique index is PARTIAL, on servable rows only. A full unique index
--    cannot be created while the 2,670 redundant rows are still here, and
--    retiring them is a separate decision (see the note on 2026-12-04.2
--    below). Partial is also the invariant that actually matters: duplicate
--    content may sit in the table as load history, but only one copy of any
--    item can ever be served.
--
-- 2. item_family_id — groups an item with its translations. Derived from
--    (version, activity_key, variant), which does align the five locales
--    inside a version: in 2026-12-04.2 variant 1 is the blue-scarf story in
--    all five. Generated rather than backfilled so it needs no maintenance.
--
--    Limit, stated plainly: families are per version. `variant` is not stable
--    across versions, so the same story in two generations lands in two
--    families. Linking generations needs an editorial decision about which
--    generation is canonical, which this migration does not presume to make.
--
-- 3. Two views. voice_practice_current is one honest definition of "the
--    library" — there was none before, and "latest version" is not it.
--    voice_practice_version_audit surfaces per-version orphans.
--
-- THE ORPHAN WARNING, which is the reason this migration retires nothing
--
-- 160 prompts (32 stories x 5 locales) exist ONLY in version 2026-12-04.2;
-- versions .3 and .4 dropped them. They are the only content in the table
-- living in a superseded version alone. Either they were rejected on purpose
-- or they were lost in a reload, and nobody has ruled on which. A cleanup that
-- "keeps the latest version" deletes them silently. voice_practice_version_audit
-- makes them visible so the next person does not have to rediscover it.
--
-- Additive. No row content is written or deleted. No grant is added: the schema
-- stays unreachable to anon, authenticated and service_role by design, so that
-- the Supabase REST API cannot expose answer keys. Express reads it as the
-- schema owner.

begin;

alter table bc_editorial.voice_practice_items
  add column if not exists content_hash text
    generated always as (
      md5(locale || '|' || activity_key || '|' || prompt || '|' || answer_key::text)
    ) stored;

alter table bc_editorial.voice_practice_items
  add column if not exists item_family_id uuid
    generated always as (
      md5(version || '|' || activity_key || '|' || variant::text)::uuid
    ) stored;

comment on column bc_editorial.voice_practice_items.content_hash is
  'Generated identity over (locale, activity_key, prompt, answer_key). A revised answer key is a different item. Unique among servable rows only; duplicate copies may remain as load history.';

comment on column bc_editorial.voice_practice_items.item_family_id is
  'Generated from (version, activity_key, variant): groups an item with its translations WITHIN one version. Not stable across versions, because variant is not.';

-- The invariant worth enforcing: no item can be served twice. Verified clean
-- at 1,885 distinct hashes over 1,885 distinct content tuples, zero collisions
-- among the 1,785 servable rows.
create unique index if not exists voice_practice_servable_content_unique
  on bc_editorial.voice_practice_items (content_hash)
  where engine_level is not null;

create index if not exists voice_practice_family_idx
  on bc_editorial.voice_practice_items (item_family_id);

create index if not exists voice_practice_content_hash_idx
  on bc_editorial.voice_practice_items (content_hash);

-- The servable library. An item is servable when it carries a difficulty
-- level; the partial unique index above guarantees one row per item here.
create or replace view bc_editorial.voice_practice_current as
select id, content_hash, item_family_id, version, locale, activity_key,
       delivery_mode, engine_level, prompt, scorer_key, scorer_version,
       max_points, answer_key, review_status, seed_code, variant
from bc_editorial.voice_practice_items
where engine_level is not null;

comment on view bc_editorial.voice_practice_current is
  'The servable voice library: one row per item, levelled, deduplicated. Use this rather than selecting a version — no version is a complete superset (see 0125 and the orphan note).';

-- Per-version accounting, including the orphan count that makes a naive
-- "keep the latest version" cleanup unsafe.
create or replace view bc_editorial.voice_practice_version_audit as
with p as (
  select distinct version, activity_key, locale, prompt
  from bc_editorial.voice_practice_items
)
select v.version,
       count(*) as rows,
       count(*) filter (where v.engine_level is not null) as servable_rows,
       count(distinct v.activity_key) as activities,
       count(distinct v.locale) as locales,
       (select count(*) from p
         where p.version = v.version
           and not exists (
             select 1 from p q
             where q.activity_key = p.activity_key
               and q.locale = p.locale
               and q.prompt = p.prompt
               and q.version > p.version)) as prompts_not_in_any_later_version
from bc_editorial.voice_practice_items v
group by v.version;

comment on view bc_editorial.voice_practice_version_audit is
  'Per-version row counts. prompts_not_in_any_later_version > 0 on a superseded version means content would be LOST by retiring it: 2026-12-04.2 holds 160 such prompts (32 stories x 5 locales) that versions .3 and .4 dropped.';

commit;
