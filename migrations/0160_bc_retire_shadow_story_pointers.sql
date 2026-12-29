-- Retire only shadowed prototype pointers. Retain every version and session reference.
-- Riddle predecessors have no active pointer and require no write.
begin;
lock table public.bc_content_items in share row exclusive mode;
lock table bc_editorial.voice_practice_items in share mode;

create temporary table shadow_story_0160 on commit drop as
select c.id, count(r.id) replacements
from public.bc_content_items c
join bc_editorial.voice_practice_items old_item
  on old_item.id::text = c.payload->>'editorial_item_id'
left join bc_editorial.voice_practice_items newer
  on newer.activity_key = old_item.activity_key and newer.locale = old_item.locale
 and newer.source_row = old_item.source_row and newer.variant is not distinct from old_item.variant
 and newer.prompt = old_item.prompt and newer.version = '2026-12-04.6-uk-editorial'
 and newer.scorer_key = 'role_responses' and newer.scorer_version = 3
left join public.bc_content_items r
  on r.payload->>'editorial_item_id' = newer.id::text and r.level = newer.engine_level
 and r.language = c.language and r.activity_key = c.activity_key and r.is_active
where c.is_active and c.activity_key = 'immediate_story_recall' and c.language = 'en'
  and old_item.activity_key = c.activity_key and old_item.locale = 'en-GB'
  and old_item.review_status = 'editorial_prototype' and old_item.engine_level is null
  and old_item.version in ('2026-12-04.3','2026-12-04.4','2026-12-04.5-uk-story')
group by c.id;

do $$
declare affected integer;
begin
  if not exists (select from shadow_story_0160) then return; end if;
  if (select count(*) from shadow_story_0160) <> 208
     or exists (select from shadow_story_0160 where replacements <> 1)
  then raise exception 'Unexpected Story Recall inventory or ambiguous successor'; end if;
  update public.bc_content_items set is_active = false where id in (select id from shadow_story_0160);
  get diagnostics affected = row_count;
  if affected <> 208 then raise exception 'Incomplete Story Recall retirement'; end if;
end $$;
commit;
