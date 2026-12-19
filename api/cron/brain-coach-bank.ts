import { pool } from '../../server/db.js';
import { build, sqlFor, locales, neutral, touchKeys, voiceKeys } from '../../server/lib/brainCoach/replenish.mjs';
import { verifyTouch } from '../../server/lib/brainCoach/verifyTouch.mjs';

const inventory = `select level,count(*) filter(where is_active)::int n,count(*)::int issued,
 min(reviewed_at) since from public.bc_content_items where reviewed_by='automatic_bank19_validated'
 and activity_key=$1 and language is not distinct from $2 group by level`;

export default async function handler(req: {method?:string,headers:{authorization?:string}},res: {status(code:number):{end():void,json(value:unknown):void}}) {
  if(req.method!=='GET'||process.env.VERCEL_ENV!=='production'||!process.env.CRON_SECRET||
    req.headers.authorization!=='Bearer '+process.env.CRON_SECRET)return res.status(403).end();
  const started=Date.now(), failed:string[]=[];
  let ready=0, pending=false;
  const db=await pool.connect();
  try {
    const {rows:assets}=await db.query("select id,activity_key,labels,attributes from public.bc_content_assets where is_active and activity_key in ('category_sort','face_name_match') order by id");
    const pools=Object.fromEntries(['category_sort','face_name_match'].map(k=>[k,assets.filter(a=>a.activity_key===k).map(a=>a.id)]));
    outer: for(const locale of locales)for(const k of [...voiceKeys,...touchKeys]){
      const shared=neutral.includes(k);
      if(shared&&locale!==locales[0])continue;
      if(Date.now()-started>190000){pending=true;break outer;}
      const params=[k,shared?null:locale.slice(0,2)];
      try {
        await db.query("begin; set local statement_timeout='45s'");
        if(!(await db.query("select pg_try_advisory_xact_lock(191219,19) ok")).rows[0].ok){
          await db.query('rollback');pending=true;break outer;
        }
        const {rows}=await db.query(inventory,params);
        const age=rows.length?Math.max(0,Date.now()-Math.min(...rows.map(r=>+new Date(r.since)))):0;
        const goal=Math.min(345,300+5*Math.floor(age/604800000));
        if(rows.length!==5||rows.some(r=>r.n<goal)){
          const amount=Math.min(350,goal+Math.max(0,...rows.map(r=>r.issued-r.n),...rows.filter(r=>r.n<goal).map(r=>r.issued-goal+5)));
          const items=build(k,locale,pools,amount);
          if(touchKeys.includes(k))for(const lang of shared?locales:[locale]){
            verifyTouch(k,items,assets.filter(a=>a.activity_key===k),lang.slice(0,2));
          }
          await db.query(sqlFor(k,locale,items,false).replace(/^begin;/,'').replace(/commit;$/,''));
          const after=(await db.query(inventory,params)).rows;
          if(after.length!==5||after.some(r=>r.n<300))throw Error('Insufficient coverage');
          if(after.some(r=>r.n<goal))pending=true;
        }
        await db.query('commit');ready++;
      } catch(error) {
        await db.query('rollback');
        failed.push(k+'/'+locale);
        console.error('bank validation',k,locale,(error as {code?:string}).code??'reference');
      }
    }
  } finally {db.release();}
  console.info("Brain Coach inventory",{ready,pending,failed:failed.length});
  return res.status(failed.length?500:200).json({ready,pending,failed});
}
