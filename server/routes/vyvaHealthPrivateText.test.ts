import { privateStudioTextMessages } from "../services/vyvaHealthPrivateText.js";
import { expect, it, vi } from "vitest";
vi.mock("../db.js", () => ({ db: {} }));

it("allows only fresh VYVA Health text from the private tester", () => {
  const now = 1796825617000;
  const tester = "34664008991";
  const message = { id: "wamid.example", from: tester, timestamp: String(now / 1000),
    type: "text", text: { body: "Hello" } };
  const makePayload = (messages: unknown[], account = "1154439700568227", phone = "1415540394986232") => ({
    object: "whatsapp_business_account",
    entry: [{ id: account, changes: [{ field: "messages", value: { metadata: { phone_number_id: phone }, messages } }] }],
  });
  const result = privateStudioTextMessages(makePayload([
    message,
    { ...message, from: "34664008992" },
    { ...message, timestamp: String((now - 601000) / 1000) },
    { ...message, type: "image" },
    { ...message, text: { body: "STOP" } },
  ]), tester, now);
  expect(result).toHaveLength(1);
  expect(result[0]).toMatchObject({ from: "+" + tester, text: "Hello" });
  expect(privateStudioTextMessages(makePayload([message], "1154439700568228"), tester, now)).toEqual([]);
  expect(privateStudioTextMessages(makePayload([message], undefined, "1415540394986233"), tester, now)).toEqual([]);
});

