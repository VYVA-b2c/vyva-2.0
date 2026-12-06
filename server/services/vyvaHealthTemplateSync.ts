import { and,eq,sql } from "drizzle-orm";
import { db } from "../db.js";
import { marketingContentAssets } from "../../shared/schema.js";
import { metaWhatsappGet,normalizedCopy,record,reviewHash,whatsappToken,WHATSAPP_SENDER } from "./marketingWhatsapp.js";

export function healthTemplatePayload(asset:{title:string;language:string;body:string;design_json:unknown}) {
  if(!/^web_visit_(first_welcome_b2[bc]_|module_|other_need_b2c_|subscription_b2c_)/.test(asset.title) || !["en","es","fr","de","pt"].includes(asset.language) || record(record(asset.design_json).replyMenu).version!==2 || !asset.body.includes("{{1}}") || /{{(?!1}})/.test(asset.body) || asset.body.length>1024) throw Error("Only complete saved closed-choice templates can be submitted.");
  return {name:asset.title,language:asset.language==="pt"?"pt_PT":asset.language,category:"MARKETING",components:[{type:"BODY",text:asset.body,example:{body_text:[["Alex"]]}}]};
}
export async function listHealthTemplateUpdates(){
  const rows=await db.select().from(marketingContentAssets).where(and(eq(marketingContentAssets.channel,"whatsapp"),sql`${marketingContentAssets.design_json}->'replyMenu'->>'version'='2'`));
  return rows.filter(a=>!a.title.startsWith("web_visit_plan_selected_")).map(a=>({id:a.id,title:a.title,language:a.language,body:a.body,hash:reviewHash({title:a.title,language:a.language,body:a.body}),submittedHash:record(a.metadata).closedChoicesMetaHash||null,providerStatus:record(a.metadata).closedChoicesMetaStatus||null}));
}
// This operation can only manage templates listed by the dedicated account.
// It has no /messages endpoint, no recipient, and cannot change connections.
export async function syncHealthTemplate(id:string,hash:string){
  return db.transaction(async tx=>{
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${'health_template_sync:'+id}))`);
    const [asset]=await tx.select().from(marketingContentAssets).where(eq(marketingContentAssets.id,id)).for("update");
    if(!asset || asset.channel!=="whatsapp" || !["draft","approved"].includes(asset.status)) throw Error("Saved draft template required.");
    const payload=healthTemplatePayload(asset);
    if(reviewHash({title:asset.title,language:asset.language,body:asset.body})!==hash) throw Error("Template changed. Review it again.");
    const metadata=record(asset.metadata);
    const existingMapping=record(metadata.metaWhatsappTemplate);
    if(existingMapping.whatsappBusinessAccountId && existingMapping.whatsappBusinessAccountId!==WHATSAPP_SENDER.accountId) throw Error("Template belongs to another account; nothing changed.");
    const listed=await metaWhatsappGet(`${WHATSAPP_SENDER.accountId}/message_templates?fields=id,name,language,status,components&name=${encodeURIComponent(asset.title)}&limit=100`);
    const matches=(Array.isArray(listed.data)?listed.data:[]).map(record).filter(t=>t.name===asset.title&&t.language===payload.language);
    if(matches.length>1) throw Error("Duplicate Meta templates need review.");
    let template=matches[0];
    let status=String(template?.status||"PENDING");
    const currentBody=(Array.isArray(template?.components)?template.components:[]).map(record).find(c=>c.type==="BODY")?.text;
    if(!template || typeof currentBody!=="string" || normalizedCopy(currentBody)!==normalizedCopy(asset.body)){
      if(template && (typeof template.id!=="string" || !/^\d+$/.test(template.id))) throw Error("Invalid Meta template ID.");
      const path=template?String(template.id):`${WHATSAPP_SENDER.accountId}/message_templates`;
      const response=await fetch(`https://graph.facebook.com/v27.0/${path}`,{method:"POST",headers:{Authorization:`Bearer ${whatsappToken()}`,"Content-Type":"application/json"},body:JSON.stringify(template?{components:payload.components}:payload),signal:AbortSignal.timeout(15000)});
      const result=record(await response.json());
      if(!response.ok) throw Error(String(record(result.error).message||"Meta did not accept the template update.").replaceAll(whatsappToken(),"[redacted]").slice(0,500));
      if(!template){if(typeof result.id!=="string"||!/^\d+$/.test(result.id))throw Error("Meta did not return a template ID. Check Meta before retrying.");template={id:result.id};}
      status=typeof result.status==="string"?result.status:"PENDING";
    }
    const mapping={...existingMapping,whatsappBusinessAccountId:WHATSAPP_SENDER.accountId,phoneNumberId:WHATSAPP_SENDER.phoneNumberId,templateId:template.id,templateName:asset.title,templateLanguage:payload.language};
    await tx.update(marketingContentAssets).set({metadata:{...metadata,metaWhatsappTemplate:mapping,closedChoicesMetaHash:hash,closedChoicesMetaStatus:status,providerSubmission:"submitted",automationEnabled:false,deliveryEnabled:false},updated_at:new Date(),updated_by:"admin:closed-choice-template-sync"}).where(eq(marketingContentAssets.id,id));
    return {id,title:asset.title,status};
  });
}
