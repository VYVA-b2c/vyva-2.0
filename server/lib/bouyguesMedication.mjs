import {createHash,timingSafeEqual} from "node:crypto"
export const tpl = "vyva_bouygues_med_reminder_fr_v1"
const numberId = "1415540394986232"
const actions = ["taken","snooze","callback"]
const labels = ["C’est fait","Me rappeler dans 15 min","Appelez-moi"]
const body = "Bonjour {{1}} 👋\n\n💊 C’est l’heure de votre rappel de {{2}}.\n\nAvez-vous pensé à prendre vos médicaments ?\n\nVotre VYVA 💜"
const hash = text=>createHash("sha256").update(text).digest("hex")
export async function bridge(op,data={}){
 const secret=process.env.BOUYGUES_MED_BRIDGE
 if(!secret || secret.length<48)throw Error("Bridge unavailable")
 const r=await fetch("https://vyva-b2b-platform.vercel.app/api/v1/bouygues-med",{
  method:"POST",headers:{"Content-Type":"application/json",Authorization:"Bearer "+secret},
  body:JSON.stringify({op,data}),redirect:"error",cache:"no-store",signal:AbortSignal.timeout(9000)})
 if(!r.ok)throw Error("Medication Manager unavailable")
 return r.json()
}
export function responses(payload){
 const result=[]
 for(const entry of payload?.entry||[]){
  if(entry.id!=="1154439700568227")continue
  for(const change of entry.changes||[]){
   if(change.field!=="messages"||change.value?.metadata?.phone_number_id!==numberId)continue
   for(const msg of change.value.messages||[]){
    if(!/^\d{8,15}$/.test(msg.from))continue
    const phoneHash=hash("+"+msg.from)
    if(msg.type==="text"&&/^(stop|arrêt|arreter|arrêter|désabonner|unsubscribe)$/iu.test(msg.text?.body?.trim()))result.push({op:"stop",data:{phoneHash}})
    const raw=msg.type==="button"?msg.button?.payload:msg.interactive?.button_reply?.id
    const match=/^bmed:([0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}):(taken|snooze|callback)$/.exec(raw)
    if(match&&/^wamid\.[A-Za-z0-9_+=/.-]{1,400}$/.test(msg.context?.id))result.push({op:"reply",messageId:msg.id,data:{id:match[1],action:match[2],context:msg.context.id,phoneHash}})
   }
  }
 }
 return result
}
export function approved(t){
 const buttons=t.components?.find(c=>c.type==="BUTTONS")?.buttons
 return t.name===tpl&&t.category==="UTILITY"&&t.language==="fr"&&t.status==="APPROVED"&&t.components?.length===2&&
 t.components.find(c=>c.type==="BODY")?.text===body&&buttons?.length===3&&
 buttons.every((b,i)=>b.type==="QUICK_REPLY"&&b.text===labels[i])
}
export function message(job){
 if(!/^\+[1-9]\d{7,14}$/.test(job.phone)||!/^\p{L}[\p{L}\p{M}’'-]{0,39}$/u.test(job.firstName||"")||!/^([01]\d|2[0-3]):[0-5]\d$/.test(job.time))throw Error("Invalid reminder")
 return {messaging_product:"whatsapp",to:job.phone.slice(1),type:"template",template:{name:tpl,language:{code:"fr"},components:[
 {type:"body",parameters:[job.firstName,job.time.replace(":","h")].map(text=>({type:"text",text}))},
 ...actions.map((action,i)=>({type:"button",sub_type:"quick_reply",index:String(i),parameters:[{type:"payload",payload:"bmed:"+job.id+":"+action}]}))
 ]}}
}
export async function runDue(blocked, rpc=bridge, request=fetch){
 const due=await rpc("due")
 if(!due.length)return 0
 const token=process.env.META_VYVA_HEALTH_ACCESS_TOKEN
 if(!token||process.env.META_VYVA_HEALTH_SEND_ENABLED!=="true")throw Error("Delivery disabled")
 async function graph(path,payload){
  const r=await request("https://graph.facebook.com/v27.0/"+path,{method:payload?"POST":"GET",headers:{Authorization:"Bearer "+token,"Content-Type":"application/json"},body:payload?JSON.stringify(payload):undefined,redirect:"error",cache:"no-store",signal:AbortSignal.timeout(8000)})
  if(!r.ok)throw Error("WhatsApp unavailable")
  return r.json()
 }
 const check=await graph("1154439700568227/message_templates?fields=name,category,status,language,components&name="+tpl)
 if(!check.data?.some(approved))return 0
 const sender=await graph(numberId+"?fields=id,display_phone_number")
 if(sender.id!==numberId||sender.display_phone_number?.replace(/\D/g,"")!=="34856634176")return 0
 let accepted=0
 for(const item of due){
  const job=await rpc("reserve",{id:item.id})
  if(!job.id)continue
  let wamid=null
  try{
   if(await blocked(job.phone)){await rpc("stop",{phoneHash:hash(job.phone)});continue}
   const out=await graph(numberId+"/messages",message(job))
   const m=out.messages?.[0]
   if(m?.id?.startsWith("wamid.")&&(!m.message_status||m.message_status==="accepted")){wamid=m.id;accepted++}
  }finally{await rpc("finish",{id:job.id,wamid})}
 }
 return accepted
}
export function cronAllowed(h){
 const key=process.env.CRON_SECRET
 return Boolean(key&&h&&timingSafeEqual(Buffer.from(hash(h)),Buffer.from(hash("Bearer "+key))))
}
