import { expect, it } from "vitest";
import { legacyHealthSender, marketSender, senderForReceipt, senderForWebhook } from "./brainCoachWhatsAppRoutes.js";
const env = { BC_WHATSAPP_MARKETS: JSON.stringify({ ES: "health227", FR: "fr_sender" }),
  BC_WHATSAPP_SENDERS: JSON.stringify({ fr_sender: { accountId: "123456", phoneId: "654321", tokenEnv: "META_FR_TOKEN", appSecretEnv: "META_FR_SECRET", verifyTokenEnv: "META_FR_VERIFY" } }), META_FR_SECRET: "fixture-fr" };

it("maps market independently of language and permits only an explicit transition", () => {
  expect(marketSender("ES",env)).toEqual(legacyHealthSender);
  expect(marketSender("FR",env)?.phoneId).toBe("654321");
  expect(marketSender("DE",env)).toBeUndefined();
  expect(marketSender("DE",env,"ES")).toEqual(legacyHealthSender);
  expect(marketSender("FR",env,"ES")?.phoneId).toBe("654321");
  expect(marketSender("FR",{...env,BC_WHATSAPP_MARKETS:JSON.stringify({FR:"unknown",ES:"health227"})},"ES")).toBeUndefined();
  expect(marketSender(undefined,env)).toEqual(legacyHealthSender);
});

it("pins a sender to the receipt and matches webhook account, phone and app", () => {
  const metadata={senderRoute:"fr_sender",senderAccountId:"123456",senderPhoneNumberId:"654321"};
  expect(senderForReceipt(metadata,env)?.id).toBe("fr_sender");
  expect(senderForReceipt({...metadata,senderPhoneNumberId:legacyHealthSender.phoneId},env)).toBeUndefined();
  expect(senderForReceipt({},env)).toEqual(legacyHealthSender);
  expect(senderForWebhook("123456","654321","fixture-fr",env)?.id).toBe("fr_sender");
  expect(senderForWebhook("123456","654321","other-app",env)).toBeUndefined();
  expect(senderForWebhook("999999","654321","fixture-fr",env)).toBeUndefined();
});
