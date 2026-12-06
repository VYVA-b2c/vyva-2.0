import express from "express";
import request from "supertest";
import crypto from "node:crypto";
import { afterEach,beforeEach,describe,expect,it,vi } from "vitest";
vi.mock("../services/vyvaHealthInbound.js",()=>({saveHealthInbound:vi.fn()}));
import { createHealthWebhookRouter } from "./vyvaHealthWebhook.js";
const save=vi.fn(async()=>"draft-id");
const app=express(); app.use("/hook",express.raw({type:"application/json"}),createHealthWebhookRouter(save));
const body=JSON.stringify({object:"whatsapp_business_account",entry:[{changes:[{field:"messages",value:{metadata:{phone_number_id:"1415540394986232"},messages:[{id:"wamid.test",from:"34664338991",timestamp:"1796562000",type:"text",text:{body:"Bonjour signes vitaux"}}]}}]}]});
const sig=()=>`sha256=${crypto.createHmac("sha256","test-app-secret").update(body).digest("hex")}`;
beforeEach(()=>{save.mockClear();save.mockResolvedValue("draft-id");vi.stubEnv("META_VYVA_HEALTH_VERIFY_TOKEN","test-verify");vi.stubEnv("META_VYVA_HEALTH_APP_SECRET","test-app-secret");});
afterEach(()=>vi.unstubAllEnvs());
describe("dedicated Meta webhook",()=>{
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
