import { createHmac, randomBytes } from 'node:crypto';
import { subject } from './consumerTrial.mjs';

const purposes = {
  brain: 'vyva_b2c_brain_weekly_v1',
  wellness: 'vyva_b2c_wellness_weekly_v1',
  med: 'vyva_b2c_med_reminder_v1',
  checkin: 'vyva_b2c_checkin_weekly_v1'
};
const linkPurpose = 'vyva_b2c_guest_link_v1';
const nowKey = () => process.env.B2C_CHECKIN_SCHEDULE_KEY;
const mac = value => createHmac('sha256', nowKey()).update(value).digest('hex');
const uuid = hex => hex.slice(0,32).replace(/(.{8})(.{4})(.{4})(.{4})(.{12})/,'$1-$2-$3-$4-$5');
const random = () => randomBytes(18).toString('base64url');
const mobile = /^\+(?:34|33)[67]\d{8}$/;
const valid = s => typeof s === 'string' && /^[\w-]{24}$/.test(s);
const enabled = () => process.env.B2C_SERVICE_LINKS === 'true' &&
  process.env.ACCOUNT_ACTIVITIES_ENABLED === 'true' && process.env.B2C_PUBLIC_TRIAL === 'true' &&
  process.env.VERCEL_ENV === 'production' && /^[a-f0-9]{64}$/.test(nowKey() ?? '') &&
  /^[a-f0-9]{64}$/.test(process.env.B2C_TRIAL_KEY ?? '');

// Only newly issued, public bookings have a browser proof. The raw receipt
// travels in a no-store response, never in a URL, DB field or WhatsApp.
export function guestReceipt(req,res,p) {
  delete p.guestProof;
  if (!enabled() || res.locals?.accountBooking || req.get('origin') !== 'https://start.vyva.life' ||
      !mobile.test(req.body.phone)) return {};
  const code = random();
  p.guestProof = {digest:mac('receipt:'+code),issued:Date.now()};
  return {linkCode:code};
}

const normalize = x => String(x ?? '').replace(/[\s().-]/g,'').replace(/^00/,'+');
const sqlPhone = field => "regexp_replace(regexp_replace(coalesce("+field+",''),'[[:space:]().-]','','g'),'^00','+')";
async function owner(db,actor,profile,from) {
  // Only an unambiguous self profile may link. No proxy, delegate, invited
  // caregiver, duplicate contact or account substitution during a challenge.
  const {rows}=await db.query(
    'select u.id as actor,p.id as profile,u.phone_number as login,p.phone_number as phone,p.whatsapp_number as wa '+
    'from users u join profiles p on p.id=u.active_profile_id and p.id=u.id '+
    "join profile_memberships m on m.user_id=u.id and m.profile_id=p.id and m.role='elder' and m.status='active' "+
    "where p.proxy_initiator_id is null and p.account_status='enabled' and p.disabled_at is null "+
    "and p.stripe_subscription_id is null and p.subscription_tier='free' "+
    'and (($1::text is not null and u.id=$1 and p.id=$2) or ($1 is null and $3::text is not null and '+
    sqlPhone("coalesce(nullif(p.whatsapp_number,''),p.phone_number)")+'=$3)) for update of u,p,m',
    [actor,profile,from]);
  if(rows.length!==1)return;
  const r=rows[0], phone=normalize(r.wa||r.phone);
  if(!mobile.test(phone) || (from && phone!==from) ||
     [r.phone,r.wa,r.login].some(x=>x && normalize(x)!==phone))return;
  const conflicts=await db.query('select 1 from profiles p where p.id<>$1 and ('+
    sqlPhone('p.phone_number')+'=$2 or '+sqlPhone('p.whatsapp_number')+'=$2) union all '+
    'select 1 from users u where u.id<>$1 and '+sqlPhone('u.phone_number')+'=$2 union all '+
    "select 1 from profile_memberships where profile_id=$1 and status='active' and role='elder' and user_id<>$1 limit 1",
    [r.profile,phone]);
  if(conflicts.rows.length)return;
  return {phone,identity:mac(JSON.stringify(['owner',r.actor,r.profile,phone]))};
}

async function transition(db,service,user,input) {
  const {phone,identity}=user;
  const purpose=purposes[service], recipient=mac(purpose+phone);
  const check=service==='checkin';
  if(check) {
    const invite=await db.query("select metadata from communications_log where id=$1 and purpose='vyva_b2c_weekly_invite_v1' for update",
      [uuid(mac(purpose+'invite/'+phone))]);
    const v=invite.rows[0]?.metadata;
    if(v && ['sending','pending'].includes(v.phase) && v.expires>Date.now())return;
  }
  const schedule=await db.query('select metadata from communications_log where id=$1 and purpose=$2 and recipient=$3 for update',
    [uuid(recipient),purpose,recipient]);
  const data=schedule.rows[0]?.metadata;
  const active=check ? (data?.phase==='active' && data.consent===true ? data : null) : data?.active;
  if(!active || active.paid || active.subscriber || active.trial!==subject(phone) ||
     (data.pending && data.pending.expires>Date.now()))return;
  const proof=active.guestProof;
  if(!proof || !/^[a-f0-9]{64}$/.test(proof.digest) || !Number.isSafeInteger(proof.issued))return;
  const trial=await db.query('select floor(extract(epoch from ends_at)*1000)::bigint as deadline from vyva_private.consumer_trial where subject=$1 and ends_at>clock_timestamp() for share',[active.trial]);
  const deadline=Number(trial.rows[0]?.deadline);
  if(!Number.isSafeInteger(deadline) || deadline!==active.trialEndsAt)return;
  // A separate receipt record cannot be resurrected by a scheduler retry.
  // Always resolve from the current active version; a replacement cannot inherit it.
  const ref=mac(JSON.stringify([linkPurpose,recipient,proof.digest,active.sender,check?active.receipt:active.confirmed]));
  const id=uuid(ref);
  const record=await db.query('select metadata from communications_log where id=$1 and purpose=$2 and recipient=$3 for update',[id,linkPurpose,ref]);
  const prior=record.rows[0]?.metadata;
  const now=Date.now();
  if(now>=deadline)return;
  if(input.action==='status')return prior?.state==='linked' && prior.identity===identity ?
    {state:'linked',service,deadline} : undefined;
  if(proof.issued>now || now>=proof.issued+30*60000)return;
  if(input.action==='begin'){
    if(mac('receipt:'+input.code)!==proof.digest)return;
    // Only the original account can renew an expired, unconsumed challenge.
    // Never extend the original browser receipt or the trial window.
    if(prior && (prior.state!=='waiting' || prior.identity!==identity ||
       !Number.isSafeInteger(prior.expires) || prior.expires>now))return;
    const challenge=random();
    const state={state:'waiting',identity,challenge:mac('challenge:'+challenge),created:now,
      expires:Math.min(now+5*60000,proof.issued+30*60000,deadline)};
    const result=prior ? await db.query("update communications_log set metadata=$4::jsonb where id=$1 and purpose=$2 and recipient=$3 and metadata=$5::jsonb returning id",
      [id,linkPurpose,ref,JSON.stringify(state),JSON.stringify(prior)]) :
      await db.query("insert into communications_log(id,channel,recipient,purpose,status,metadata) values ($1,'whatsapp',$2,$3,'accepted',$4::jsonb) on conflict(id) do nothing returning id",
      [id,ref,linkPurpose,JSON.stringify(state)]);
    if(result.rows.length)return {state:'waiting',message:'LINK VYVA '+service+' '+challenge,expires:state.expires};
  }else if(input.action==='prove'){
    if(prior?.state!=='waiting' || prior.identity!==identity || prior.challenge!==mac('challenge:'+input.code) ||
      active.sender!==input.sender || !Number.isFinite(input.at) || input.at+999<prior.created ||
      input.at>now+5000 || input.at>=prior.expires || now>=prior.expires)return;
    const updated=await db.query("update communications_log set metadata=$4::jsonb where id=$1 and purpose=$2 and recipient=$3 and metadata=$5::jsonb returning id",
      [id,linkPurpose,ref,JSON.stringify({state:'linked',identity,at:now,consent:'self-service-link-v1'}),JSON.stringify(prior)]);
    if(updated.rows.length)return {state:'linked'};
  }
}

async function transact(pool,service,actor,profile,from,input){
  if(!enabled() || !Object.hasOwn(purposes,service))return;
  // Retry only aborted transactions. The callback has no external side effects.
  const maxAttempts=5;
  for(let attempt=0;attempt<maxAttempts;attempt++){
    try{return await attemptLink(pool,service,actor,profile,from,input)}
    catch(err){
      if(attempt+1===maxAttempts || !['40001','40P01'].includes(err?.code))throw err;
      // Release the connection first and let competing confirmations commit.
      await new Promise(resolve=>setTimeout(resolve, (20+Math.floor(Math.random()*20))*2**attempt));
    }
  }
}

async function attemptLink(pool,service,actor,profile,from,input){
  const db=await pool.connect();
  try{
    await db.query('begin isolation level serializable');
    const user=await owner(db,actor,profile,from);
    const result=user && await transition(db,service,user,input);
    await db.query('commit');
    return result;
  }catch(err){
    await db.query('rollback');
    throw err;
  }finally{db.release()}
}

export async function accountLink(req,res,pool){
  res.set('Cache-Control','private, no-store');
  const actor=req.user?.id,profile=req.get('X-VYVA-Profile');
  const {service,action,code,self}=req.body??{};
  if(!enabled() || !actor || !profile || !req.user.authProvider || actor!==profile ||
     req.get('origin')!=='https://v2.vyva.life' || !req.is('application/json') ||
     typeof service!=='string' || !Object.hasOwn(purposes,service) ||
     !(action==='status' || (action==='begin' && valid(code) && self===true)))return res.sendStatus(403);
  try{
    const result=await transact(pool,service,actor,profile,null,{action,code});
    return res.json(result ?? {state:'unavailable'});
  }catch{return res.sendStatus(503)}
}

// Called only by the signature-checked inbound handler, after market/line filtering.
export async function consumeLink(pool,route,m){
  if(m.type!=='text' || !/^LINK VYVA\b/i.test(m.text))return false;
  const parts=/^LINK VYVA (brain|med|wellness|checkin) ([\w-]{24})$/.exec(m.text);
  if(parts && mobile.test(m.from) && m.from.startsWith(route.prefix))
    await transact(pool,parts[1],null,null,m.from,{action:'prove',sender:route.phoneId,code:parts[2],at:Date.parse(m.receivedAt)});
  return true;
}
