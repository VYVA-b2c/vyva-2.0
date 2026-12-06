import express from "express";
import request from "supertest";
import crypto from "node:crypto";
import { afterEach,beforeEach,describe,expect,it,vi } from "vitest";
vi.mock("../services/vyvaHealthInbound.js",()=>({saveHealthInbound:vi.fn()}));
vi.mock("../services/vyvaHealthDelivery.js",()=>({saveHealthDelivery:vi.fn()}));
import { createHealthWebhookRouter } from "./vyvaHealthWebhook.js";
const save=vi.fn(async()=>"draft-id");
const delivery=vi.fn(async()=>true);
const app=express(); app.use("/hook",express.raw({type:"application/json"}),createHealthWebhookRouter(save,delivery));
const body=JSON.stringify({object:"whatsapp_business_account",entry:[{changes:[{field:"messages",value:{metadata:{phone_number_id:"1415540394986232"},messages:[{id:"wamid.test",from:"34664338991",timestamp:"1796562000",type:"text",text:{body:"Bonjour signes vitaux"}}]}}]}]});
const sig=()=>`sha256=${crypto.createHmac("sha256","test-app-secret").update(body).digest("hex")}`;
beforeEach(()=>{delivery.mockReset();delivery.mockResolvedValue(true);save.mockClear();save.mockResolvedValue("draft-id");vi.stubEnv("META_VYVA_HEALTH_VERIFY_TOKEN","test-verify");vi.stubEnv("META_VYVA_HEALTH_APP_SECRET","test-app-secret");});
afterEach(()=>vi.unstubAllEnvs());
describe("dedicated Meta webhook",()=>{
  const receipt=(phone="1415540394986232")=>JSON.stringify({object:"whatsapp_business_account",entry:[{changes:[{field:"messages",value:{metadata:{phone_number_id:phone},statuses:[{id:"wamid.test",recipient_id:"34664338991",timestamp:"1796562000",status:"failed",errors:[{code:131049,title:"Not delivered",error_data:{details:"Provider explanation"}}]}]}}]}]});
  async function postReceipt(raw:string, signed=true) {
    const signature=`sha256=${crypto.createHmac("sha256","test-app-secret").update(raw).digest("hex")}`;
    return request(app).post("/hook").type("json").set("x-hub-signature-256",signed?signature:"sha256="+"0".repeat(64)).send(raw);
  }
  it("records signed provider failures without drafting or sending a reply",async()=>{
    const response=await postReceipt(receipt());
    expect(response.status).toBe(200);expect(response.body.statuses).toBe(1);
    expect(delivery).toHaveBeenCalledWith(expect.objectContaining({id:"wamid.test",recipient:"+34664338991",status:"failed",errors:[{code:131049,title:"Not delivered",details:"Provider explanation"}]}));
    expect(save).not.toHaveBeenCalled();
  });
  it("ignores other numbers and rejects unsigned delivery events",async()=>{
    expect((await postReceipt(receipt("other-number"))).body.statuses).toBe(0);
    expect((await postReceipt(receipt(),false)).status).toBe(401);
    expect(delivery).not.toHaveBeenCalled();expect(save).not.toHaveBeenCalled();
  });
  it("requests redelivery when receipt storage is unavailable",async()=>{
    delivery.mockRejectedValueOnce(new Error("unavailable"));
    expect((await postReceipt(receipt())).status).toBe(503);
    expect(save).not.toHaveBeenCalled();
  });
  it("verifies only the configured subscription challenge",async()=>{
    expect((await request(app).get("/hook?hub.mode=subscribe&hub.verify_token=test-verify&hub.challenge=12345")).text).toBe("12345");
    expect((await request(app).get("/hook?hub.mode=subscribe&hub.verify_token=wrong&hub.challenge=12345")).status).toBe(403);
  });
  it("fails closed without credentials or with invalid signatures, without writes",async()=>{
    expect((await request(app).post("/hook").type("json").send(body)).status).toBe(401);
    vi.stubEnv("META_VYVA_HEALTH_APP_SECRET","");
    expect((await request(app).post("/hook").type("json").set("x-hub-signature-256",sig()).send(body)).status).toBe(503);
    expect(save).not.toHaveBeenCalled();
  });
  it("hands signed messages to draft storage only",async()=>{
    const response=await request(app).post("/hook").type("json").set("x-hub-signature-256",sig()).send(body);
    expect(response.status).toBe(200);expect(response.body.received).toBe(1);expect(save).toHaveBeenCalledOnce();
  });
  it("asks Meta to retry if storage fails rather than losing the message",async()=>{
    save.mockRejectedValueOnce(new Error("unavailable"));
    expect((await request(app).post("/hook").type("json").set("x-hub-signature-256",sig()).send(body)).status).toBe(503);
  });
});
