import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { confirmMed, runMed } from "../server/routes/publicMed.mjs";
import { copy, names } from "../server/lib/medReminder.mjs";
import { marketSender } from "../server/lib/brainCoachWhatsAppRoutes.js";

const { query, graph, fetchMock, optedOut } = vi.hoisted(() => ({
  query: vi.fn(),
  graph: vi.fn(),
  fetchMock: vi.fn(),
  optedOut: vi.fn(),
}));

vi.mock("../server/db.js", () => ({ pool: { query } }));
vi.mock("../server/routes/privateAppointment.js", () => ({ graph }));
vi.mock("../server/routes/vyvaHealthScheduledLive.js", () => ({
  liveScheduledRelayKey: () => "synthetic-relay-key",
  scheduledContactOptedOut: optedOut,
}));

const ids = {
  "1851759699426948": { // VYVA Care France
    en: ["1505362151783230", "2217961522175791"],
    fr: ["1531876635521120", "29233453963024185"],
    es: ["2876710962725082", "2118501062108112"],
    de: ["1140397305721992", "1198374202730037"],
    pt: ["997209773260054", "1594406292595241"],
  },
  "1154439700568227": { // VYVA health, Spain
    en: ["2208086053155436", "3084609951885174"],
    fr: ["1578811504075673", "1900319794303837"],
    es: ["1108620958862656", "1836312487598583"],
    de: ["1479344071064544", "1491465336474641"],
    pt: ["1718008799775098", "2095242454445149"],
  },
} as const;

beforeEach(() => {
  vi.stubEnv("VERCEL_ENV", "production");
  vi.stubEnv("B2C_CHECKIN_SCHEDULE_KEY", "a".repeat(64));
  vi.stubEnv("B2C_TRIAL_KEY", "b".repeat(64));
  vi.stubEnv("MED_REMINDERS_ENABLED", "true");
  vi.stubEnv("B2C_PUBLIC_TRIAL", "true");
  vi.stubEnv("CRON_SECRET", "fixture");
  vi.stubEnv("META_VYVA_HEALTH_SEND_ENABLED", "1");
  vi.stubEnv("META_VYVA_HEALTH_ACCESS_TOKEN", "fixture");
  vi.stubEnv("META_VYVA_HEALTH_APP_SECRET", "fixture");
  vi.stubEnv("BC_WHATSAPP_MARKETS", JSON.stringify({ ES:"health227", FR:"fixture_fr" }));
  const accountId = "1851759699426948", phoneId = "654321";
  vi.stubEnv("BC_WHATSAPP_SENDERS", JSON.stringify({ fixture_fr: {
    accountId, phoneId, tokenEnv: "META_VYVA_FRANCE_ACCESS_TOKEN", appSecretEnv: "META_FR_APP_SECRET",
    verifyTokenEnv: "META_FR_VERIFY_TOKEN",
  } }));
  vi.stubEnv("PRIVATE_CHECKIN_FR_ENABLED", "1");
  vi.stubEnv("PRIVATE_CHECKIN_FR_ACCOUNT_ID", accountId);
  vi.stubEnv("PRIVATE_CHECKIN_FR_PHONE_ID", phoneId);
  vi.stubEnv("META_VYVA_FRANCE_ACCESS_TOKEN", "fixture");
  vi.stubEnv("META_FR_APP_SECRET", "fixture");
  vi.stubGlobal("fetch", fetchMock.mockReset().mockRejectedValue(new Error("Unexpected network")));
  query.mockReset().mockImplementation(async (sql:string) => ({ rows: sql.includes("as available") ? [{ available: true }] : sql.includes("select metadata") ? [] : [{ id: "fixture" }] }));
  optedOut.mockReset().mockResolvedValue(false);
  graph.mockReset();
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  expect(fetchMock).not.toHaveBeenCalled();
});

async function request(phone: string, language: keyof typeof copy) {
  const res = { set: vi.fn(), sendStatus: vi.fn(), status: vi.fn().mockReturnThis(), json: vi.fn() };
  await confirmMed({ get: () => "https://vyva-demo.mokadigital.chatgpt.site", is: () => true,
    body: { phone, language, days:"1234567", times:["12:30"], consent:true, timeZone:"Europe/Madrid" } }, res);
  return res;
}

for (const country of ["FR", "ES"] as const) {
  const phone = country === "FR" ? "+33600000000" : "+34600000000";
  for (const language of ["en","es","pt","fr","de"] as const) {
    it(`routes ${language} requests to the ${country} account and blocks pending reminders`, async () => {
      const sender = marketSender(country)!;
      const pair=ids[country==="ES"?"1154439700568227":"1851759699426948"][language];
      const locale = language === "en" ? "en_GB" : language === "pt" ? "pt_PT" : language;
      const words = copy[language];
      let pending = true;
      graph.mockImplementation(async (_context, path: string) => {
        if (path === sender.phoneId + "/messages") return {messages:[{id:"wamid.synthetic"}]};
        return { data:names.map((name:string,i:number)=>({
          id:pair[i],language:locale, name, category:"UTILITY",
          status:i && pending ? "PENDING" : "APPROVED",
          components:[{type:"BODY",text:words[i]},...(i ? [] : [{type:"BUTTONS",
            buttons:words.slice(2,4).map((text:string)=>({type:"QUICK_REPLY",text}))}])],
        })) };
      });
      expect((await request(phone,language)).sendStatus).toHaveBeenCalledWith(409);
      expect(query).toHaveBeenCalledTimes(2);
      expect(graph).toHaveBeenCalledTimes(1);
      pending = false;
      const result = await request(phone,language);
      expect(result.status).toHaveBeenCalledWith(202);
      expect(result.json).toHaveBeenCalledWith({status:"pending"});
      expect(graph).toHaveBeenCalledTimes(3);
      for (const [,path] of graph.mock.calls.slice(0,2))
        expect(path.startsWith(sender.accountId + "/message_templates?")).toBe(true);
      expect(graph.mock.calls[2][1]).toBe(sender.phoneId + "/messages");
      expect(graph.mock.calls[2][2]).toMatchObject({to:phone.slice(1), template:{name:names[0],language:{code:locale}}});
    });
  }
}
it("blocks opted-out contacts and disabled scheduling before any provider operation", async () => {
  optedOut.mockResolvedValue(true);
  expect((await request("+34600000000","fr")).sendStatus).toHaveBeenCalledWith(409);
  vi.stubEnv("MED_REMINDERS_ENABLED","false");
  expect((await request("+34600000000","fr")).sendStatus).toHaveBeenCalledWith(503);
  await runMed();
  expect(graph).not.toHaveBeenCalled();
  expect(query).toHaveBeenCalledTimes(1);
  expect(query.mock.calls[0][0]).toContain("select metadata");
});

it.each([{ rows: [] }, { rows: [{ available: false }] }])("blocks missing or denied shared trial eligibility before a provider request", async result => {
  query.mockResolvedValueOnce({rows: []}).mockResolvedValueOnce(result);
  expect((await request("+34600000000","es")).sendStatus).toHaveBeenCalledWith(409);
  expect(query.mock.calls[1][0]).toContain("vyva_private.consumer_trial");
  expect(query.mock.calls[1][0]).toContain("vyva_private.med_trial");
  expect(graph).not.toHaveBeenCalled();
});
