import express from "express";
import request from "supertest";
import { afterEach, beforeEach, expect, test, vi } from "vitest";

const state = vi.hoisted(() => ({
  role: "elder" as string | null,
  profileId: "profile_1" as string | null,
  profile: { name: "Isabel", phone: "+34 600 000 000" as string | null, timezone: "Europe/Madrid", confirmed: true },
  rows: [] as { module_key: string; selected: boolean; opened_at: Date | null }[],
  beforeLock: null as null | (() => void),
  lock: Promise.resolve(),
}));
const book = () => state.rows.find((row) => row.module_key === "life_stories");

// One lock for everyone is enough here: every test has one person.
vi.mock("../db.js", () => {
  const pool = {
    connect: async () => {
      let free = () => {};
      return {
        query: async (sql: string, values: unknown[]) => {
          if (sql.includes("pg_advisory_xact_lock")) {
            state.beforeLock?.();
            const before = state.lock;
            state.lock = new Promise<void>((done) => { free = done; });
            await before;
          }
          if (/^(commit|rollback)/.test(sql)) free();
          return /^(begin|commit|rollback|set local|select pg_)/.test(sql) ? { rows: [] } : pool.query(sql, values);
        },
        release: () => undefined,
      };
    },
    query: async (sql: string, values: unknown[]): Promise<{ rows?: unknown[]; rowCount?: number }> => {
      if (sql.startsWith("select module_key")) return { rows: state.rows };
      if (sql.includes("insert into profile_modules")) {
        const [, keys, on] = values as [string, string[], string[]];
        state.rows = keys.map((key) => ({
          module_key: key, selected: on.includes(key),
          opened_at: state.rows.find((row) => row.module_key === key)?.opened_at ?? null,
        }));
        return { rows: [] };
      }
      if (sql.includes("update profile_modules set opened_at")) {
        const row = book();
        if (!row?.selected) return { rowCount: 0 };
        row.opened_at ??= new Date();
        return { rowCount: 1 };
      }
      return { rows: [{ ...state.profile, selected: book()?.selected ?? null }] };
    },
  };
  return { pool };
});
vi.mock("../lib/profileAccess.js", () => ({
  getActiveProfileContext: async () => ({ profileId: state.profileId, role: state.role }),
}));
vi.mock("../middleware/auth.js", () => ({
  requireUser: (_req: express.Request, _res: express.Response, next: express.NextFunction) => next(),
}));
const { modulesRouter } = await import("./modules.js");
const { closeLifeBooks } = await import("../lib/lifeBook.js");

const app = express();
app.use(express.json(), (req, _res, next) => {
  req.user = { id: req.get("x-test-user") ?? "user_1", email: "member@example.invalid", ...(req.headers.authorization ? { authProvider: "legacy" as const } : {}) };
  req.language = "es";
  next();
});
app.use("/api/modules", modulesRouter);
const call = (method: "get" | "put" | "post", path = "") =>
  request(app)[method]("/api/modules" + path).set("Authorization", "Bearer fixture");
const choose = (...on: string[]) => call("put").send({ on });
const open = () => call("post", "/life-book/open");
const read = (token: string) => JSON.parse(Buffer.from(token.split(".")[1], "base64url").toString());
let os: ReturnType<typeof vi.fn>;
const sent = () => os.mock.calls.map(([, options]) => JSON.parse(options.body));

beforeEach(() => {
  Object.assign(state, {
    role: "elder", profileId: "profile_1", rows: [], beforeLock: null, lock: Promise.resolve(),
    profile: { name: "Isabel", phone: "+34 600 000 000" as string | null, timezone: "Europe/Madrid", confirmed: true },
  });
  vi.stubEnv("MODULE_CHOICE_ENABLED", "true");
  vi.stubEnv("LIFE_BOOK_ENABLED", "true");
  vi.stubEnv("LIFE_BOOK_URL", "https://os.example");
  vi.stubEnv("LIFE_BOOK_ACCOUNT_ID", "b2c");
  vi.stubEnv("LIFE_BOOK_SIGNING_SECRET", "fixture-consumer-bridge-secret-for-tests");
  vi.spyOn(console, "error").mockImplementation(() => undefined);
  os = vi.fn(async (_url: string, options: RequestInit) => Response.json({ on: JSON.parse(String(options.body)).on }));
  vi.stubGlobal("fetch", os);
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

test("the shared Telecare credential cannot open a Life Book", async () => {
  vi.stubEnv("LIFE_BOOK_SIGNING_SECRET", undefined);
  vi.stubEnv("CONSUMER_BRIDGE_JWT_SECRET", "fixture-consumer-bridge-secret-for-tests");
  await choose("life_stories").expect(200);
  await open().expect(404);
  expect(os).not.toHaveBeenCalled();
});

test("private rollout allows only the direct elder, even if the global switch changes", async () => {
  vi.stubEnv("MODULE_CHOICE_ENABLED", "false");
  vi.stubEnv("MODULE_CHOICE_TEST_OWNER", "user_1");
  state.profileId = "user_1";
  await choose("life_stories").expect(200);
  await open().expect(200);
  vi.stubEnv("MODULE_CHOICE_ENABLED", "true");
  await call("get").set("x-test-user", "other").expect(200, { enabled: false, modules: [] });
  await choose().set("x-test-user", "other").expect(404);
  await open().set("x-test-user", "other").expect(404, {code:"ACCOUNT_REQUIRED"});
  state.role = "caregiver";
  await open().expect(403);
  state.role = "elder";
  state.profileId = "other";
  await call("get").expect(403);
  await choose().expect(403);
  await open().expect(403);
  vi.stubEnv("MODULE_CHOICE_TEST_OWNER", " ");
  await open().expect(404);
  expect(os).toHaveBeenCalledTimes(1);
});

test("nothing is offered or saved while module choice is off", async () => {
  vi.stubEnv("MODULE_CHOICE_ENABLED", "false");
  await call("get").expect(200, { enabled: false, modules: [] });
  await choose("concierge").expect(404);
  await open().expect(404);
  expect(state.rows).toEqual([]);
});

test("a person can choose any module without contacting VYVA OS", async () => {
  const reply = await choose("life_stories", "concierge", "around_the_world").expect(200);
  expect(reply.body.modules).toHaveLength(16);
  expect(reply.body.modules.filter((m: { on: boolean }) => m.on).map((m: { key: string }) => m.key).sort())
    .toEqual(["around_the_world", "concierge", "life_stories"]);
  expect(os).not.toHaveBeenCalled();
  await choose("made_up").expect(400);
  await call("put").send({ on: [], profileId: "other" }).expect(400);
});

test("a caller who is not signed in, or only a family viewer, is refused", async () => {
  await request(app).get("/api/modules").expect(401);
  state.role = "family";
  await choose("concierge").expect(403);
  state.role = "caregiver";
  await choose("life_stories").expect(200);
  await open().expect(403, { code: "STORYTELLER_ONLY" });
  expect(os).not.toHaveBeenCalled();
});

test("opening sends only what the Life Book needs and returns a one-minute address", async () => {
  await choose("life_stories");
  const { body } = await open().expect(200);
  expect(sent()).toEqual([{ subject: "profile_1", name: "Isabel", language: "es", timezone: "Europe/Madrid", phone: "+34600000000", on: true }]);
  const [url, options] = os.mock.calls[0];
  expect(url).toBe("https://os.example/api/v1/bridge/life-book");
  expect(options.redirect).toBe("error");
  const service = read(options.headers.Authorization.split(" ")[1]);
  expect([service.aud, service.sub, service.account_id]).toEqual(["vyva-os-bridge-v1", "vyva-consumer-bridge", "b2c"]);
  const [address, pass] = body.url.split("#");
  expect(address).toBe("https://os.example/my-stories/open");
  const claims = read(pass);
  expect([claims.aud, claims.sub, claims.exp - claims.iat]).toEqual(["vyva-life-book-pass-v1", "profile_1", 60]);
});

test("the saved number is sent in full international form or not at all", async () => {
  await choose("life_stories");
  for (const [saved, phone] of [["0034 (600) 000-000", "+34600000000"], ["600 000 000", null], [null, null]] as const) {
    state.profile.phone = saved;
    await open().expect(200);
    expect(sent().at(-1).phone).toBe(phone);
  }
});

test("the book stays closed when not chosen, not yet confirmed, unnamed or unavailable", async () => {
  await open().expect(409, { code: "NOT_CHOSEN" });
  await choose("life_stories");
  state.profile.confirmed = false;
  await open().expect(403, { code: "STORYTELLER_ONLY" });
  state.profile.confirmed = true;
  state.profile.name = null as unknown as string;
  await open().expect(409, { code: "NAME_NEEDED" });
  expect(os).not.toHaveBeenCalled();
  state.profile.name = "Isabel";
  os.mockResolvedValueOnce(Response.json({ error: "unavailable" }, { status: 403 }));
  await open().expect(503);
});

test("a book whose opening was never confirmed is still turned off in VYVA OS", async () => {
  await choose("life_stories");
  os.mockRejectedValueOnce(new Error("answer lost"));
  await open().expect(503);
  expect(book()?.opened_at).not.toBeNull();
  await choose().expect(200);
  expect(sent().map((body) => body.on)).toEqual([true, false]);
});

test("turning the book off reaches VYVA OS first, and is not saved if that fails", async () => {
  await choose("life_stories");
  await open().expect(200);
  os.mockRejectedValueOnce(new Error("offline"));
  await choose("concierge").expect(503);
  expect(book()?.selected).toBe(true);
  await choose("concierge").expect(200);
  expect(book()?.selected).toBe(false);
  expect(sent().at(-1)).toEqual({ subject: "profile_1", on: false });
});

test("a book turned off just before it opens stays closed", async () => {
  await choose("life_stories");
  state.beforeLock = () => { book()!.selected = false; };
  await open().expect(409, { code: "NOT_CHOSEN" });
  expect(os).not.toHaveBeenCalled();
});

test("opening waits while the book is being turned off, and then stays closed", async () => {
  await choose("life_stories");
  await open().expect(200);
  os.mockClear();
  let answer = () => {};
  os.mockImplementationOnce(() => new Promise((done) => { answer = () => done(Response.json({ on: false })); }));
  const off = choose().then((reply) => reply.status);
  await vi.waitFor(() => expect(os).toHaveBeenCalledTimes(1));
  const waiting = new Promise<void>((done) => { state.beforeLock = done; });
  const opening = open().then((reply) => reply.status);
  await waiting;
  answer();
  expect(await Promise.all([off, opening])).toEqual([200, 409]);
  expect(sent().map((body) => body.on)).toEqual([false]);
  expect(book()?.selected).toBe(false);
});

test.each([["LIFE_BOOK_ENABLED", "false"], ["LIFE_BOOK_URL", "http://os.example"], ["LIFE_BOOK_ACCOUNT_ID", ""], ["LIFE_BOOK_SIGNING_SECRET", "short"]])(
  "without a valid %s the Life Book shows as coming soon", async (key, value) => {
    vi.stubEnv(key, value);
    await choose("life_stories").expect(200);
    const { body } = await call("get").expect(200);
    expect(body.modules.find((m: { key: string }) => m.key === "life_stories")).toEqual({ key: "life_stories", on: true, path: null });
    await open().expect(404);
    expect(os).not.toHaveBeenCalled();
  });

test("one person's repeated requests are limited without affecting anyone else", async () => {
  const as = (user: string) => call("get").set("x-test-user", user);
  for (let i = 0; i < 60; i++) expect((await as("busy")).status).toBe(200);
  expect((await as("busy")).status).toBe(429);
  expect((await as("other")).status).toBe(200);
});

test("closing an account deletes only that person's opened Life Book, and stops if VYVA OS does not confirm", async () => {
  let opened = ["profile_1", "profile_2"], table = true;
  const query = async (sql: string, values: unknown[]) => {
    if (/^(begin|commit|rollback|set local|select pg_)/.test(sql)) return { rows: [] };
    if (sql.includes("to_regclass")) return { rows: table ? [{ profile_id: "1" }] : [] };
    if (sql.startsWith("delete")) { opened = opened.filter((id) => id !== values[0]); return { rows: [] }; }
    return { rows: opened.filter((id) => (values[0] as string[]).includes(id)).map((profile_id) => ({ profile_id })) };
  };
  const db = { query, connect: async () => ({ query, release: () => undefined }) } as unknown as Parameters<typeof closeLifeBooks>[0];
  const close = (closing = ["profile_1", "profile_2"]) => closeLifeBooks(db, closing, ["profile_1"]);
  const reply = (erased: boolean) => async (_url: string, options: RequestInit) => {
    const body = JSON.parse(String(options.body));
    return Response.json(body.erase ? { erased } : { on: body.on });
  };
  os.mockImplementation(reply(false));
  await expect(close()).rejects.toThrow("not deleted");
  os.mockResolvedValueOnce(Response.json({ error: "unavailable" }, { status: 403 }));
  await expect(close()).rejects.toThrow("not deleted");
  expect(opened).toEqual(["profile_1", "profile_2"]);
  os.mockClear();
  os.mockImplementation(reply(true));
  expect(await close()).toBe(1);
  expect(sent()).toEqual([{ subject: "profile_1", erase: true }, { subject: "profile_2", on: false }]);
  expect(opened).toEqual(["profile_2"]);
  // Nobody without an opened book is held up, whatever the settings.
  vi.stubEnv("LIFE_BOOK_ENABLED", "false");
  os.mockClear();
  expect(await close(["profile_1"])).toBe(0);
  await expect(close()).rejects.toThrow("not configured");
  table = false;
  expect(await close()).toBe(0);
  expect(os).not.toHaveBeenCalled();
});
