import { createHmac } from "node:crypto";
import express from "express";
import request from "supertest";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { scheduledCheckinsRouter } from "./scheduledCheckins.js";

vi.mock("../middleware/auth.js", () => ({
  authMiddleware: (req: express.Request, _res: express.Response, next: express.NextFunction) => {
    req.user = { email:"member@example.invalid", id: String(req.headers["x-fixture-subject"] ?? "linked-user"), ...(req.headers.authorization ? { authProvider: "legacy" as const } : {}) };
    next();
  },
  requireUser: (_req: express.Request, _res: express.Response, next: express.NextFunction) => next(),
}));

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

test("the app proxies replies for the verified subject and ignores caller-supplied identity", async () => {
  vi.stubEnv("TELECARE_APP_CHECKIN_SIMULATION", "true");
  vi.stubEnv("VYVA_ENVIRONMENT", "test");
  vi.stubEnv("TELECARE_BRIDGE_URL", "http://localhost:4320");
  vi.stubEnv("TELECARE_BRIDGE_ACCOUNT_ID", "synthetic-account");
  vi.stubEnv("CONSUMER_BRIDGE_JWT_SECRET", "fixture-telecare-bridge-secret-for-tests");
  const upstream = vi.fn(async (_url: URL, _options: RequestInit) =>
    Response.json({ recorded: true }));
  vi.stubGlobal("fetch", upstream);
  const app = express();
  app.use(express.json());
  app.use("/api/health/scheduled-checkins", scheduledCheckinsRouter);
  const path = "/api/health/scheduled-checkins";
  await request(app).post(path).set("x-user-id", "unverified").send({ promptId: "app_ab" }).expect(401);
  expect(upstream).not.toHaveBeenCalled();
  await request(app).post(path).set("Authorization", "Bearer fixture")
    .send({ promptId: "app_ab", subject: "other", accountId: "other" }).expect(200, { recorded: true });
  const [url, options] = upstream.mock.calls[0];
  expect(url.pathname).toBe("/api/v1/bridge/person/linked-user/scheduled-checkins");
  expect(options.body).toBe(JSON.stringify({ promptId: "app_ab" }));
  const token = (options.headers as Record<string, string>).Authorization.split(" ")[1];
  expect(JSON.parse(Buffer.from(token.split(".")[1], "base64url").toString()).account_id).toBe("synthetic-account");
});


const path = "/api/health/scheduled-checkins";
function appFixture() {
  const app = express(); app.use(express.json()); app.use(path, scheduledCheckinsRouter); return app;
}
beforeEach(() => {
  vi.stubEnv("TELECARE_APP_CHECKIN_SIMULATION", "true");
  vi.stubEnv("VYVA_ENVIRONMENT", "test");
  vi.stubEnv("VERCEL_ENV", "preview");
  vi.stubEnv("TELECARE_BRIDGE_URL", "http://localhost:4320");
  vi.stubEnv("TELECARE_BRIDGE_ACCOUNT_ID", "synthetic-account");
  vi.stubEnv("CONSUMER_BRIDGE_JWT_SECRET", "fixture-telecare-bridge-secret-for-tests");
});
test.each([
  ["TELECARE_APP_CHECKIN_SIMULATION", "false"], ["VYVA_ENVIRONMENT", "production"],
  ["VERCEL_ENV", "production"], ["CONSUMER_BRIDGE_JWT_SECRET", "short"],
  ["TELECARE_BRIDGE_ACCOUNT_ID", ""], ["TELECARE_BRIDGE_URL", ""],
])("disabled configuration never contacts the bridge: %s", async (key, value) => {
  vi.stubEnv(key, value);
  const upstream = vi.fn(); vi.stubGlobal("fetch", upstream);
  const app = appFixture();
  await request(app).get(path).set("Authorization", "Bearer fixture").expect(200, { prompts: [] });
  await request(app).post(path).set("Authorization", "Bearer fixture").send({ promptId: "app_ab" })
    .expect(200, { recorded: false });
  expect(upstream).not.toHaveBeenCalled();
});
test("lists and acknowledges only the signed-in subject using a fresh signed token each time", async () => {
  const upstream = vi.fn(async (_url: URL, options: RequestInit) => options.method === "GET"
    ? Response.json({ prompts: [{ id: "app_ab", expiresAt: "2099-01-01T00:00:00Z" }] })
    : Response.json({ recorded: true }));
  vi.stubGlobal("fetch", upstream);
  const app = appFixture();
  await request(app).get(path).set("Authorization", "Bearer fixture").expect(200);
  await request(app).post(path).set("Authorization", "Bearer fixture").send({ promptId: "app_ab" }).expect(200);
  const tokens = upstream.mock.calls.map(([url, options]) => {
    expect(url.pathname).toBe("/api/v1/bridge/person/linked-user/scheduled-checkins");
    expect(options.redirect).toBe("error");
    const token = (options.headers as Record<string, string>).Authorization.slice(7);
    const [header, payload, signature] = token.split(".");
    expect(signature).toBe(createHmac("sha256", "fixture-telecare-bridge-secret-for-tests")
      .update(`${header}.${payload}`).digest("base64url"));
    const claims = JSON.parse(Buffer.from(payload, "base64url").toString());
    expect(claims).toMatchObject({ iss: "vyva-consumer", aud: "vyva-os-bridge-v1", account_id: "synthetic-account" });
    expect(claims.exp - claims.iat).toBe(60);
    return token;
  });
  expect(tokens[0]).not.toBe(tokens[1]);
});
test.each(["app_BAD", "../other", "", null])("rejects malformed prompt %j before forwarding", async (promptId) => {
  const upstream = vi.fn(); vi.stubGlobal("fetch", upstream);
  await request(appFixture()).post(path).set("Authorization", "Bearer fixture").send({ promptId }).expect(400);
  expect(upstream).not.toHaveBeenCalled();
});
test("rejects an insecure remote bridge address", async () => {
  vi.stubEnv("TELECARE_BRIDGE_URL", "http://external.invalid");
  const upstream = vi.fn(); vi.stubGlobal("fetch", upstream);
  await request(appFixture()).get(path).set("Authorization", "Bearer fixture").expect(503);
  expect(upstream).not.toHaveBeenCalled();
});
test("returns a safe unavailable response on upstream failure", async () => {
  vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new Error("private upstream details")));
  await request(appFixture()).get(path).set("Authorization", "Bearer fixture")
    .expect("Cache-Control", "private, no-store").expect(503, { error: "Scheduled check-ins unavailable" });
});

const rehearsalSubject = "synthetic_app_20261213_consumer_b1";
function productionRehearsal() {
  vi.stubEnv("VERCEL_ENV", "production");
  vi.stubEnv("VYVA_ENVIRONMENT", "production");
  vi.stubEnv("TELECARE_APP_CHECKIN_SIMULATION", "false");
  vi.stubEnv("TELECARE_APP_CHECKIN_REHEARSAL", "true");
  vi.stubEnv("TELECARE_APP_CHECKIN_REHEARSAL_SUBJECTS", rehearsalSubject);
  vi.stubEnv("TELECARE_BRIDGE_URL", "https://console.vyva.life");
}
test("production forwards only the authenticated allowlisted synthetic identity and returns the synthetic qualification", async () => {
  productionRehearsal();
  const upstream = vi.fn(async (_url: URL, options: RequestInit) => options.method === "GET"
    ? Response.json({ prompts: [{ id: "app_ab", expiresAt: "2099-01-01" }] })
    : Response.json({ recorded: true }));
  vi.stubGlobal("fetch", upstream);
  const app = appFixture();
  await request(app).get(path).set("Authorization", "Bearer fixture").set("x-fixture-subject", rehearsalSubject)
    .expect(200, { prompts: [{ id: "app_ab", expiresAt: "2099-01-01" }], syntheticRehearsal: true });
  await request(app).post(path).set("Authorization", "Bearer fixture").set("x-fixture-subject", rehearsalSubject)
    .send({ promptId: "app_ab", subject: "another-user", accountId: "another-account" })
    .expect(200, { recorded: true, syntheticRehearsal: true });
  expect(upstream.mock.calls[1][0].pathname).toContain(`/person/${rehearsalSubject}/`);
  expect(upstream.mock.calls[1][1].body).toBe(JSON.stringify({ promptId: "app_ab" }));
});
test.each(["ordinary-user", "synthetic_app_some_other_fixture"])("production refuses non-allowlisted identity %s without contacting the bridge", async subject => {
  productionRehearsal();
  const upstream = vi.fn(); vi.stubGlobal("fetch", upstream);
  await request(appFixture()).post(path).set("Authorization", "Bearer fixture").set("x-fixture-subject", subject)
    .send({ promptId: "app_ab", subject: rehearsalSubject }).expect(200, { recorded: false });
  expect(upstream).not.toHaveBeenCalled();
});
test("production refuses an ordinary account even if an operator mistakenly allowlists it", async () => {
  productionRehearsal(); vi.stubEnv("TELECARE_APP_CHECKIN_REHEARSAL_SUBJECTS", "linked-user");
  const upstream = vi.fn(); vi.stubGlobal("fetch", upstream);
  await request(appFixture()).get(path).set("Authorization", "Bearer fixture").expect(200, { prompts: [] });
  expect(upstream).not.toHaveBeenCalled();
});
test.each([
  ["TELECARE_APP_CHECKIN_REHEARSAL", "false"],
  ["TELECARE_APP_CHECKIN_REHEARSAL_SUBJECTS", ""],
])("production requires its explicit rehearsal configuration: %s", async (key, value) => {
  productionRehearsal(); vi.stubEnv(key, value);
  const upstream = vi.fn(); vi.stubGlobal("fetch", upstream);
  await request(appFixture()).get(path).set("Authorization", "Bearer fixture").set("x-fixture-subject", rehearsalSubject)
    .expect(200, { prompts: [] });
  expect(upstream).not.toHaveBeenCalled();
});
test("production refuses a different HTTPS bridge origin", async () => {
  productionRehearsal(); vi.stubEnv("TELECARE_BRIDGE_URL", "https://unrelated.invalid");
  const upstream = vi.fn(); vi.stubGlobal("fetch", upstream);
  await request(appFixture()).get(path).set("Authorization", "Bearer fixture").set("x-fixture-subject", rehearsalSubject)
    .expect(503, { error: "Scheduled check-ins unavailable" });
  expect(upstream).not.toHaveBeenCalled();
});

test("member proof binds only the signed-in user and invitation", async () => {
  const app=express().use(express.json()).use(scheduledCheckinsRouter);
  const ticket="d".repeat(64), secret="x".repeat(32);
  vi.stubEnv("BC_MEMBER_SECRET",secret);
  await request(app).post("/brain-coach").send({ticket}).expect(401);
  await request(app).post("/brain-coach").set("authorization","Bearer fixture").send({ticket:"bad"}).expect(400);
  const {body}=await request(app).post("/brain-coach").set("authorization","Bearer fixture")
    .send({ticket,subject:"someone-else"}).expect(200);
  expect(body.proof).toBe(createHmac("sha256",secret)
    .update(JSON.stringify(["scheduled-touch-v1",ticket,"linked-user",body.expires])).digest("hex"));
  expect(body.expires).toBeGreaterThan(Date.now());
});

test("member linking needs a signed-in user and binds the approval to that user", async()=>{
  const key="x".repeat(48);
  vi.stubEnv("BC_MEMBER_SECRET",key);
  const upstream=vi.fn(async (_url:string,_options:RequestInit)=>Response.json({verified:true}));
  vi.stubGlobal("fetch",upstream);
  const app=express();
  app.use(express.json());
  app.use(scheduledCheckinsRouter);
  const ticket="eil_"+"a".repeat(32)+"."+"b".repeat(43);
  const post=()=>request(app).post("/member-link").set("Origin","https://v2.vyva.life");
  await post().send({ticket,action:"approve"}).expect(401);
  await post().set("Authorization","Bearer fixture").send({ticket,action:"send"}).expect(400);
  expect(upstream).not.toHaveBeenCalled();
  await post().set("Authorization","Bearer fixture").send({ticket,action:"approve",subject:"other"}).expect(200);
  const [url,options]=upstream.mock.calls[0];
  expect(url).toBe("https://console.vyva.life/api/v1/bridge/links/member");
  const raw=String(options.body);
  expect(JSON.parse(raw).subject).toBe("linked-user");
  expect(raw).not.toContain("member@example.invalid");
  expect(options.headers).toMatchObject({"x-vyva-member-proof":createHmac("sha256",key).update("member-link-v1:"+raw).digest("hex")});
});
