import { randomUUID } from "node:crypto";
import { localDay } from "./scheduleZone.mjs";
import { reveal } from "./publicCheckin.mjs";
export const plans = "https://v2.vyva.life/settings/subscription";
export const notices = {
  "en": {
    "language": "en_GB",
    "example": "Alex",
    "continue": "Continue with VYVA",
    "dismiss": "Not now",
    "ending": "Hi {{1}} 👋\n\nJust a little reminder that your free Med Manager trial ends tomorrow.\n\nIf you'd like to keep receiving your medication reminders, you can continue with a VYVA subscription.\n\nOtherwise, your reminders will stop automatically when your trial ends. You won’t be charged.\n\n💜 Your VYVA team",
    "ended": "Hi {{1}} 👋\n\nYour free Med Manager trial has now ended, and your medication reminders have stopped.\n\nWe hope they made your daily routine a little easier.\n\nWhenever you're ready, you can continue with VYVA and set up your reminders again.\n\n💜 Your VYVA team"
  },
  "es": {
    "language": "es",
    "example": "Ana",
    "continue": "Continuar con VYVA",
    "dismiss": "Ahora no",
    "ending": "Hola, {{1}} 👋\n\nSolo queríamos recordarte que tu prueba gratuita de Med Manager termina mañana.\n\nSi quieres seguir recibiendo tus recordatorios de medicación, puedes continuar con una suscripción a VYVA.\n\nSi no, los recordatorios se detendrán automáticamente al terminar la prueba. No se te cobrará nada.\n\n💜 Tu equipo de VYVA",
    "ended": "Hola, {{1}} 👋\n\nTu prueba gratuita de Med Manager ha terminado y tus recordatorios de medicación se han detenido.\n\nEsperamos que te hayan hecho el día a día un poco más fácil.\n\nCuando quieras, puedes continuar con VYVA y volver a configurar tus recordatorios.\n\n💜 Tu equipo de VYVA"
  },
  "fr": {
    "language": "fr",
    "example": "Camille",
    "continue": "Continuer avec VYVA",
    "dismiss": "Pas maintenant",
    "ending": "Bonjour {{1}} 👋\n\nUn petit rappel pour vous dire que votre essai gratuit de Med Manager se termine demain.\n\nSi vous souhaitez continuer à recevoir vos rappels de médicaments, vous pouvez souscrire un abonnement VYVA.\n\nSinon, vos rappels s’arrêteront automatiquement à la fin de votre essai. Rien ne vous sera facturé.\n\n💜 Votre équipe VYVA",
    "ended": "Bonjour {{1}} 👋\n\nVotre essai gratuit de Med Manager est terminé et vos rappels de médicaments se sont arrêtés.\n\nNous espérons qu’ils vous ont facilité un peu la vie au quotidien.\n\nQuand vous le souhaitez, vous pouvez continuer avec VYVA et reconfigurer vos rappels.\n\n💜 Votre équipe VYVA"
  },
  "de": {
    "language": "de",
    "example": "Lena",
    "continue": "Weiter mit VYVA",
    "dismiss": "Jetzt nicht",
    "ending": "Hallo {{1}} 👋\n\nEine kleine Erinnerung für Sie. Ihr kostenloser Test von Med Manager endet morgen.\n\nWenn Sie weiterhin an Ihre Medikamente erinnert werden möchten, können Sie ein VYVA-Abo abschließen.\n\nAndernfalls enden Ihre Erinnerungen automatisch mit dem Testzeitraum. Es entstehen Ihnen keine Kosten.\n\n💜 Ihr VYVA-Team",
    "ended": "Hallo {{1}} 👋\n\nIhr kostenloser Test von Med Manager ist beendet und Sie erhalten keine Medikamentenerinnerungen mehr.\n\nWir hoffen, dass die Erinnerungen Ihren Alltag ein wenig erleichtert haben.\n\nSie können jederzeit mit VYVA weitermachen und Ihre Erinnerungen wieder einrichten.\n\n💜 Ihr VYVA-Team"
  },
  "pt": {
    "language": "pt_PT",
    "example": "Rita",
    "continue": "Continuar com a VYVA",
    "dismiss": "Agora não",
    "ending": "Olá, {{1}} 👋\n\nSó queríamos lembrar que o período experimental gratuito do Med Manager termina amanhã.\n\nSe quiser continuar a receber os seus lembretes de medicação, pode fazê-lo com uma subscrição da VYVA.\n\nCaso contrário, os lembretes serão interrompidos automaticamente no fim do período experimental. Não lhe será cobrado qualquer valor.\n\n💜 A sua equipa VYVA",
    "ended": "Olá, {{1}} 👋\n\nO período experimental gratuito do Med Manager terminou e os seus lembretes de medicação foram interrompidos.\n\nEsperamos que tenham tornado o seu dia a dia um pouco mais fácil.\n\nQuando quiser, pode continuar com a VYVA e voltar a configurar os seus lembretes.\n\n💜 A sua equipa VYVA"
  }
};

export function registration(language,kind) {
  const copy=notices[language];
  if (!Object.hasOwn(notices,language) || !["ending","ended"].includes(kind)) throw Error("Unknown Med notice");
  return {name:"vyva_med_trial_"+kind+"_v1",language:copy.language,category:"MARKETING",components:[
    {type:"BODY",text:copy[kind],example:{body_text:[[copy.example]]}},
    {type:"BUTTONS",buttons:[
      {type:"URL",text:copy.continue,url:plans},
      {type:"QUICK_REPLY",text:copy.dismiss}
    ]}
  ]};
}

export const validName = name => typeof name==="string" && /^[\p{L}][\p{L}\p{M}’'-]{0,39}$/u.test(name);

// A template ID alone is insufficient to authorise use.
export function noticeRequest(event,key,route,approved) {
  const {kind,plan:p}=event;
  if (!p?.trial || p.paid || p.subscriber || p.trialOffers!==true || !p.sealedFirstName || p.sender!==route.phoneId ||
      p.line!==route.line || !Object.hasOwn(notices,p.language)) return null;
  // "Tomorrow" must remain accurate in the participant's time zone.
  if (kind==="ending") {
    const day=ms=>Date.parse(localDay(ms,p.timeZone)+"T00:00Z");
    if (day(p.trialEndsAt)-day(event.at)!==86400000) return null;
  } else if (kind!=="ended" || event.at<p.trialEndsAt) return null;
  const expected=registration(p.language,kind);
  const buttons=approved?.components?.[1]?.buttons;
  if (!approved?.id || approved.id!==noticeIds[route.accountId]?.[p.language]?.[kind] ||
      approved.status!=="APPROVED" || approved.category!==expected.category ||
      approved.name!==expected.name || approved.language!==expected.language ||
      approved.components?.length!==2 || approved.components[0]?.type!=="BODY" ||
      approved.components[0].text!==expected.components[0].text ||
      approved.components[1]?.type!=="BUTTONS" || !Array.isArray(buttons) || buttons.length!==2 ||
      buttons.some((b,i)=>Object.entries(expected.components[1].buttons[i]).some(([k,v])=>b?.[k]!==v))) return null;
  const phone=reveal(key,p.number),name=reveal(key,p.sealedFirstName);
  if (!validName(name) || !phone.startsWith(route.prefix)) return null;
  const nonce=randomUUID();
  return {nonce,body:{messaging_product:"whatsapp",to:phone.slice(1),type:"template",
    template:{name:expected.name,language:{code:expected.language},components:[
      {type:"body",parameters:[{type:"text",text:name}]},
      {type:"button",sub_type:"quick_reply",index:"1",parameters:[
        {type:"payload",payload:"med:later:"+kind+":"+nonce}
      ]}
    ]}}};
}

// Track each milestone independently. Nothing here confirms or stops a schedule.
export async function registerNotice(db,id,purpose,event,nonce,parent,route) {
  if (!/^[a-f0-9-]{36}$/.test(nonce) || !parent?.startsWith("wamid.") || !["ending","ended"].includes(event.kind)) return false;
  const {rows}=await db.query(`update communications_log set metadata=metadata || jsonb_build_object($3::text,$4::jsonb)
    where id=$1 and purpose=$2 and not (metadata ? $3)
      and (metadata->>$5)::bigint=$6 returning id`,
    [id,purpose,"notice_"+event.kind,JSON.stringify({nonce,parent,sender:route.phoneId,account:route.accountId}),
      event.kind==="ending"?"medEndingAt":"medEndedAt",event.plan.trialEndsAt]);
  return rows.length===1;
}

export async function dismissNotice(db,id,purpose,m,route) {
  const match=/^med:later:(ending|ended):([a-f0-9-]{36})$/.exec(m.payload);
  if (!match || m.type!=="button" || !m.replyTo) return;
  await db.query(`update communications_log set metadata=jsonb_set(metadata,array[$3::text,'dismissed'],'true'::jsonb)
    where id=$1 and purpose=$2 and metadata->$3->>'nonce'=$4 and metadata->$3->>'parent'=$5
    and metadata->$3->>'sender'=$6 and metadata->$3->>'account'=$7
    and metadata->$3->>'dismissed' is null`,
    [id,purpose,"notice_"+match[1],match[2],m.replyTo,route.phoneId,route.accountId]);
}

export const noticeIds = {
  "1851759699426948": {
    "es": {
      "ending": "1515632877299622",
      "ended": "1101703236219048"
    },
    "en": {
      "ending": "1171604759127607",
      "ended": "1042921694918592"
    },
    "fr": {
      "ending": "1875591446978504",
      "ended": "1488808402789736"
    },
    "de": {
      "ending": "1195828506247592",
      "ended": "1181332051265119"
    },
    "pt": {
      "ending": "1874109710541091",
      "ended": "2236432136970738"
    }
  },
  "1154439700568227": {
    "es": {
      "ending": "1176057991796138",
      "ended": "1202093508837250"
    },
    "en": {
      "ending": "1171475268922327",
      "ended": "1157730210636691"
    },
    "fr": {
      "ending": "2170090933876350",
      "ended": "1321576416832551"
    },
    "de": {
      "ending": "2229062281156461",
      "ended": "1056769334136266"
    },
    "pt": {
      "ending": "1557126393145023",
      "ended": "1542735767719498"
    }
  }
};

export function noticeCurrent(m,{kind,plan}) {
  if (!m || m["notice_"+kind]) return false;
  const consent=kind==="ending" ? m.active : m.medEndConsent;
  if (!consent || consent.trial!==plan.trial || consent.confirmed!==plan.confirmed ||
      consent.sender!==plan.sender) return false;
  return kind==="ending" ? consent.trialOffers===true && !consent.paid &&
    consent.trialEndsAt===plan.trialEndsAt && consent.sealedFirstName===plan.sealedFirstName
    : !m.active && m.medEndedAt===plan.trialEndsAt;
}

export async function processNotice(db,key,purpose,event,route,approved,adapter) {
  if (!adapter || !event || !["ending","ended"].includes(event.kind)) return false;
  const request=noticeRequest(event,key,route,approved);
  if (!request) return false;
  const {rows}=await db.query("select metadata from communications_log where id=$1 and purpose=$2",[event.id,purpose]);
  const m=rows[0]?.metadata;
  if (!noticeCurrent(m,event)) return false;
  // Claim before the adapter. A timeout is ambiguous and must not trigger a retry.
  const claim="claimed_"+event.kind;
  const {rows:claimed}=await db.query(`update communications_log
    set metadata=metadata || jsonb_build_object($3::text,true)
    where id=$1 and purpose=$2 and not (metadata ? $3) and metadata=$4::jsonb returning id`,
    [event.id,purpose,claim,JSON.stringify(m)]);
  if (!claimed.length) return false;
  const parent=await adapter(request.body);
  return registerNotice(db,event.id,purpose,event,request.nonce,parent,route);
}
