// Run with node --import tsx scripts/checkBankCounts.mts and PGlite installed.
// In-memory database only. Never connect this test to an application database.
import assert from "node:assert/strict";
import { PGlite } from "@electric-sql/pglite";
import { bankCounts } from "../server/lib/brainCoach/bankCounts.ts";
const db = new PGlite();
try {
  await db.exec(`
    create table bc_activities(key text primary key, category text, is_active boolean, supports_screen boolean);
    create table bc_content_items(activity_key text, language text, level int, is_active boolean,
      reviewed_at timestamptz, reviewed_by text);
    insert into bc_activities values
      ('both','memory',true,true), ('voice','memory',true,false), ('empty','logic',true,true),
      ('draft','logic',true,true), ('retired','focus',false,true), ('archived','focus',true,true),
      ('other','growth',true,false);
    insert into bc_content_items values
      ('both','en',1,true,now(),'review'),('both','es',2,true,now(),'review'),
      ('both',null,1,true,now(),'review'),('voice','de',1,true,now(),'review'),
      ('draft','en',1,true,null,null),('retired','en',1,true,now(),'review'),
      ('archived','en',1,false,now(),'review'),('other','fr',3,true,now(),'review');
  `);
  const counts = () => bankCounts(db as unknown as Parameters<typeof bankCounts>[0]);
  assert.deepEqual(await counts(), {memory:2,focus:0,logic:0,growth:1});
  await db.exec("update bc_content_items set is_active=false where activity_key='both'; update bc_activities set category='logic' where key='voice'");
  assert.deepEqual(await counts(), {memory:0,focus:0,logic:1,growth:1});
  await db.exec("delete from bc_content_items");
  assert.deepEqual(await counts(), {memory:0,focus:0,logic:0,growth:0});
  console.log("Passed distinct activities, Voice, multiple languages and levels, empty categories, review and activation changes.");
} finally {
  await db.close();
}
