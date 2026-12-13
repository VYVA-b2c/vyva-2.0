// @vitest-environment node
import {readFileSync} from "node:fs";
import {expect, it} from "vitest";
const sql = readFileSync(new URL("./0160_bc_retire_shadow_story_pointers.sql",import.meta.url),"utf8");

it("only retires shadowed prototypes after checking the exact replacement set",()=>{
  for (const guard of ["newer.prompt = old_item.prompt","newer.source_row = old_item.source_row",
    "newer.variant is not distinct from old_item.variant","newer.locale = old_item.locale",
    "r.level = newer.engine_level","r.language = c.language","old_item.engine_level is null",
    "replacements <> 1","<> 208"]) expect(sql).toContain(guard);
  expect(sql.match(/update public\.[^;]+;/gi)).toEqual([
    "update public.bc_content_items set is_active = false where id in (select id from shadow_story_0160);"
  ]);
  expect(sql).not.toMatch(/\b(delete|truncate|insert)\b/i);
});
