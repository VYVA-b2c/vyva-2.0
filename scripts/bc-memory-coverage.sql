-- Run with psql -X -v ON_ERROR_STOP=1. Default rehearsal rolls back.
-- A reviewed release additionally requires -v apply=1 -v reviewer=<reviewer-id>.
-- No membership, programme, area, scoring, or other activity changes.
\set ON_ERROR_STOP on
begin;
set local lock_timeout='5s';
lock table public.bc_content_items in share row exclusive mode;
create temporary table memory_selection on commit drop as
with picks(activity,lev,variant) as (values
('memory_match',1,'memory_match-l1-foundation-animals-v3'),
('memory_match',1,'memory_match-l1-foundation-animals-v2'),
('memory_match',1,'memory_match-l1-foundation-breakfast-v1'),
('memory_match',1,'memory_match-l1-foundation-animals-v1'),
('memory_match',2,'memory_match-l10-explore-weather-v2'),
('memory_match',2,'memory_match-l11-journeys-signs-v1'),
('memory_match',2,'memory_match-l12-journeys-places-v2'),
('memory_match',2,'memory_match-l10-explore-seaside-v3'),
('memory_match',3,'memory_match-l17-interests-sport-v3'),
('memory_match',3,'memory_match-l18-interests-celebration-v1'),
('memory_match',3,'memory_match-l21-shapes-direction-v2'),
('memory_match',3,'memory_match-l22-shapes-direction-v1'),
('memory_match',4,'memory_match-l32-precision-compound-v2'),
('memory_match',4,'memory_match-l32-precision-detail-v2'),
('memory_match',4,'memory_match-l27-patterns-grid-v2'),
('memory_match',4,'memory_match-l27-patterns-dots-v2'),
('memory_match',5,'memory_match-l36-mastery-layered-v2'),
('memory_match',5,'memory_match-l36-mastery-contrast-v3'),
('memory_match',5,'memory_match-l36-mastery-final-v1'),
('memory_match',5,'memory_match-l33-precision-detail-v3'),
('sequence_memory',1,'sequence_memory-l1-v1'),
('sequence_memory',1,'sequence_memory-l1-v4'),
('sequence_memory',1,'sequence_memory-l1-v5'),
('sequence_memory',1,'sequence_memory-l1-v3'),
('sequence_memory',2,'sequence_memory-l8-v5'),
('sequence_memory',2,'sequence_memory-l6-v10'),
('sequence_memory',2,'sequence_memory-l7-v5'),
('sequence_memory',2,'sequence_memory-l8-v10'),
('sequence_memory',3,'sequence_memory-l12-v3'),
('sequence_memory',3,'sequence_memory-l9-v4'),
('sequence_memory',3,'sequence_memory-l9-v10'),
('sequence_memory',3,'sequence_memory-l10-v10'),
('sequence_memory',4,'sequence_memory-l16-v3'),
('sequence_memory',4,'sequence_memory-l14-v6'),
('sequence_memory',4,'sequence_memory-l16-v6'),
('sequence_memory',4,'sequence_memory-l15-v5'),
('sequence_memory',5,'sequence_memory-l19-v8'),
('sequence_memory',5,'sequence_memory-l20-v3'),
('sequence_memory',5,'sequence_memory-l18-v5'),
('sequence_memory',5,'sequence_memory-l17-v6'),
('word_recall',1,'word_recall-l1-v7'),
('word_recall',1,'word_recall-l1-v1'),
('word_recall',1,'word_recall-l1-v3'),
('word_recall',1,'word_recall-l1-v9'),
('word_recall',2,'word_recall-l7-v2'),
('word_recall',2,'word_recall-l5-v1'),
('word_recall',2,'word_recall-l7-v8'),
('word_recall',2,'word_recall-l5-v3'),
('word_recall',3,'word_recall-l12-v4'),
('word_recall',3,'word_recall-l10-v2'),
('word_recall',3,'word_recall-l12-v3'),
('word_recall',3,'word_recall-l9-v4'),
('word_recall',4,'word_recall-l16-v3'),
('word_recall',4,'word_recall-l13-v2'),
('word_recall',4,'word_recall-l13-v3'),
('word_recall',4,'word_recall-l14-v3'),
('word_recall',5,'word_recall-l20-v7'),
('word_recall',5,'word_recall-l17-v6'),
('word_recall',5,'word_recall-l18-v9'),
('word_recall',5,'word_recall-l20-v1')
)
select c.id, c.language, c.level, c.activity_key, c.payload, c.is_active, c.reviewed_by, c.reviewed_at, variant
from picks join public.bc_content_items c on c.activity_key=activity and c.level=lev
 and c.payload->>'source_variant_id'=variant
where c.content_version='2026-12-11.website-memory-v1' and c.language in ('en','fr','pt','es','de');

do $$
begin
  if (select count(*) from memory_selection)<>300
    or (select count(distinct (variant,language)) from memory_selection)<>300
    or (select count(distinct (activity_key,level,language)) from memory_selection)<>75
    or exists(select from memory_selection group by activity_key,level,language having count(*)<>4)
    or (select encode(sha256(convert_to(string_agg(payload::text,'|' order by variant collate "C",language collate "C"),'UTF8')),'hex') from memory_selection)
      is distinct from '241e95b6e1d7f1d4fb7c770efe9dcd8f136d2a66f681467ee7ce37919df17d75'
  then raise exception 'Unexpected or changed memory bank'; end if;

  if (select count(*) from public.bc_activities where key in ('word_recall','sequence_memory','memory_match')
      and is_active and supports_screen and not area_slot_eligible)<>3
    or exists(select from memory_selection where is_active and (reviewed_by is null or reviewed_at is null))
    or exists(select from memory_selection where not is_active and (reviewed_by is not null or reviewed_at is not null))
    or (select count(*) from memory_selection where is_active) not in (12,300)
    or (select count(*) from memory_selection where is_active and level=1 and language='en')<>12
  then raise exception 'Unexpected activity or review state'; end if;
end $$;

select activity_key,language,level,count(*) filter(where not is_active) as pending
from memory_selection group by 1,2,3 order by 1,2,3;
\if :{?apply}
\else
\set apply false
\endif
\if :apply
select set_config('bc.memory_reviewer',trim(:'reviewer'),true);
do $$
begin
  if nullif(current_setting('bc.memory_reviewer'),'') is null then raise exception 'Missing reviewer'; end if;
  update public.bc_content_items c set is_active=true,reviewed_at=now(),reviewed_by=current_setting('bc.memory_reviewer')
  from memory_selection s where c.id=s.id and not c.is_active;
  if (select count(*) from memory_selection s join public.bc_content_items c using(id) where c.is_active)<>300
  then raise exception 'Incomplete activation'; end if;
end $$;
commit;
\else
rollback;
\endif
