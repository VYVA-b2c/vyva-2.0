import {sql} from "drizzle-orm"
import {db} from "../server/db.js"
import {healthContactOptedOut} from "../server/services/vyvaHealthInbound.js"
import {submit} from "../server/lib/bouyguesRecap.mjs"

const site="https://vyva-bouygues-rappel.mokadigital.chatgpt.site"
const match=(code:string,phone:string)=>sql`
  metadata->>'inboundProvider'='meta' and metadata->>'webhookSignatureVerified'='true'
  and metadata->>'senderPhoneNumberId'='1415540394986232' and metadata->>'recipientPhone'=${phone}
  and metadata->>'incomingMessageType'='text' and metadata->>'optOut'='false'
  and not(coalesce(metadata->'reviewReasons','[]'::jsonb) ? 'contact_opted_out')
  and metadata->>'originalInboundText'=${code}`
async function allowed(code:string,phone:string){
 const result=await db.execute(sql`select metadata->>'receivedAt' as at from marketing_content_assets where ${match(code,phone)}
 order by metadata->>'receivedAt' desc limit 1`)
 const at=Date.parse(String(result.rows[0]?.at))
 if(!Number.isFinite(at)||at>Date.now()+60000||await healthContactOptedOut(phone))return 0
 return at+900000
}
async function reserve(code:string,phone:string,claim:string|null=null){
 return db.transaction(async tx=>{
  await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${code}))`)
  if(claim){
   // Serialize all claims for a proof. Refuse duplicates, expired proofs and opt-outs.
   const rows=await tx.execute(sql`select id,metadata->'bouyguesRecapClaims' as claims
    from marketing_content_assets where ${match(code,phone)}
    and (metadata->>'receivedAt')::timestamptz between now()-interval '15 minutes' and now()+interval '1 minute'
    and not exists(select 1 from marketing_content_assets where metadata->>'senderPhoneNumberId'='1415540394986232'
      and metadata->>'recipientPhone'=${phone} and metadata->>'optOut'='true')
    order by metadata->>'receivedAt' desc for update`)
   if(!rows.rows.length)return false
   const used=new Set<string>()
   for(const row of rows.rows){
    if(row.claims!=null&&!Array.isArray(row.claims))return false
    for(const key of (row.claims??[]) as string[])used.add(key)
   }
   if(used.size>=3||used.has(claim))return false
   const saved=await tx.execute(sql`update marketing_content_assets
    set metadata=metadata || jsonb_build_object('bouyguesRecapClaims',${JSON.stringify([...used,claim])}::jsonb)
    where id=${rows.rows[0].id} and ${match(code,phone)} returning id`)
   return saved.rows.length===1
  }
  const result=await tx.execute(sql`update marketing_content_assets
   set metadata=metadata || jsonb_build_object('bouyguesRecapClaimedAt',now())
   where ${match(code,phone)}
   and (metadata->>'receivedAt')::timestamptz between now()-interval '15 minutes' and now()+interval '1 minute'
   and not exists(select 1 from marketing_content_assets where ${match(code,phone)} and metadata ? 'bouyguesRecapClaimedAt')
   and not exists(select 1 from marketing_content_assets where metadata->>'senderPhoneNumberId'='1415540394986232'
     and metadata->>'recipientPhone'=${phone} and metadata->>'optOut'='true')
   returning id`)
  return !!result.rows.length
 })
}
export default async function handler(req:{method?:string,headers:Record<string,string|undefined>,body:unknown},res:{setHeader:(k:string,v:string)=>void,status:(n:number)=>{end:()=>void}}){
 res.setHeader("Access-Control-Allow-Origin",site)
 res.setHeader("Access-Control-Allow-Headers","Content-Type")
 res.setHeader("Access-Control-Allow-Methods","POST, OPTIONS")
 res.setHeader("Cache-Control","no-store")
 const end=(n:number)=>res.status(n).end()
 if(req.headers.origin!==site)return end(403)
 if(req.method==="OPTIONS")return end(204)
 if(req.method!=="POST"||req.headers["content-type"]!=="application/json")return end(400)
 try{
  if(JSON.stringify(req.body??{}).length>2000)return end(413)
  return end(await submit(req.body,process.env,allowed,reserve))
 }catch{return end(503)}
}