// Read-only production release check. No invitation, schedule or message endpoints.
import { randomUUID, randomBytes } from "node:crypto";
import { pool } from "../server/db.ts";
import { paidOwner } from "../server/lib/medPaid.mjs";
import { forPhone } from "../server/routes/publicBrain.mjs";
import { scheduledContactOptedOut, liveScheduledRelayKey } from "../server/routes/vyvaHealthScheduledLive.ts";
import { medTemplatesReady } from "../server/lib/medReminder.mjs";
import { noticeRequest, registration } from "../server/lib/medNotices.mjs";
import { protect } from "../server/lib/publicCheckin.mjs";
const env=process.env;
const relay=liveScheduledRelayKey();
const result={delivery:"off",relay:!!relay,account:env.ACCOUNT_ACTIVITIES_ENABLED==="true",
  ui:env.VITE_ACCOUNT_ACTIVITIES==='true',cron:!!env.CRON_SECRET,trialKey:/^[a-f0-9]{64}$/.test(env.B2C_TRIAL_KEY||"")};
try {
  const who=randomUUID();
  result.unownedDenied=(await paidOwner(pool,who,randomUUID()))===null;
  await pool.query("select u.ends_at,u.claims,t.ends_at,d.ticket from vyva_private.consumer_trial u,vyva_private.med_trial t,vyva_private.med_delivery d limit 0");
  result.tables=true;
} catch { result.database="failed"; }
for (const [country,phone,account] of [["ES","+34600000000","1154439700568227"],["FR","+33600000000","1851759699426948"]]) {
  const status=result[country]={};
  try {
    if (relay) status.optOutLookup=typeof await scheduledContactOptedOut(relay,phone)==="boolean";
    const c=forPhone(phone);
    if (!c || c.route.accountId!==account) { status.route=false; continue; }
    status.route=true;
    const r=await fetch("https://graph.facebook.com/v27.0/"+account+"/message_templates?name_or_content=vyva_med_&fields=id,name,language,category,status,components&limit=100",
      {method:"GET",redirect:"error",signal:AbortSignal.timeout(10000),headers:{authorization:"Bearer "+env[c.route.tokenEnv]}});
    status.http=r.status;
    if (!r.ok) continue;
    const catalog=await r.json();
    if (catalog.paging?.next || !Array.isArray(catalog.data)) continue;
    for (const kind of ["ending","ended"]) {
      const url="https://graph.facebook.com/v27.0/"+account+"/message_templates?name="+registration("en",kind).name+
        "&fields=id,name,language,category,status,components&limit=100";
      const response=await fetch(url,{method:"GET",redirect:"error",signal:AbortSignal.timeout(10000),headers:{authorization:"Bearer "+env[c.route.tokenEnv]}});
      const extra=await response.json();
      if(!response.ok || extra.paging?.next || !Array.isArray(extra.data)) throw Error("Incomplete template set");
      catalog.data.push(...extra.data);
    }
    const key=randomBytes(32).toString("hex");
    for(const language of ["en","fr","es","pt","de"]) {
      const pair=await medTemplatesReady(c,language,true,async()=>catalog);
      const plan={language,trial:"synthetic",trialOffers:true,number:protect(key,phone),sealedFirstName:protect(key,"Alex"),
        sender:c.route.phoneId,line:c.route.line,timeZone:"UTC",trialEndsAt:Date.UTC(2030,0,2,12)};
      const notices=["ending","ended"].map(kind=>{
        const expected=registration(language,kind);
        const matches=catalog.data.filter(t=>t.name===expected.name && t.language===expected.language);
        const at=plan.trialEndsAt-(kind==="ending"?86400000:0);
        return matches.length===1 && !!noticeRequest({plan,kind,at},key,c.route,matches[0]);
      });
      status[language]=[pair,...notices].every(Boolean)?"pass":[pair,...notices];
    }
  } catch { status.failed=true; }
}
console.info("MED_CHECK "+JSON.stringify(result));
await pool.end();
