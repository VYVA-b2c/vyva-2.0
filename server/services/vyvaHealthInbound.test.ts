/* eslint-disable @typescript-eslint/no-explicit-any -- Isolated database adapter; all provider traffic is forbidden. */
import express from "express";
import request from "supertest";
import crypto from "node:crypto";
import { getTableName } from "drizzle-orm";
import { PgDialect } from "drizzle-orm/pg-core";
import { beforeEach, afterEach, describe, expect, it, vi } from "vitest";
import templates from "./__fixtures__/website-closed-choice-templates.json";
const state=vi.hoisted(()=>({assets:[] as any[],contacts:[] as any[],welcome:null as any,sent:null as any,bases:[] as any[],query:null as any,table:null as any,sentQuery:null as any,locks:0}));
vi.mock("../db.js",()=>{
  const db:any={
    execute:async()=>{state.locks++;return {rows:[]};},
    select:()=>({from:(table:any)=>({where:(where:any)=>{
      const read=()=>{
        const q=state.query(where);const tableName=state.table(table);
        if(tableName==="marketing_contacts") return state.contacts;
        if(tableName==="communications_log") {state.sentQuery=q;return state.sent?[state.sent]:[];}
        if(q.sql.includes('"lovable_external_id"')) return state.assets.filter(a=>q.params.includes(a.lovable_external_id));
        if(q.sql.includes("website_first_welcome")) return state.welcome?[state.welcome]:[];
        return state.bases.filter(b=>q.params.includes(b.title)&&q.params.includes(b.language));
      };
      return {limit:async()=>read(),orderBy:()=>({limit:async()=>read()})};
    }})}),
    insert:(table:any)=>{if(state.table(table)!=="marketing_content_assets") throw Error("Forbidden write");return {values:(value:any)=>({onConflictDoNothing:()=>({returning:async()=>{const row={id:`draft-${state.assets.length+1}`,...value};state.assets.push(row);return [{id:row.id}];}})})};},
  };db.transaction=async(fn:any)=>fn(db);return {db};
});
import { createHealthWebhookRouter } from "../routes/vyvaHealthWebhook.js";
import { HEALTH_PHONE_ID } from "../lib/vyvaHealthInbound.js";
const app=express();app.use("/hook",express.raw({type:"application/json"}),createHealthWebhookRouter());
const languages=["en","es","fr","de","pt"];
const greetings={en:"Hello",es:"Hola",fr:"Bonjour",de:"Hallo",pt:"Olá"};
const phrases:Record<string,string[]>={
 en:["conversations and sports","memory and attention","medication reminders","symptoms","vital signs","regular check-in calls"],
 es:["conversaciones y deporte","memoria y atención","recordatorios de medicación","síntomas","constantes vitales","llamadas periódicas"],
 fr:["conversations et sport","mémoire et attention","rappels de médicaments","symptômes","signes vitaux","appels réguliers"],
 de:["Gespräche und Sport","Gedächtnis","Medikamente","Symptome","Vitalwerte","regelmäßige Anrufe"],
 pt:["conversas e desporto","memória e atenção","lembretes de medicação","sintomas","sinais vitais","chamadas regulares"],
};
const modules=["conversations_interests","memory_attention","medication_routines","symptoms","vitals","regular_checkins"];
let network:ReturnType<typeof vi.fn>;
beforeEach(()=>{
 state.assets=[];state.contacts=[{id:"qa-contact",full_name:"Élodie Test",language:"en",source:"website_leads",consent_status:"unknown"}];
 state.welcome={language:"en",metadata:{audience:"b2c",audiencePath:"individual",websiteLeadId:"qa-lead"}};state.sent=null;state.bases=templates;state.locks=0;
 state.table=getTableName;state.query=(sql:any)=>new PgDialect().sqlToQuery(sql);
 vi.stubEnv("META_VYVA_HEALTH_APP_SECRET","isolated-test-secret");
 network=vi.fn(()=>{throw Error("No network permitted in draft tests");});vi.stubGlobal("fetch",network);
});
afterEach(()=>{expect(network).not.toHaveBeenCalled();vi.unstubAllEnvs();vi.unstubAllGlobals();});
async function incoming(text:string,id="wamid.workflow",phone=HEALTH_PHONE_ID){
 const body=JSON.stringify({object:"whatsapp_business_account",entry:[{changes:[{field:"messages",value:{metadata:{phone_number_id:phone},messages:[{id,from:"34600000000",timestamp:String(Math.floor(Date.now()/1000)),type:"text",text:{body:text}}]}}]}]});
 const signature="sha256="+crypto.createHmac("sha256","isolated-test-secret").update(body).digest("hex");
 return request(app).post("/hook").type("json").set("x-hub-signature-256",signature).send(body);
}
function ready(title:string,language:string){
 expect(state.assets).toHaveLength(1);const draft=state.assets[0];
 expect(draft).toMatchObject({status:"draft",language,channel:"whatsapp",metadata:{sourceTemplateTitle:title,requiresHumanReview:true,automationEnabled:false,deliveryEnabled:false,providerSubmission:"not_submitted"}});
 expect(draft.body).toBe(templates.find(t=>t.title===title)!.body.replaceAll("{{1}}","Élodie"));
 expect(draft.body).not.toMatch(/{{/);expect(draft.body).toContain("Team VYVA");
}
describe("signed ingress to personalised draft storage using the saved five-language templates",()=>{
 it.each(languages.flatMap(language=>["essential","plus","premium"].map((plan,index)=>[language,plan,String(index+1)])))("creates one unsent %s %s draft once the account-bound checkout is ready",async(language,plan,reply)=>{
   const title=`web_visit_plan_selected_${plan}_b2c_${language}`,url=`https://v2.vyva.life/subscribe/${plan}`;
   state.bases=templates.map(t=>t.title===title ? {...t,status:"draft",body:t.body.replace("{{checkout_url}}",url)} : t);
   state.welcome.language=language;
   state.sent={metadata:{templateLanguage:language,templateName:`web_visit_subscription_b2c_${language}`,replyMenu:{version:2,kind:"subscription",choices:{"1":"plan_selected_essential","2":"plan_selected_plus","3":"plan_selected_premium","4":"custom_review","5":"human_review"},unmatched:"human_review"}}};
   await incoming(reply);await incoming(reply);
   expect(state.assets).toHaveLength(1);
   expect(state.assets[0]).toMatchObject({status:"draft",language,metadata:{sourceTemplateTitle:title,requiresHumanReview:true,automationEnabled:false,deliveryEnabled:false,providerSubmission:"not_submitted"}});
   expect(state.assets[0].body).toContain(url);expect(state.assets[0].body).not.toContain("{{");
 });
 it.each(languages)("routes closed menus, explicit team requests and unknown replies in %s",async language=>{
   state.welcome.language=language;
   state.sent={metadata:{templateLanguage:language,templateName:`web_visit_module_vitals_b2c_${language}`,replyMenu:{version:2,kind:"module_details",choices:{"1":"subscription","2":"module_information","3":"human_review"},unmatched:"human_review"}}};
   await incoming("1");ready(`web_visit_subscription_b2c_${language}`,language);
   state.assets=[];await incoming("2");ready(`web_visit_module_information_b2c_${language}`,language);
   state.assets=[];await incoming("3");expect(state.assets[0]).toMatchObject({status:"review",metadata:{reviewReasons:expect.arrayContaining(["human_review_requested"]),automationEnabled:false,deliveryEnabled:false}});
   state.assets=[];await incoming("a question about changing medication");expect(state.assets[0].status).toBe("review");
 });
 it.each(languages)("keeps custom, incomplete checkout and unexpected multi-selection in review for %s",async language=>{
   state.welcome.language=language;
   state.sent={metadata:{templateLanguage:language,templateName:`web_visit_subscription_b2c_${language}`,replyMenu:{version:2,kind:"subscription",choices:{"1":"plan_selected_essential","2":"plan_selected_plus","3":"plan_selected_premium","4":"custom_review","5":"human_review"},unmatched:"human_review"}}};
   for(const reply of ["1","Plus","3","4","5","1, 2"]){state.assets=[];await incoming(reply);expect(state.assets[0]).toMatchObject({status:"review",metadata:{automationEnabled:false,deliveryEnabled:false}});}
 });
 it("recognises the dedicated self-test welcome menu after confirmed delivery",async()=>{
   state.welcome.language="fr";
   state.sent={purpose:"marketing_manual_meta_whatsapp_self_test",status:"read",metadata:{templateName:"web_visit_first_welcome_b2c_fr"}};
   await incoming("2");ready("web_visit_module_information_b2c_fr","fr");
   expect(state.sentQuery.params).toEqual(expect.arrayContaining(["marketing_manual_meta_whatsapp_self_test",HEALTH_PHONE_ID,"read","delivered"]));
 });
 it.each(languages.flatMap(l=>modules.map((m,i)=>[l,m,phrases[l][i]])))('routes %s %s and deduplicates replay',async(language,module,phrase)=>{
   state.welcome.language=language==="fr"?"es":"fr";
   expect((await incoming(`${greetings[language as keyof typeof greetings]}, ${phrase}`)).status).toBe(200);
   ready(`web_visit_module_${module}_b2c_${language}`,language);
   const original=JSON.stringify(state.assets[0]);
   expect((await incoming(`${greetings[language as keyof typeof greetings]}, ${phrase}`)).status).toBe(200);
   expect(state.assets).toHaveLength(1);expect(JSON.stringify(state.assets[0])).toBe(original);expect(state.locks).toBe(2);
 });
 it.each(languages)("uses %s stored language for numbered menus and custom subscription enquiries",async language=>{
   state.welcome.language=language;state.sent={metadata:{templateName:`web_visit_first_welcome_b2c_${language}`}};
   await incoming("2");ready(`web_visit_module_information_b2c_${language}`,language);
   state.assets=[];await incoming("3");expect(state.assets[0]).toMatchObject({status:"review",metadata:{reviewReasons:expect.arrayContaining(["human_review_requested"])}});
   state.assets=[];await incoming("1");ready(`web_visit_subscription_b2c_${language}`,language);
 });
 it.each(languages)("routes every numbered module in %s with verified previous menu",async language=>{
   state.welcome.language=language;state.sent={metadata:{templateName:`web_visit_module_information_b2c_${language}`}};
   for(let i=0;i<6;i++){state.assets=[];await incoming(String(i+1));ready(`web_visit_module_${modules[i]}_b2c_${language}`,language);}
 });
 it.each(["b2b","unknown","family"])("keeps %s replies in review instead of assuming individual B2C",async audience=>{
   state.welcome.metadata.audience=audience==="family"?"b2c":audience;state.welcome.metadata.audiencePath=audience;
   await incoming("Bonjour, signes vitaux");expect(state.assets[0].status).toBe("review");
 });
 it.each(["STOP","No me envíen más mensajes","Ne m’envoyez plus de messages","Keine weiteren Nachrichten","Não me envie mais mensagens"])("preserves opt-out %s for review without a reply",async text=>{
   await incoming(text);expect(state.assets[0]).toMatchObject({status:"review",metadata:{optOut:true,deliveryEnabled:false,sourceTemplateId:null}});
 });
 it.each(["2","1, 5","???","مرحبا"])("does not guess missing context or intent for %s",async text=>{
   await incoming(text);expect(state.assets[0].status).toBe("review");
 });
 it("does not write anything for another number",async()=>{await incoming("Bonjour signes vitaux","wamid.old","1471614236036859");expect(state.assets).toEqual([]);});
 it("keeps missing and duplicate saved templates in review",async()=>{
   state.bases=[];await incoming("Bonjour signes vitaux");expect(state.assets[0].status).toBe("review");
   state.assets=[];state.bases=[...templates,...templates];await incoming("Bonjour signes vitaux");expect(state.assets[0].status).toBe("review");
 });
});
