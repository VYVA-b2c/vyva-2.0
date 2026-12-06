/* eslint-disable @typescript-eslint/no-explicit-any -- In-memory transaction adapter for one-use capability tests. */
import crypto from "node:crypto";
import { beforeEach,afterEach,describe,it,expect,vi } from "vitest";
const state=vi.hoisted(()=>({row:{} as any}));
vi.mock("../db.js",()=>{
 const db:any={execute:async()=>{},select:()=>({from:()=>({where:()=>({for:async()=>[state.row]})})}),update:()=>({set:(v:any)=>({where:async()=>{Object.assign(state.row,v);}})})};db.transaction=async(fn:any)=>fn(db);return {db};
});
import { sendHealthSelfTest,SELF_TEST_RECIPIENT,SELF_TEST_PURPOSE } from "./vyvaHealthSelfTest.js";
const id="11111111-1111-4111-a111-111111111111",key="a".repeat(64);
let network:ReturnType<typeof vi.fn>;
beforeEach(()=>{
 state.row={id,channel:"whatsapp",purpose:SELF_TEST_PURPOSE,recipient:SELF_TEST_RECIPIENT,status:"self_test_authorised",created_at:new Date(),metadata:{selfTestKeyHash:crypto.createHash("sha256").update(key).digest("hex"),senderPhoneNumberId:"1415540394986232",templateName:"web_visit_first_welcome_b2c_fr"}};
 vi.stubEnv("META_VYVA_HEALTH_ACCESS_TOKEN","mock-token");vi.stubEnv("META_VYVA_HEALTH_SEND_ENABLED","");
 network=vi.fn(async(_url:string,init:any)=>({ok:true,json:async()=>init?.method==="POST"?{messages:[{id:"wamid.only-self"}]}:{display_phone_number:"+34856634176",verified_name:"VYVA health"}}));vi.stubGlobal("fetch",network);
});
afterEach(()=>{vi.unstubAllEnvs();vi.unstubAllGlobals();});
describe("one-use self-test, independent of general sending",()=>{
 it.each(["web_visit_module_information_b2c_fr","web_visit_module_memory_attention_b2c_fr"])("supports the approved %s test only to Karim",async templateName=>{
  state.row.metadata.templateName=templateName;
  await sendHealthSelfTest(id,key);
  expect(JSON.parse(network.mock.calls[1][1].body)).toMatchObject({to:"34664338991",template:{name:templateName,language:{code:"fr"}}});
  expect(process.env.META_VYVA_HEALTH_SEND_ENABLED).toBe("");
 });
 it("rejects any unapproved test template",async()=>{
  state.row.metadata.templateName="arbitrary_template";
  await expect(sendHealthSelfTest(id,key)).rejects.toThrow();expect(network).not.toHaveBeenCalled();
 });
 it("sends once only to Karim from the dedicated number and cannot replay",async()=>{
  expect((await sendHealthSelfTest(id,key)).accepted).toBe(true);
  expect(network.mock.calls).toHaveLength(2);
  const [url,init]=network.mock.calls[1];expect(url).toBe("https://graph.facebook.com/v27.0/1415540394986232/messages");
  expect(JSON.parse(init.body)).toMatchObject({to:"34664338991",template:{name:"web_visit_first_welcome_b2c_fr",language:{code:"fr"}}});
  await expect(sendHealthSelfTest(id,key)).rejects.toThrow();expect(network.mock.calls).toHaveLength(2);
  expect(process.env.META_VYVA_HEALTH_SEND_ENABLED).toBe("");
 });
 it.each(["recipient","sender","expiry","wrong_key"])("blocks %s before any provider request",async kind=>{
  if(kind==="recipient")state.row.recipient="+41767015851";
  if(kind==="sender")state.row.metadata.senderPhoneNumberId="other-number";
  if(kind==="expiry")state.row.created_at=new Date(Date.now()-31*60000);
  await expect(sendHealthSelfTest(id,kind==="wrong_key"?"b".repeat(64):key)).rejects.toThrow();expect(network).not.toHaveBeenCalled();
 });
 it("logs a provider rejection and never retries",async()=>{
  network.mockImplementationOnce(async()=>({ok:true,json:async()=>({display_phone_number:"+34856634176"})}));
  network.mockImplementationOnce(async()=>({ok:false,json:async()=>({error:{code:131042,message:"Payment issue"}})}));
  expect(await sendHealthSelfTest(id,key)).toMatchObject({accepted:false,code:131042});expect(state.row.status).toBe("self_test_rejected");
  await expect(sendHealthSelfTest(id,key)).rejects.toThrow();expect(network).toHaveBeenCalledTimes(2);
 });
});
