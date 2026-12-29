import { subject } from "./consumerTrial.mjs";
import { reveal } from "./publicCheckin.mjs";
import { noticeRequest, registration } from "./medNotices.mjs";
import { tracked } from "./medTrial.mjs";

const day=86400000, grace=900000;
const sources=["vyva_b2c_checkin_weekly_v1","vyva_b2c_brain_weekly_v1",
  "vyva_b2c_wellness_weekly_v1","vyva_b2c_med_reminder_v1"];
const active=m=>m?.phase==="active" ? m : m?.active;

// Read confirmed schedules only. Pending invitations, revoked consent and
// subscriber bookings cannot create a marketing audience.
export async function dueNotices(db,now) {
  const {rows}=await db.query(`with sources as (
    select id,purpose,case when metadata->>'phase'='active' then metadata else metadata->'active' end p
    from communications_log where purpose=any($1::text[])
  ) select id,purpose,p,floor(extract(epoch from t.ends_at)*1000)::bigint as deadline
    from sources join vyva_private.consumer_trial t on t.subject=p->>'trial'
    where p->'trialOffers'='true'::jsonb and p ? 'sealedFirstName'
      and not (p ? 'subscriber' or p ? 'paid')
      and ((t.ends_at>to_timestamp(($2::float8-$3)/1000) and t.ends_at<=to_timestamp($2::float8/1000)
        and not t.claims ? 'notice:ended') or
       (t.ends_at>to_timestamp(($2::float8+$4-$3)/1000) and t.ends_at<=to_timestamp(($2::float8+$4)/1000)
        and not t.claims ? 'notice:ending'))
    order by coalesce(p->>'confirmed',p->>'stamp') desc`,[sources,now,grace,day]);
  return rows.map(({id,purpose,p,deadline})=>({id,purpose,plan:{...p,trialEndsAt:Number(deadline)},
    kind:now>=Number(deadline)?"ended":"ending"}));
}

// Suppression only. A matching phone never grants access to a paid account.
export async function hasSubscription(db,phone) {
  const {rows}=await db.query(`select exists(select 1 from profiles p
    where p.subscription_status in ('active','trialing') and p.stripe_subscription_id is not null
      and p.subscription_tier in ('essential','plus','premium','unlimited')
      and exists(select 1 from unnest(array[p.phone_number,p.whatsapp_number]) as numbers(n)
        where regexp_replace(regexp_replace(n,'[^0-9]','','g'),'^00','')=$1)) as paid`,[phone.slice(1)]);
  return rows[0]?.paid!==false;
}

export async function sendShared(event,deps) {
  const {key,db,enabled,optedOut,routeFor,graph,send,clock=Date.now}=deps;
  const {kind,plan:p,id,purpose}=event;
  if (!enabled() || !sources.includes(purpose)) return false;
  const phone=reveal(key,p.number), c=routeFor(phone);
  if (!c || p.trial!==subject(phone) || !/^\+(33|34)[67]\d{8}$/.test(phone)) return false;
  const due=p.trialEndsAt-(kind==="ending"?day:0);
  const current=async()=>{
    if (!enabled() || clock()<due || clock()>=due+grace ||
        await optedOut(phone,p.confirmed??p.stamp,purpose)!==false || await hasSubscription(db,phone)) return false;
    const {rows}=await db.query("select metadata from communications_log where id=$1 and purpose=$2",[id,purpose]);
    const a=active(rows[0]?.metadata);
    return a?.trialOffers===true && !a.paid && !a.subscriber &&
      ["number","sealedFirstName","trial","confirmed","stamp","line","sender","language"].every(k=>a[k]===p[k]);
  };
  if (!await current()) return false;
  const expected=registration(p.language,kind);
  const r=await graph(c,c.route.accountId+"/message_templates?name="+expected.name+
    "&fields=id,name,language,category,status,components&limit=100");
  if (!Array.isArray(r?.data)||r.paging?.next) return false;
  const matches=r.data.filter(t=>t.name===expected.name&&t.language===expected.language);
  if(matches.length!==1)return false;
  const req=noticeRequest({...event,at:clock()},key,c.route,matches[0]);
  if(!req || !await current())return false;
  const milestone="notice:"+kind;
  // Atomic per participant across all modules, languages and scheduler replicas.
  // Never replay an uncertain provider result.
  const claim=await db.query(`update vyva_private.consumer_trial set claims=claims||jsonb_build_object($2::text,$3::jsonb)
    where subject=$1 and not claims ? $2 and floor(extract(epoch from ends_at)*1000)::bigint=$4 returning subject`,
    [p.trial,milestone,JSON.stringify({nonce:req.nonce,sender:p.sender,account:c.route.accountId}),p.trialEndsAt]);
  if(!claim.rows.length)return false;
  const receipt=await tracked(db,c.route,phone,kind,req.body,async body=>{
    if(!await current())throw Error("Trial notice no longer eligible");
    return send(c,body);
  });
  await db.query(`update vyva_private.consumer_trial set claims=jsonb_set(claims,array[$2::text,'parent'],to_jsonb($3::text))
    where subject=$1 and claims->$2->>'nonce'=$4`,[p.trial,milestone,receipt,req.nonce]);
  return true;
}

export async function dismissShared(db,route,m) {
  const match=/^med:later:(ending|ended):([a-f0-9-]{36})$/.exec(m.payload);
  if(!match||!m.replyTo||m.type!=="button")return;
  await db.query(`update vyva_private.consumer_trial set claims=jsonb_set(claims,array[$2::text,'dismissed'],'true'::jsonb)
    where subject=$1 and claims->$2->>'nonce'=$3 and claims->$2->>'parent'=$4
    and claims->$2->>'sender'=$5 and claims->$2->>'account'=$6`,
    [subject(m.from),"notice:"+match[1],match[2],m.replyTo,route.phoneId,route.accountId]);
}
