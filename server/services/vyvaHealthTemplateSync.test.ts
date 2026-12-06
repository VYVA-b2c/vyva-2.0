/* eslint-disable @typescript-eslint/no-explicit-any -- In-memory transaction adapter for provider isolation. */
import {describe,it,expect,vi,beforeEach,afterEach} from "vitest";
const state=vi.hoisted(()=>({row:{} as any}));
vi.mock("../db.js",()=>{
 const db:any={execute:async()=>{},select:()=>({from:()=>({where:()=>({for:async()=>[state.row]})})}),update:()=>({set:(value:any)=>({where:async()=>{Object.assign(state.row,value);}})})};db.transaction=async(fn:any)=>fn(db);return {db};
});
import {healthTemplatePayload,syncHealthTemplate} from "./vyvaHealthTemplateSync.js";
import {reviewHash} from "./marketingWhatsapp.js";
beforeEach(()=>vi.stubEnv("META_VYVA_HEALTH_ACCESS_TOKEN","mock-token"));
afterEach(()=>{vi.unstubAllEnvs();vi.unstubAllGlobals();});
describe("dedicated template payloads never represent a message send",()=>{
 const asset={title:"web_visit_subscription_b2c_fr",language:"fr",body:"Bonjour {{1}}, choisissez 1, 2 ou 3. Team VYVA",design_json:{replyMenu:{version:2}}};
 it("supports five languages with only a BODY component and sample name",()=>{
  for(const language of ["en","es","fr","de","pt"]){const payload=healthTemplatePayload({...asset,language});expect(payload.language).toBe(language==="pt"?"pt_PT":language);expect(payload.components).toEqual([{type:"BODY",text:asset.body,example:{body_text:[["Alex"]]}}]);expect(payload).not.toHaveProperty("to");}
 });
 it("blocks incomplete checkout, unrelated content and unversioned templates",()=>{
  for(const value of [{...asset,body:"Bonjour {{1}} {{checkout_url}}"},{...asset,title:"unrelated"},{...asset,language:"xx"},{...asset,design_json:{}},{...asset,body:"x".repeat(1025)}])expect(()=>healthTemplatePayload(value)).toThrow();
 });
 it("updates only the template found in the dedicated account and never sends messages",async()=>{
  state.row={...asset,id:"asset-id",channel:"whatsapp",status:"draft",metadata:{}};
  const network=vi.fn(async(url:string,init:any)=>({ok:true,json:async()=>init?.method==="POST"?{success:true}:{data:[{id:"12345",name:asset.title,language:"fr",status:"APPROVED",components:[{type:"BODY",text:"old text"}]}]}}));vi.stubGlobal("fetch",network);
  const hash=reviewHash({title:asset.title,language:asset.language,body:asset.body});
  expect(await syncHealthTemplate("asset-id",hash)).toMatchObject({status:"PENDING"});
  expect(network.mock.calls[0][0]).toContain("/1154439700568227/message_templates?");
  expect(network.mock.calls[1][0]).toBe("https://graph.facebook.com/v27.0/12345");
  expect(network.mock.calls.some(([url])=>url.endsWith("/messages"))).toBe(false);
  expect(state.row.metadata).toMatchObject({automationEnabled:false,deliveryEnabled:false,closedChoicesMetaHash:hash});
 });
 it("rejects changed copy and another account before any provider action",async()=>{
  const network=vi.fn();vi.stubGlobal("fetch",network);
  state.row={...asset,id:"asset-id",channel:"whatsapp",status:"draft",metadata:{}};
  await expect(syncHealthTemplate("asset-id","wrong-hash")).rejects.toThrow("changed");
  state.row.metadata={metaWhatsappTemplate:{whatsappBusinessAccountId:"other-account"}};
  await expect(syncHealthTemplate("asset-id",reviewHash({title:asset.title,language:asset.language,body:asset.body}))).rejects.toThrow("another account");
  expect(network).not.toHaveBeenCalled();
 });
});
