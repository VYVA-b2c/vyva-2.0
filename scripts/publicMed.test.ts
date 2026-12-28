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
  const accountId = "123456", phoneId = "654321";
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
  query.mockReset().mockResolvedValue({ rows: [{ id: "fixture" }] });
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
      const locale = language === "en" ? "en_GB" : language === "pt" ? "pt_PT" : language;
      const words = copy[language];
      let pending = true;
      graph.mockImplementation(async (_context, path: string) => {
        if (path === sender.phoneId + "/messages") return {messages:[{id:"wamid.synthetic"}]};
        const i = path.endsWith(names[0]) ? 0 : 1;
        return { data:[{
          language:locale, name:names[i], category:i ? "UTILITY" : "MARKETING",
          status:i && pending ? "PENDING" : "APPROVED",
          components:[{type:"BODY",text:words[i]},...(i ? [] : [{type:"BUTTONS",
            buttons:words.slice(2,4).map((text:string)=>({type:"QUICK_REPLY",text}))}])],
        }] };
      });
      expect((await request(phone,language)).sendStatus).toHaveBeenCalledWith(409);
      expect(query).not.toHaveBeenCalled();
      expect(graph).toHaveBeenCalledTimes(2);
      pending = false;
      const result = await request(phone,language);
      expect(result.status).toHaveBeenCalledWith(202);
      expect(result.json).toHaveBeenCalledWith({status:"pending"});
      expect(graph).toHaveBeenCalledTimes(5);
      for (const [,path] of graph.mock.calls.slice(0,4))
        expect(path.startsWith(sender.accountId + "/message_templates?")).toBe(true);
      expect(graph.mock.calls[4][1]).toBe(sender.phoneId + "/messages");
      expect(graph.mock.calls[4][2]).toMatchObject({to:phone.slice(1), template:{name:names[0],language:{code:locale}}});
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
  expect(query).not.toHaveBeenCalled();
});
