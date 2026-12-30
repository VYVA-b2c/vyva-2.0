import { validName, notices, dismissNotice } from "./medNotices.mjs";
import { sameOwner, stillPaid } from "./medPaid.mjs";
import { localDay, localStamp, validZone, wallTime } from "./scheduleZone.mjs";
import { scheduleStore } from "./brainSchedule.mjs";
import { activateMed, atomic, reserveMed, tracked } from "./medTrial.mjs";
import { protect, reveal } from "./publicCheckin.mjs";

export const purpose = "vyva_b2c_med_reminder_v1";
const day = 86400000;
export const names = ["vyva_med_schedule_v1", "vyva_med_reminder_v1"];
// Verified template copy, in order: consent, reminder, buttons, acknowledgements.
export const copy = {
  en: ["Confirm your VYVA WhatsApp reminders for {{1}} at {{2}}. This replaces any previous Med Manager schedule. Send STOP MED to stop.",
    "Your VYVA medication reminder. Check your current plan. Send STOP MED to stop.",
    "Confirm","Cancel","WhatsApp reminders confirmed. Send STOP MED to stop.","Request cancelled.","Reminders stopped.","Please choose a new time."],
  fr: ["Confirmez vos rappels VYVA sur WhatsApp pour {{1}} à {{2}}. Ce programme remplace vos anciens rappels de médicaments. Envoyez STOP MED pour arrêter.",
    "Votre rappel de médicaments VYVA. Consultez votre programme actuel. Envoyez STOP MED pour arrêter.",
    "Confirmer","Annuler","Rappels WhatsApp confirmés. Envoyez STOP MED pour arrêter.","Demande annulée.","Rappels arrêtés.","Choisissez un autre horaire."],
  es: ["Confirma tus recordatorios de VYVA por WhatsApp para {{1}} a las {{2}}. Sustituyen los anteriores de medicación. Envía STOP MED para parar.",
    "Tu recordatorio de medicación de VYVA. Consulta tu plan actual. Envía STOP MED para parar.",
    "Confirmar","Cancelar","Recordatorios de WhatsApp confirmados. Envía STOP MED para parar.","Solicitud cancelada.","Recordatorios detenidos.","Elige otra hora."],
  de: ["Bestätigen Sie Ihre VYVA-Erinnerungen per WhatsApp für {{1}} um {{2}}. Sie ersetzen bisherige Medikamentenerinnerungen. Zum Beenden STOP MED senden.",
    "Ihre VYVA-Medikamentenerinnerung. Prüfen Sie Ihren aktuellen Plan. Zum Beenden STOP MED senden.",
    "Bestätigen","Abbrechen","WhatsApp-Erinnerungen bestätigt. Zum Beenden STOP MED senden.","Anfrage abgebrochen.","Erinnerungen beendet.","Bitte wählen Sie eine andere Uhrzeit."],
  pt: ["Confirme os lembretes da VYVA por WhatsApp para {{1}} às {{2}}. Substituem os lembretes de medicação anteriores. Envie STOP MED para parar.",
    "O seu lembrete de medicação da VYVA. Consulte o plano atual. Envie STOP MED para parar.",
    "Confirmar","Cancelar","Lembretes por WhatsApp confirmados. Envie STOP MED para parar.","Pedido cancelado.","Lembretes desativados.","Escolha outra hora."],
};
const locale = l => ({ en:"en_GB", pt:"pt_PT" })[l] || l;
// Each pair is [schedule confirmation, reminder]. Keep IDs as strings.
const templateIds = {
  "1851759699426948": { // VYVA Care France
    en: ["1505362151783230", "2217961522175791"],
    fr: ["1531876635521120", "29233453963024185"],
    es: ["2876710962725082", "2118501062108112"],
    de: ["1140397305721992", "1198374202730037"],
    pt: ["997209773260054", "1594406292595241"],
  },
  "1154439700568227": { // VYVA health, Spain
    en: ["2208086053155436", "3084609951885174"],
    fr: ["1578811504075673", "1900319794303837"],
    es: ["1108620958862656", "1836312487598583"],
    de: ["1479344071064544", "1491465336474641"],
    pt: ["1718008799775098", "2095242454445149"],
  },
};

// Only these six IDs were classified as Marketing. A successful appeal
// restores Utility eligibility without changing the registered identity.
const marketing = new Set(Object.values(templateIds).flatMap(
  account => [account.fr[0], account.pt[0], account.en[1]]
));

function approved(t,l,i,accountId) {
  const id = templateIds[accountId]?.[l]?.[i];
  if (typeof id !== "string" || t?.id !== id) return false;
  if (t.category !== "UTILITY" && !(t.category === "MARKETING" && marketing.has(id))) return false;
  const c=t.components;
  return t.status==="APPROVED" && t.language===locale(l)
    && t.name===names[i] && Array.isArray(c) && c.length===(i?1:2)
    && c[0]?.type==="BODY" && c[0].text===copy[l][i]
    && (i===1 || (c[1]?.type==="BUTTONS" && Array.isArray(c[1].buttons) && c[1].buttons.length===2 &&
      c[1].buttons.every((v,j)=>v?.type==="QUICK_REPLY" && v.text===copy[l][2+j])));
}

// Graph v27's exact-name filter can return just one translation. Fetch the
// account's Med Manager variants together, then match exact name and locale.
export async function medTemplatesReady(c, language, initial, graph) {
  const accountId = c.route.accountId;
  if (!Object.hasOwn(templateIds, accountId) || !Object.hasOwn(copy, language)) return false;
  const { data } = await graph(c, accountId +
    "/message_templates?name_or_content=vyva_med_&fields=id,name,language,category,status,components&limit=100");
  if (!Array.isArray(data)) return false;
  return (initial ? [0, 1] : [1]).every(i => {
    const matches = data.filter(t => t?.name === names[i] && t.language === locale(language));
    return matches.length === 1 && approved(matches[0], language, i, accountId);
  });
}

export function nextMed(p,now) {
  if (p.schedules) {
    // One generic notification for all medicines due in the same local minute.
    const slots = p.schedules.map(row => nextMed({...row,timeZone:p.timeZone},now)).filter(Number.isFinite);
    return slots.length ? Math.min(...slots) : null;
  }
  const today = Date.parse(localDay(now,p.timeZone)+"T00:00Z");
  const anchor = Date.parse(p.start+"T00:00Z");
  // A spring-forward gap can skip an entire recurrence. Look one cycle further.
  const first=Math.max(today,anchor);
  for(let i=0;i<=2*(p.interval||7);i++){
    const at=first+i*day;
    const date=new Date(at);
    if(p.interval ? (at-anchor)/day%p.interval!==0 : !p.days.includes(String(date.getUTCDay()||7))) continue;
    const d=date.toISOString().slice(0,10);
    for(const time of p.times){
      const due=wallTime(d,time,p.timeZone);
      // Never move a nonexistent time into a later medication slot.
      if(due>now && localStamp(due,p.timeZone)===d+"T"+time) return due;
    }
  }
  return null;
}

function singlePlan(b,now,subscriber,maxTimes,medicineRow=false){
  if(!b || b.consent!==true || typeof b.language!=="string" || !Object.hasOwn(copy,b.language) || typeof b.phone!=="string" ||
     !/^\+(?:33[67]|34[67])\d{8}$/.test(b.phone) || !validZone(b.timeZone) ||
     !Array.isArray(b.times) || !b.times.length || b.times.length>maxTimes ||
     b.times.some(t=>typeof t!=="string"||!/^([01]\d|2[0-3]):[0-5]\d$/.test(t)) ||
     new Set(b.times).size!==b.times.length ||
     Object.keys(b).some(k=>!["phone","timeZone","consent","language","times","interval","start","days","trialOffers","firstName"].includes(k))) return;
  const today=localDay(now,b.timeZone);
  const p={language:b.language,timeZone:b.timeZone,times:[...b.times].sort(),start:today};
  if (Object.hasOwn(b,"trialOffers") || Object.hasOwn(b,"firstName")) {
    if (subscriber || b.trialOffers!==true || !validName(b.firstName)) return;
    p.firstName=b.firstName;
    p.trialOffers=true;
  }
  // Multi-medicine rows may set a local start for any frequency. Keep the
  // legacy single-schedule contract and default undated weekly rows to today.
  if(b.start!==undefined){
    if(typeof b.start!=="string" || !/^20\d\d-\d\d-\d\d$/.test(b.start) ||
       !Number.isFinite(Date.parse(b.start)) || new Date(b.start).toISOString().slice(0,10)!==b.start ||
       b.start<today) return;
    p.start=b.start;
  }
  if(b.days!==undefined){
    if(typeof b.days!=="string" || !/^[1-7]{1,7}$/.test(b.days) ||
       new Set(b.days).size!==b.days.length || b.interval!==undefined ||
       (!medicineRow && b.start!==undefined)) return;
    p.days=b.days;
  } else {
    if(!Number.isInteger(b.interval)||b.interval<2||b.interval>90||b.start===undefined) return;
    p.interval=b.interval;
  }
  const due=nextMed(p,now);
  if(due && (subscriber || due<now+7*day)) return p;
}

const shortText=(s,max)=>typeof s==="string" && s.trim().length>0 && s.length<=max && !/[\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]/u.test(s);

export function medPlan(b,now=Date.now(),subscriber=false) {
  if (!b || !Object.hasOwn(b,"medicines")) return singlePlan(b,now,subscriber,4);
  const {medicines,...common}=b;
  if (!Array.isArray(medicines) || !medicines.length || medicines.length>12 ||
      Object.keys(common).some(k=>!["phone","timeZone","consent","language","trialOffers","firstName"].includes(k))) return;
  const schedules=[], details=[], distinct=new Set();
  let plan;
  for (const item of medicines) {
    if (!item || !shortText(item.name,180) || !shortText(item.dosage,100) ||
        (item.instructions!==undefined && !shortText(item.instructions,320))) return;
    const {name,dosage,instructions,...row}=item;
    if (Object.keys(row).some(k=>!["times","days","interval","start"].includes(k))) return;
    const parsed=singlePlan({...common,...row},now,subscriber,6,true);
    if (!parsed) return;
    const {days,interval,start,times,...shared}=parsed;
    plan=shared;
    schedules.push({times,start,...(interval?{interval}:{days})});
    details.push({name:name.trim(),dosage:dosage.trim(),instructions:instructions?.trim()});
    times.forEach(t=>distinct.add(t));
  }
  // Reject excess slots before requesting WhatsApp confirmation.
  if (distinct.size>(subscriber?6:4)) return;
  return {...plan,schedules,details,times:[...distinct].sort()};
}

export function message(phone,p,nonce){
  const l=p.language, components=[];
  if(nonce){
    const days=p.schedules ? ({
      en:"your saved schedule",fr:"votre programme",es:"tu horario",de:"Ihren Zeitplan",pt:"o seu horário"
    })[l] : p.interval ? ({
      en:"every "+p.interval+" days from ", fr:"tous les "+p.interval+" jours à partir du ",
      es:"cada "+p.interval+" días desde ", de:"alle "+p.interval+" Tage ab ", pt:"a cada "+p.interval+" dias desde "
    })[l]+p.start : [...p.days].map(d=>new Intl.DateTimeFormat(l,{weekday:"short",timeZone:"UTC"})
      .format(Date.UTC(2024,0,Number(d)))).join(", ");
    components.push({type:"body",parameters:[days,p.times.join(", ")+" ("+p.timeZone+")"].map(text=>({type:"text",text}))});
    for(const [index,action] of ["yes","no"].entries())
      components.push({type:"button",sub_type:"quick_reply",index:String(index),
        parameters:[{type:"payload",payload:"med:"+nonce+":"+action}]});
  }
  return {messaging_product:"whatsapp",to:phone.slice(1),type:"template",
    template:{name:names[nonce?0:1],language:{code:locale(l)},components}};
}

const deadline = {
  en:"VYVA trial ends", fr:"Fin de l’essai VYVA", es:"Fin de la prueba de VYVA",
  de:"Ende des VYVA-Tests", pt:"Fim do período experimental do VYVA",
};
const unavailable = {
  en:"No reminders are available for this schedule within your VYVA trial.",
  fr:"Aucun rappel possible à ces horaires pendant votre essai VYVA.",
  es:"No hay recordatorios disponibles para este horario durante tu prueba de VYVA.",
  de:"Für diesen Zeitplan sind im VYVA-Test keine Erinnerungen verfügbar.",
  pt:"Não há lembretes disponíveis para este horário durante o período experimental do VYVA.",
};

const medStop=/^(stop|baja|arrêt|arreter|arrêter|cancelar|annuler|parar|stopp|abbrechen)( vyva| med)?[.!]?$/iu;
const base=scheduleStore({
  purpose,prefix:"med:",buildInvitation:message,nextOccurrence:nextMed,
  activate:async (db,phone,due,p,key)=>p.paid
    ? (await stillPaid(db,key,phone,p) ? {} : null)
    : p.subscriber ? null : activateMed(db,phone,due,p),
  protectExisting:(key,old,p)=>!sameOwner(key,old,p),
  unavailable:p=>p.paid || p.subscriber ? ({
    en:"Your subscription could not be verified. No changes were made.",
    fr:"Impossible de vérifier votre abonnement. Aucun changement.",
    es:"No se pudo verificar tu suscripción. No se hicieron cambios.",
    de:"Ihr Abo konnte nicht bestätigt werden. Keine Änderungen.",
    pt:"Não foi possível verificar a subscrição. Não houve alterações."
  })[p.language] : unavailable[p.language],
  confirmation:p=>p.paid ? copy[p.language][4] : copy[p.language][4]+" "+deadline[p.language]+" · "+
    new Intl.DateTimeFormat(locale(p.language).replace("_","-"),{
      timeZone:p.timeZone,dateStyle:"medium",timeStyle:"short"
    }).format(p.trialEndsAt)+" ("+p.timeZone+").",
  copy:Object.fromEntries(Object.entries(copy).map(([l,v])=>[l,v.slice(4)])),
  stopPattern:medStop,
  specificPattern:/ med/i,
});

export const store = {
  ...base,
  request(db,key,route,phone,p,send,now) {
    // Only recurrence rules are needed by the dispatcher. Protect the matching
    // record in the same order, including after the pending envelope is opened.
    const {details,...schedule}=p;
    if (details) schedule.sealedMedicines=protect(key,JSON.stringify(details));
    return base.request(db,key,route,phone,schedule,
      body=>tracked(db,route,phone,"schedule",body,send),now);
  },
  async receive(db,key,route,m,reply,now) {
    if (m.payload?.startsWith("med:later:")) {
      await dismissNotice(db,base.owner(key,m.from).id,purpose,m,route);
      return true;
    }
    if (!m.payload?.startsWith("med:")) {
      const handled=await base.receive(db,key,route,m,reply,now);
      // Expiry removes active before the final notice. A concurrent STOP must
      // still be able to veto that notice even when there is no schedule left.
      if (m.type==="text" && medStop.test(m.text.trim())) {
        const stamp=Date.parse(m.receivedAt);
        if (Number.isFinite(stamp) && stamp<=(now??Date.now())+60000)
          await db.query(`update communications_log set metadata=metadata-'medEndConsent'
            where id=$1 and purpose=$2 and metadata->'medEndConsent'->>'sender'=$3
              and (metadata->'medEndConsent'->>'confirmed')::bigint<=$4`,
            [base.owner(key,m.from).id,purpose,route.phoneId,stamp+999]);
      }
      return handled;
    }
    // A competing cancellation, replacement or duplicate tap must not start
    // the trial unless its matching activation commits in the same transaction.
    let response;
    const handled = await atomic(db,async tx=>{
      await tx.query("select id from communications_log where id=$1 and purpose=$2 for update",
        [base.owner(key,m.from).id,purpose]);
      return base.receive(tx,key,route,m,text=>{response=text},now);
    });
    if (response) await reply(response);
    return handled;
  }
};

// Advance reminders even if marketing is disabled. Never replay a skipped notice.
export async function maintainMed(db,now=Date.now()) {
  await db.query(`update vyva_private.med_delivery set state='unknown'
    where state in ('reserved','accepted','sent') and changed_at < clock_timestamp()-interval '24 hours'`);
  const { rows }=await db.query(`with due as (
      select id,metadata->'active' as plan from communications_log
      where purpose=$1 and (metadata->'active'->>'trialEndsAt')::bigint <= $3
        and ((metadata->'active'->>'trialEndsAt')::bigint <= $2 or not (metadata ? 'medEndingAt'))
      for update
    )
    update communications_log c set metadata=
      case when (due.plan->>'trialEndsAt')::bigint <= $2
        then (c.metadata-'active') || jsonb_build_object('medEndedAt',due.plan->'trialEndsAt')
          || case when due.plan->'trialOffers'='true'::jsonb then
            jsonb_build_object('medEndConsent',jsonb_build_object('sender',due.plan->'sender',
              'confirmed',due.plan->'confirmed','trial',due.plan->'trial'))
          else '{}'::jsonb end
        else jsonb_set(c.metadata,'{medEndingAt}',due.plan->'trialEndsAt') end
    from due where c.id=due.id
    returning c.id,due.plan,c.metadata ? 'medEndedAt' as ended`,
    [purpose,now,now+day]);
  return rows.filter(({plan})=>plan.trial && !plan.paid && plan.trialOffers===true && plan.sealedFirstName)
    .map(({id,plan,ended})=>{
      const kind=ended?"ended":"ending";
      return {id,plan,kind,at:now,language:plan.language,draft:notices[plan.language][kind]};
    });
}

export async function dispatchMed({id,metadata:old},{db,key,routeFor,eligible,send,clock=Date.now}){
  const p=old.active, now=clock();
  if(!p?.due || p.due>now) return;
  // A legacy account booking lacks the verified payment binding. Keep the
  // schedule available for its owner to reconfirm, but never dial or retry it.
  if(!p.trial && !p.paid){
    await store.change(db,id,old,{...old,active:{...p,due:null,outcome:"reconfirm"}});
    return;
  }
  if(!p.paid && (!p.trialEndsAt || now>=p.trialEndsAt)){
    await store.change(db,id,old,{...old,active:null});
    return;
  }
  const phone=reveal(key,p.number),c=routeFor(phone);
  if(!c || c.route.phoneId!==p.sender || c.route.line!==p.line || store.owner(key,phone).id!==id) return;
  if(p.paid && !await stillPaid(db,key,phone,p)){
    await store.change(db,id,old,{...old,active:null});
    return;
  }
  const fresh=()=>clock()-p.due<60000 && (!!p.paid || clock()<p.trialEndsAt);
  const date=localDay(p.due,p.timeZone);
  const count=p.day===date ? p.count : 0;
  const ok=fresh() && (!p.paid || count<(p.schedules?6:4)) && await eligible(c,phone,p);
  const due=nextMed(p,clock());
  const claim={...old,active:{...p,day:date,count:count+Number(!!ok),due:p.paid || (due && due<p.trialEndsAt) ? due : null,
    expires:p.trialEndsAt,last:p.due,outcome:!fresh()?"missed":ok?"claimed":"blocked"}};
  if(!await store.change(db,id,old,claim) || !ok || !fresh()) return;
  if(!p.paid && !await reserveMed(db,p,phone,clock())){
    await store.change(db,id,claim,{...claim,active:{...claim.active,outcome:"limited"}});
    return;
  }
  await tracked(db,c.route,phone,"reminder",message(phone,p),async body=>{
    if(p.paid && !await stillPaid(db,key,phone,p)) throw Error("Med subscription changed");
    const current=(await store.read(db,id))?.active;
    if(current?.last!==p.due || current.confirmed!==p.confirmed || !fresh())
      throw Error("Med schedule changed or expired");
    return send(c,body);
  });
}
