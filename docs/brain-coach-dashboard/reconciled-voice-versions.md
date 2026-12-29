# Voice inventory reconciliation · 13 December 2026

The read-only query below found one active level-matched successor per predecessor. Source row, variant, locale and activity together identify the corresponding record here. Seed code alone produced many false matches. Differences in answer keys are preserved.

| Activity | Predecessors | Distinct successors | Identical prompt | Action |
| --- | ---: | ---: | ---: | --- |
| Immediate Story Recall | 208 | 95 | 208 | Retire obsolete active links with 0160 |
| Spoken Riddles | 362 | 362 | 284 | Leave older editorial versions unlinked |

The 78 changed riddle prompts correspond to the formal register releases. The older rows are DE 65, ES 131, FR 87 and PT 79. Do not copy them into the active engine. This comparison checks version lineage and coverage, not answer equivalence.

Before applying 0160 run the query below, confirm the baseline and check that all 520 level-matched story pointers remain afterwards. Do not expect the 208 obsolete links to remain active. Historical pointers, answers, scores and sessions must be preserved.

```sql
with v as (select v.*,c.id cid,c.level
from bc_editorial.voice_practice_items v left join public.bc_content_items c on c.is_active
  and c.activity_key=v.activity_key
  and c.payload->>'editorial_item_id'=v.id::text
where v.activity_key in ('spoken_riddles','immediate_story_recall')), x as (select *
from v
where (cid is not null
  and engine_level is distinct
from level) or (cid is null
  and exists(select
from bc_editorial.voice_practice_current w
where w.id=v.id)))
select x.activity_key,count(*) pairs,count(distinct x.id) old,count(distinct y.id) new,count(*) filter(where x.prompt=y.prompt) same_prompt, count(*) filter(where y.version>x.version) newer,count(*) filter(where y.scorer_key=x.scorer_key) scorer
from x join v y on y.activity_key=x.activity_key
  and y.locale=x.locale
  and y.source_row=x.source_row
  and y.variant is not distinct
from x.variant
  and (x.activity_key='spoken_riddles' or x.prompt=y.prompt)
  and y.cid is not null
  and y.level=y.engine_level group by 1;
```
