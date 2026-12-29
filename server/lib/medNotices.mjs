import { randomUUID } from "node:crypto";
import { localDay } from "./scheduleZone.mjs";
import { reveal } from "./publicCheckin.mjs";
export const plans = "https://v2.vyva.life/settings/subscription";
export const notices = {
  "en": {
    "language": "en_GB",
    "example": "Alex",
    "continue": "Explore plans",
    "dismiss": "Not now",
    "ending": "Hi {{1}} 👋\n\nYour free VYVA trial ends tomorrow.\n\nWe hope VYVA has made your everyday life a little easier.\n\nWith one subscription, you can continue enjoying your VYVA services, including medication reminders, companionship and much more.\n\nIf you decide not to continue, your services will pause automatically. You won’t be charged.\n\n💜 Your VYVA team",
    "ended": "Hi {{1}} 👋\n\nYour free VYVA trial has come to an end, and your services have been paused.\n\nWe've loved being part of your day. Whenever you're ready, you can pick up where you left off with a VYVA subscription.\n\nOne subscription, all your favourite VYVA services.\n\n💜 Your VYVA team"
  },
  "es": {
    "language": "es",
    "example": "Ana",
    "continue": "Ver planes",
    "dismiss": "Ahora no",
    "ending": "Hola, {{1}} 👋\n\nTu prueba gratuita de VYVA termina mañana.\n\nEsperamos que VYVA te haya hecho el día a día un poco más fácil.\n\nCon una sola suscripción, puedes seguir disfrutando de los servicios de VYVA, como los recordatorios de medicación, la compañía y mucho más.\n\nSi decides no continuar, tus servicios se pausarán automáticamente. No se te cobrará nada.\n\n💜 Tu equipo de VYVA",
    "ended": "Hola, {{1}} 👋\n\nTu prueba gratuita de VYVA ha terminado y tus servicios se han pausado.\n\nNos ha encantado acompañarte en tu día a día. Cuando quieras, puedes retomar tus servicios con una suscripción a VYVA.\n\nUna sola suscripción para todos tus servicios favoritos de VYVA.\n\n💜 Tu equipo de VYVA"
  },
  "fr": {
    "language": "fr",
    "example": "Camille",
    "continue": "Voir les offres",
    "dismiss": "Pas maintenant",
    "ending": "Bonjour {{1}} 👋\n\nVotre essai gratuit de VYVA se termine demain.\n\nNous espérons que VYVA vous a facilité un peu le quotidien.\n\nAvec un seul abonnement, vous pouvez continuer à profiter des services VYVA, comme les rappels de médicaments, les moments de compagnie et bien plus encore.\n\nSi vous décidez de ne pas continuer, vos services seront automatiquement suspendus. Rien ne vous sera facturé.\n\n💜 Votre équipe VYVA",
    "ended": "Bonjour {{1}} 👋\n\nVotre essai gratuit de VYVA est terminé et vos services sont en pause.\n\nNous avons aimé partager votre quotidien. Dès que vous le souhaitez, vous pouvez reprendre vos activités avec un abonnement VYVA.\n\nUn seul abonnement pour tous vos services VYVA préférés.\n\n💜 Votre équipe VYVA"
  },
  "de": {
    "language": "de",
    "example": "Lena",
    "continue": "Tarife ansehen",
    "dismiss": "Jetzt nicht",
    "ending": "Hallo {{1}} 👋\n\nIhre kostenlose VYVA-Testphase endet morgen.\n\nWir hoffen, dass VYVA Ihren Alltag ein wenig leichter gemacht hat.\n\nMit einem einzigen Abo können Sie Ihre VYVA-Dienste weiter nutzen, darunter Medikamentenerinnerungen, persönliche Gespräche und vieles mehr.\n\nWenn Sie sich dagegen entscheiden, werden Ihre Dienste automatisch pausiert. Es entstehen Ihnen keine Kosten.\n\n💜 Ihr VYVA-Team",
    "ended": "Hallo {{1}} 👋\n\nIhre kostenlose VYVA-Testphase ist vorbei und Ihre Dienste wurden pausiert.\n\nWir haben Sie gerne durch den Alltag begleitet. Mit einem VYVA-Abo können Sie jederzeit dort weitermachen, wo Sie aufgehört haben.\n\nEin Abo für alle Ihre liebsten VYVA-Dienste.\n\n💜 Ihr VYVA-Team"
  },
  "pt": {
    "language": "pt_PT",
    "example": "Rita",
    "continue": "Ver planos",
    "dismiss": "Agora não",
    "ending": "Olá, {{1}} 👋\n\nO seu período experimental gratuito da VYVA termina amanhã.\n\nEsperamos que a VYVA tenha tornado o seu dia a dia um pouco mais fácil.\n\nCom uma única subscrição, pode continuar a desfrutar dos serviços da VYVA, incluindo lembretes de medicação, companhia e muito mais.\n\nSe decidir não continuar, os seus serviços serão suspensos automaticamente. Não lhe será cobrado qualquer valor.\n\n💜 A sua equipa VYVA",
    "ended": "Olá, {{1}} 👋\n\nO seu período experimental gratuito da VYVA terminou e os seus serviços foram suspensos.\n\nAdorámos fazer parte do seu dia a dia. Quando quiser, pode retomar os seus serviços com uma subscrição da VYVA.\n\nUma única subscrição para todos os seus serviços favoritos da VYVA.\n\n💜 A sua equipa VYVA"
  }
};

export function registration(language,kind) {
  const copy=notices[language];
  if (!Object.hasOwn(notices,language) || !["ending","ended"].includes(kind)) throw Error("Unknown Med notice");
  return {name:"vyva_trial_"+kind+"_v1",language:copy.language,category:"MARKETING",components:[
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
    "en": {
      "ending": "1259395950394166",
      "ended": "2720088105176706"
    },
    "es": {
      "ending": "1008848228650375",
      "ended": "1188774813508031"
    },
    "fr": {
      "ending": "1178446668311190",
      "ended": "967162196362319"
    },
    "de": {
      "ending": "1932642944524147",
      "ended": "1170608465687428"
    },
    "pt": {
      "ending": "1725520332585268",
      "ended": "916019208256721"
    }
  },
  "1154439700568227": {
    "en": {
      "ending": "1695690978721892",
      "ended": "1002588376012898"
    },
    "es": {
      "ending": "1642158327233394",
      "ended": "1917538069596567"
    },
    "fr": {
      "ending": "1535872881766176",
      "ended": "2943527269351178"
    },
    "de": {
      "ending": "1699846048553793",
      "ended": "1769419288194978"
    },
    "pt": {
      "ending": "1661814221915646",
      "ended": "1695819382031265"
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
