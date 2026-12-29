import express from "express";
import request from "supertest";
import { createHmac } from "node:crypto";
import { afterEach, expect, it, vi } from "vitest";
const database = vi.hoisted(() => ({ transaction: vi.fn(), select: vi.fn(), update: vi.fn(), execute: vi.fn() }));
vi.mock("../db.js", () => ({ db: database }));
import { forwardScheduledCallingOffers, getPrivateCallingChallenge, postPrivateCallingEvent, privateInboundOffers, postMarketCallingEvent } from "./vyvaHealthPrivateCalling.js";

const app = express();
app.get("/hook", getPrivateCallingChallenge);
app.post("/hook", express.raw({ type: "application/json" }), postPrivateCallingEvent);
app.post("/market", express.raw({ type: "application/json" }), postMarketCallingEvent);
afterEach(() => vi.unstubAllEnvs());

const now = 1_798_000_000_000;
const tester = "15555550123";
const incoming = { id: "wacid.fixture", from: tester, event: "connect", timestamp: String(now / 1000),
  session: { sdp_type: "offer", sdp: "v=0\r\n" } };
const envelope = (calls: unknown[], field = "calls", account = "1154439700568227", phone = "1415540394986232") =>
  ({ object: "whatsapp_business_account", entry: [{ id: account, changes: [{ field, value: { metadata: { phone_number_id: phone }, calls } }] }] });

it("admits one fresh, inbound test call for the exact number and deduplicates the same delivery batch", () => {
  const offers = privateInboundOffers(envelope([incoming, incoming, { ...incoming, id: "wacid.other", from: "15555550124" },
    { ...incoming, id: "wacid.old", timestamp: String(now / 1000 - 60) },
    { ...incoming, id: "wacid.outbound", direction: "BUSINESS_INITIATED" }]), tester, now);
  expect([...offers.keys()]).toEqual(["wacid.fixture"]);
});

it("ignores ordinary messages and events for other assets", () => {
  expect(privateInboundOffers(envelope([incoming], "messages"), tester, now).size).toBe(0);
  expect(privateInboundOffers(envelope([incoming], "calls", "12345"), tester, now).size).toBe(0);
  expect(privateInboundOffers(envelope([incoming], "calls", undefined, "6789"), tester, now).size).toBe(0);
});

it("routes only ticketed inbound calls to the campaign and leaves private calls on their current path", async () => {
  const scheduled = { ...incoming, id: "wacid.scheduled", direction: "USER_INITIATED", cta_payload: "bc1_" + "a".repeat(64) };
  const mixed = envelope([incoming, scheduled, { ...scheduled, id: "wacid.bad", cta_payload: "bc1_invalid" }]);
  const send = vi.fn<typeof fetch>().mockResolvedValue(new Response(null, { status: 204 }));
  vi.stubEnv("VYVA_HEALTH_SCHEDULED_CALL_FORWARD_ENABLED", "0");
  expect(await forwardScheduledCallingOffers(mixed, "fixture-secret", send)).toBe(false);
  expect(send).not.toHaveBeenCalled();
  vi.stubEnv("VYVA_HEALTH_SCHEDULED_CALL_FORWARD_ENABLED", "1");
  expect(await forwardScheduledCallingOffers(mixed, "fixture-secret", send)).toBe(true);
  expect(await forwardScheduledCallingOffers(envelope([scheduled], "calls", "wrong"), "fixture-secret", send)).toBe(false);
  expect(send).toHaveBeenCalledTimes(1);
  const [url, options] = send.mock.calls[0];
  const raw = String(options?.body);
  expect(url).toBe("https://console.vyva.life/api/brain-coach/scheduled/calls");
  expect(options?.headers).toMatchObject({
    "x-hub-signature-256": "sha256=" + createHmac("sha256", "fixture-secret").update(raw).digest("hex"),
  });
  expect(JSON.parse(raw)).toEqual(envelope([scheduled]));
  expect([...privateInboundOffers(mixed, tester, now).keys()]).toEqual([incoming.id]);
});

it("verifies only the configured Meta challenge", async () => {
  vi.stubEnv("META_VYVA_HEALTH_VERIFY_TOKEN", "test-verification");
  expect((await request(app).get("/hook?hub.mode=subscribe&hub.verify_token=wrong&hub.challenge=12345")).status).toBe(403);
  expect((await request(app).get("/hook?hub.mode=subscribe&hub.verify_token=test-verification&hub.challenge=12345")).text).toBe("12345");
});

it("fails closed when the pilot is disabled and rejects unverified payloads", async () => {
  vi.stubEnv("META_VYVA_HEALTH_APP_SECRET", "meta-test-secret");
  vi.stubEnv("VYVA_PRIVATE_CALL_ENABLED", "0");
  const raw = JSON.stringify(envelope([incoming]));
  expect((await request(app).post("/hook").type("json").send(raw)).status).toBe(401);
  const signature = createHmac("sha256", "meta-test-secret").update(raw).digest("hex");
  expect((await request(app).post("/hook").type("json").set("x-hub-signature-256", `sha256=${signature}`).send(raw)).status).toBe(503);
});


it("forwards a market call with its original sender only when its app and receipt match", async () => {
  vi.stubEnv("VYVA_HEALTH_SCHEDULED_CALL_FORWARD_ENABLED", "1");
  const key="fixture-live-relay-key-".repeat(3);
  vi.stubEnv("BC_LIVE_RELAY_SECRET",key);
  vi.stubEnv("BC_WHATSAPP_SENDERS",JSON.stringify({fr_sender:{accountId:"123456",phoneId:"654321",tokenEnv:"META_FR_TOKEN",appSecretEnv:"META_FR_SECRET",verifyTokenEnv:"META_FR_VERIFY"}}));
  vi.stubEnv("META_FR_SECRET","fixture-fr-app");
  database.execute.mockResolvedValue({rows:[{blocked:false}]});
  const limit=vi.fn().mockResolvedValueOnce([{id:"receipt",metadata:{}}]).mockResolvedValueOnce([{id:"receipt",metadata:{senderRoute:"fr_sender",senderAccountId:"123456",senderPhoneNumberId:"654321"}}]).mockResolvedValueOnce([]);
  database.select.mockReturnValue({from:()=>({where:()=>({limit})})});
  database.update.mockReturnValue({set:()=>({where:()=>({returning:vi.fn().mockResolvedValue([{id:"receipt"}])})})});
  const scheduled={...incoming,id:"wacid.market",timestamp:String(Math.floor(Date.now()/1000)),direction:"USER_INITIATED",cta_payload:"bc1_"+"a".repeat(64)};
  const payload=envelope([scheduled],"calls","123456","654321");
  const send=vi.fn<typeof fetch>().mockResolvedValue(new Response(null,{status:204}));
  expect(await forwardScheduledCallingOffers(payload,"wrong-app",send)).toBe(false);
  expect(await forwardScheduledCallingOffers(payload,"fixture-fr-app",send)).toBe(false); // Correct webhook, wrong invitation sender.
  expect(await forwardScheduledCallingOffers(payload,"fixture-fr-app",send)).toBe(true);
  expect(send).toHaveBeenCalledTimes(1);
  expect(JSON.parse(String(send.mock.calls[0][1]?.body))).toEqual(payload);
  expect(send.mock.calls[0][1]?.headers).toMatchObject({"x-vyva-live-webhook":"sha256="+createHmac("sha256",key).update("scheduled-live-webhook-v1:"+String(send.mock.calls[0][1]?.body)).digest("hex")});
});


it("stores market and health STOP requests on the dedicated webhook while calls are disabled", async () => {
  vi.stubEnv("VYVA_HEALTH_SCHEDULED_CALL_FORWARD_ENABLED", "0");
  vi.stubEnv("BC_LIVE_RELAY_SECRET", "fixture-live-relay-key-".repeat(3));
  vi.stubEnv("META_VYVA_HEALTH_APP_SECRET", "fixture-es-app");
  vi.stubEnv("META_FR_SECRET", "fixture-fr-app");
  vi.stubEnv("BC_WHATSAPP_SENDERS", JSON.stringify({fr_sender:{accountId:"123456",phoneId:"654321",tokenEnv:"META_FR_TOKEN",appSecretEnv:"META_FR_SECRET",verifyTokenEnv:"META_FR_VERIFY"}}));
  const values = vi.fn().mockResolvedValue(undefined);
  // No check-in was sent to this person, so nothing is passed on as an answer to one.
  const none = vi.fn().mockResolvedValue([]);
  database.select.mockReturnValue({from:()=>({where:()=>({limit:none,orderBy:()=>({limit:none})})})});
  database.transaction.mockImplementation(async fn=>fn({execute:vi.fn(),select:()=>({from:()=>({where:()=>({limit:vi.fn().mockResolvedValue([])})})}),insert:()=>({values})}));
  function stop(account:string,phone:string,messageId:string,secret:string) {
    const payload={object:"whatsapp_business_account",entry:[{id:account,changes:[{field:"messages",value:{metadata:{phone_number_id:phone},messages:[{id:messageId,from:tester,timestamp:String(Math.floor(Date.now()/1000)),type:"text",text:{body:"STOP"}}]}}]}]};
    const body=JSON.stringify(payload);
    const signature=createHmac("sha256",secret).update(body).digest("hex");
    return request(app).post("/market").type("json").set("x-hub-signature-256",`sha256=${signature}`).send(body);
  }
  expect((await stop("123456","654321","wamid.fr","fixture-fr-app")).status).toBe(204);
  expect((await stop("1154439700568227","1415540394986232","wamid.es","fixture-es-app")).status).toBe(204);
  expect(values).toHaveBeenCalledTimes(2);
  expect(values).toHaveBeenCalledWith(expect.objectContaining({purpose:"scheduled_brain_coach_whatsapp_optout",metadata:expect.objectContaining({senderRoute:"fr_sender"})}));
  expect(values).toHaveBeenCalledWith(expect.objectContaining({purpose:"scheduled_brain_coach_whatsapp_optout",metadata:expect.objectContaining({senderRoute:"health227"})}));
  vi.stubEnv("BC_LIVE_RELAY_SECRET", "");
  expect((await stop("123456","654321","wamid.retry","fixture-fr-app")).status).toBe(503);
  expect(values).toHaveBeenCalledTimes(2);
});
