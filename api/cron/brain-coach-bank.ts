import { randomInt } from 'node:crypto';
import { ACTIVE_VOICE_QUESTION_SQL } from '../../server/lib/brainCoach/voiceSessions.js';
import { pool } from '../../server/db.js';
import { demandSize, freshBatch, sqlFor, locales, neutral, touchKeys, voiceKeys } from '../../server/lib/brainCoach/replenish.mjs';
import { verifyTouch } from '../../server/lib/brainCoach/verifyTouch.mjs';

const localDemand = `with history as (
 select s.profile_id,lower(left(s.language,2)) lang,st.content_item_id id
 from public.bc_sessions s join public.bc_session_steps st on s.id=st.session_id
 where not s.is_synthetic and st.content_item_id is not null
 union
 select s.profile_id,lower(left(s.language,2)),v::uuid
 from public.bc_sessions s cross join lateral jsonb_array_elements_text(case when jsonb_typeof(s.metadata->'voice_content_ids')='array' then s.metadata->'voice_content_ids' else '[]' end) v
 where not s.is_synthetic and v ~ '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$'
), usage_by_person as (
 select profile_id,lang,c.activity_key activity,c.level lvl,count(*) used
 from history h join public.bc_content_items c on c.id=h.id and c.is_active
 where c.language is null or c.language in (lang,case lang when 'en' then 'en-GB' when 'de' then 'de-DE' when 'es' then 'es-ES' when 'fr' then 'fr-FR' when 'pt' then 'pt-PT' end)
 group by 1,2,3,4
), highest as (select activity,lang,lvl,max(used) used from usage_by_person group by 1,2,3)
select h.activity,h.lang,h.lvl,n.stock,(n.stock-h.used)::int remaining from highest h
cross join lateral (select count(*)::int stock from public.bc_content_items c where c.activity_key=h.activity and c.level=h.lvl and c.is_active and (c.language is null or left(c.language,2)=h.lang)) n
where n.stock-h.used<100`;
const touchStock = 'select id from public.bc_content_items where activity_key=$2 and level=$3 and is_active and (language is null or language=left($1,2))';

export default async function handler(req: {method?:string,headers:{authorization?:string}},res: {status(code:number):{end():void,json(value:unknown):void}}) {
  if(req.method!=='GET'||process.env.VERCEL_ENV!=='production'||!process.env.CRON_SECRET||
    req.headers.authorization!=='Bearer '+process.env.CRON_SECRET)return res.status(403).end();
  const started=Date.now(), failed:string[]=[];
  let ready=0, pending=false;
  const db=await pool.connect();
  try {
    const {rows:assets}=await db.query("select id,activity_key,labels,attributes from public.bc_content_assets where is_active and activity_key in ('category_sort','face_name_match') order by id");
    const pools=Object.fromEntries(['category_sort','face_name_match'].map(k=>[k,assets.filter(a=>a.activity_key===k).map(a=>a.id)]));
    const requests=(await db.query('select * from bc_editorial.refill_demand order by remaining,requested_at')).rows;
    const local=(await db.query(localDemand)).rows;
    for(const request of [...requests,...local].sort((a,b)=>a.remaining-b.remaining)){
      if(Date.now()-started>190000){pending=true;break;}
      const {activity:k,lang,lvl,remaining,stock}=request;
      const locale=locales.find(x=>x.slice(0,2)===lang);
      const voice=voiceKeys.includes(k);
      if(!locale||(!voice&&!touchKeys.includes(k))||lvl<1||lvl>5)continue;
      try{
        await db.query("begin; set local statement_timeout='45s'");
        if(!(await db.query("select pg_try_advisory_xact_lock(191219,19) ok")).rows[0].ok){
          await db.query('rollback');pending=true;break;
        }
        const query=voice?ACTIVE_VOICE_QUESTION_SQL+"and c.activity_key=$2 and c.level=$3":touchStock;
        const params=[locale,k,lvl];
        const current=(await db.query(query,params)).rows.length;
        const amount=demandSize(remaining,stock,current);
        if(amount){
          const existing=voice?
            (await db.query("select prompt p from bc_editorial.voice_practice_items where activity_key=$1 and locale=$2",[k,locale])).rows:
            (await db.query("select payload b from public.bc_content_items where activity_key=$1 and (language is null or language=$2)",[k,lang])).rows;
          const items=freshBatch(k,locale,pools,lvl,existing,amount,randomInt(10000000,2**46));
          if(!items.length)throw Error('No novel validated exercises');
          if(!voice)for(const market of neutral.includes(k)?locales:[locale]){
            verifyTouch(k,items,assets.filter(a=>a.activity_key===k),market.slice(0,2));
          }
          await db.query(sqlFor(k,locale,items,false).replace(/^begin;/,'').replace(/commit;$/,''));
          const added=(await db.query(query,params)).rows.length-current;
          if(added<=0)throw Error('No new playable exercises');
          if(added<amount)console.warn('Limited novel inventory',k,locale,lvl,added);
        }
        if(request.requested_at)await db.query('delete from bc_editorial.refill_demand where activity=$1 and lang=$2 and lvl=$3 and stock=$4 and remaining=$5',[k,lang,lvl,stock,remaining]);
        await db.query('commit');ready++;
      }catch(error){
        await db.query('rollback');
        failed.push(k+'/'+lang+'/'+lvl);
        console.error('bank validation',k,lang,lvl,(error as {code?:string}).code??'reference');
      }
    }
  } finally {db.release();}
  console.info("Brain Coach inventory",{ready,pending,failed:failed.length});
  return res.status(failed.length?500:200).json({ready,pending,failed});
}
