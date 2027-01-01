import { createHash, randomInt } from "node:crypto";

export const wellbeingKeys = new Set(["breath_garden","curious_minds_touch","scent_memory"]);
type Row = Record<string, unknown> & { activity?: string; id?: string; level?: number };
type Read = (sql:string,params:string[])=>Promise<Row[]>;
const gate = " where language=$1 and is_active and reviewed_at is not null and length(trim(reviewed_by))>0 and trim(reviewed_by) !~* '^rejected:' ";
export async function wellbeingSlot(read:Read, language:string, slot:Row, action:string, index:number) {
  const {activity,level}=slot;
  if (!wellbeingKeys.has(activity) || !["check","prepare","pin","catalog"].includes(action)) throw Error();
  const base={language,mode:"touch",contractVersion:1};
  const items:Array<{id:string,version:string,payload:Row}>=[];
  function add(id:string, fields:Row) {
    const payload={...base,...fields};
    const version="wb1-"+createHash("sha256").update(JSON.stringify([activity,payload])).digest("hex").slice(0,24);
    items.push({id,version,payload});
  }
  if(activity==="breath_garden") add("gentle_5_6",{pattern:"gentle_5_6"});
  if(activity==="scent_memory"){
    // One approved prompt, restricted to signed manual checks. No mobile bank activation.
    const rows=[{"id": "edcc4ddf-6d6d-591d-a9e3-354176a19258", "language": "en", "category": "food", "scent_name": "fresh bread", "scent_description": "Imagine the comforting aroma of fresh bread, warm and familiar in the air.", "guiding_question": "Does this scent bring anything to mind?", "source": "human_written", "is_active": true, "rejected": false, "reviewed_at": "2027-01-01T08:48:29.760611+00:00", "syntheticFixture": true}].filter(p=>p.language===language);
    for(const prompt of rows) if([prompt.scent_name,prompt.scent_description,prompt.guiding_question].every(x=>x?.trim()))add(prompt.id,{prompt});
  }
  if(activity==="curious_minds_touch"){
    const hooks=await read("select id,language,fact_prompt,fact_answer,category,is_active,reviewed_at from curious_minds_hooks"+gate+"and trim(fact_prompt)<>'' and trim(fact_answer)<>'' order by id limit 500",[language]);
    const prompts=await read("select id,language,prompt_text,prompt_type,topic,is_active,reviewed_at from curious_minds_prompts"+gate+"and trim(prompt_text)<>'' order by id limit 500",[language]);
    if(prompts.length)hooks.forEach((hook,i)=>add(hook.id,{hook,prompt:prompts[i%prompts.length]}));
  }
  if(action==="catalog"){
    const start=slot.after==null?0:items.findIndex(i=>i.id===slot.after)+1;
    if(slot.after!=null&&!start)throw Error();
    const page=items.slice(start,start+32);
    return {activity,level,candidates:page.map(({id,version})=>({id,version,payload:{activity,id}})),...(start+32<items.length?{next:page[31].id}:{})};
  }
  if(!items.length) throw Error();
  if(action==="check")return {activity,level};
  const item=action==="pin"?items.find(i=>i.id===slot.id&&i.version===slot.version):items[randomInt(items.length)];
  if(!item)throw Error();
  return {step_index:index,activity_key:activity,area:"wellbeing",level,params:{},completed:false,
    content:{id:item.id,content_version:item.version,language,payload:item.payload},assets:[]};
}
