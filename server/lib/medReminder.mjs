import { localDay, localStamp, validZone, wallTime } from "./scheduleZone.mjs";
import { scheduleStore } from "./brainSchedule.mjs";
import { reserve } from "./consumerTrial.mjs";
import { reveal } from "./publicCheckin.mjs";

export const purpose = "vyva_b2c_med_reminder_v1";
const day = 86400000;
export const names = ["vyva_med_schedule_v1", "vyva_med_reminder_v1"];
// Med Manager template copy, in order: consent, reminder, buttons, acknowledgements.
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
export function approved(t,l,i) {
  const c=t?.components;
  return t?.status==="APPROVED" && ["UTILITY","MARKETING"].includes(t.category) && t.language===locale(l)
    && t.name===names[i] && Array.isArray(c) && c.length===(i?1:2)
    && c[0]?.type==="BODY" && c[0].text===copy[l][i]
    && (i===1 || (c[1]?.type==="BUTTONS" && c[1].buttons?.length===2 &&
      c[1].buttons.every((v,j)=>v.type==="QUICK_REPLY" && v.text===copy[l][2+j])));
}

export function nextMed(p,now) {
  const today = Date.parse(localDay(now,p.timeZone)+"T00:00Z");
  const anchor = Date.parse(p.start+"T00:00Z");
  for(let i=0;i<=7;i++){
    const at=today+i*day;
    if(at<anchor) continue;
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

export function medPlan(b,now=Date.now()){
  if(!b || b.consent!==true || typeof b.language!=="string" || !Object.hasOwn(copy,b.language) || typeof b.phone!=="string" ||
     !/^\+(?:33[67]|34[67])\d{8}$/.test(b.phone) || !validZone(b.timeZone) ||
     !Array.isArray(b.times) || !b.times.length || b.times.length>4 ||
     b.times.some(t=>typeof t!=="string"||!/^([01]\d|2[0-3]):[0-5]\d$/.test(t)) ||
     new Set(b.times).size!==b.times.length ||
     Object.keys(b).some(k=>!["phone","timeZone","consent","language","times","interval","start","days"].includes(k))) return;
  const today=localDay(now,b.timeZone);
  const p={language:b.language,timeZone:b.timeZone,times:[...b.times].sort(),start:today};
  if(b.days!==undefined){
    if(typeof b.days!=="string" || !/^[1-7]{1,7}$/.test(b.days) ||
       new Set(b.days).size!==b.days.length || b.interval!==undefined || b.start!==undefined) return;
    p.days=b.days;
  } else {
    if(!Number.isInteger(b.interval)||b.interval<2||b.interval>90 ||
       typeof b.start!=="string" || !/^20\d\d-\d\d-\d\d$/.test(b.start) ||
       !Number.isFinite(Date.parse(b.start)) || new Date(b.start).toISOString().slice(0,10)!==b.start ||
       b.start<today) return;
    p.start=b.start;
    p.interval=b.interval;
  }
  const due=nextMed(p,now);
  if(due && due<now+7*day) return p;
}

export function message(phone,p,nonce){
  const l=p.language, components=[];
  if(nonce){
    const days=p.interval ? ({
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

export const store=scheduleStore({
  purpose,useTrial:true,prefix:"med:",buildInvitation:message,nextOccurrence:nextMed,
  copy:Object.fromEntries(Object.entries(copy).map(([l,v])=>[l,v.slice(4)])),
  stopPattern:/^(stop|baja|arrêt|arreter|arrêter|cancelar|annuler|parar|stopp|abbrechen)( vyva| med)?[.!]?$/iu,
  specificPattern:/ med/i,
});

export async function dispatchMed({id,metadata:old},{db,key,routeFor,eligible,send,clock=Date.now}){
  const p=old.active, now=clock();
  if((!p?.trial && !p?.subscriber) || !p.due || p.due>now) return;
  const phone=reveal(key,p.number),c=routeFor(phone);
  if(!c || c.route.phoneId!==p.sender || c.route.line!==p.line || store.owner(key,phone).id!==id) return;
  const fresh=()=>clock()-p.due<60000;
  const ok=fresh() && await eligible(c,phone,p);
  const due=nextMed(p,clock());
  const claim={...old,active:{...p,due,expires:due||now,last:p.due}};
  if(!await store.change(db,id,old,claim) || !ok || !fresh()) return;
  // Claim once even on an ambiguous provider timeout. Do not retry old slots.
  const allowed=await reserve(db,p,phone,"med:"+p.due);
  if(!allowed){
    await store.change(db,id,claim,{...claim,active:null});
    return;
  }
  const current=(await store.read(db,id))?.active;
  if(current?.last===p.due && current.confirmed===p.confirmed && fresh())
    await send(c,message(phone,p));
}
