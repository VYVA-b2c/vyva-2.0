import { getTableName } from "drizzle-orm";
import { beforeEach, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({
  assetReads: 0, sent: true, contactId: "rosa-original", saved: {} as Record<string, unknown>,
  tableName: (_table: unknown): string => "",
}));
vi.mock("../db.js", () => {
  const contacts = [{ id: "rosa-original", full_name: "Rosa", language: "es" }, { id: "rosa-duplicate", full_name: "Rosa", language: "es" }];
  const connection = {
    execute: vi.fn(),
    select: () => ({ from: (table: unknown) => {
      const builder = {
        where: () => builder, orderBy: () => builder,
        limit: async () => {
          if (state.tableName(table) === "marketing_contacts") return contacts;
          if (state.tableName(table) === "communications_log") return state.sent ? [{ metadata: { contactId: state.contactId, draftId: "welcome-original", templateLanguage: "es", replyMenu: { version: 2, kind: "welcome", choices: { "2": "module_information" }, unmatched: "human_review" } } }] : [];
          const index = state.assetReads++;
          if (index === 0) return [];
          if (index === 1) return [{ metadata: { contactId: "rosa-original" } }];
          if (index === 2) return [{ language: "es", metadata: { audience: "b2c", audiencePath: "individual", websiteLeadId: "lead-original" } }];
          return [{ id: "module-base", status: "draft", body: "Hola {{1}}, estos son los módulos", design_json: { templateGroup: "web_visit_module_followup_b2c" } }];
        },
      };
      return builder;
    } }),
    insert: () => ({ values: (value: Record<string, unknown>) => {
      state.saved = value;
      return { onConflictDoNothing: () => ({ returning: async () => [{ id: "reply-draft" }] }) };
    } }),
  };
  return { db: { ...connection, transaction: async (run: (tx: typeof connection) => Promise<unknown>) => run(connection) } };
});
import { saveHealthInbound } from "./vyvaHealthInbound.js";

describe("website reply identity with duplicate submissions", () => {
  beforeEach(() => {
    state.assetReads = 0; state.sent = true; state.contactId = "rosa-original"; state.saved = {};
    state.tableName = (table) => getTableName(table as Parameters<typeof getTableName>[0]);
    vi.stubGlobal("fetch", vi.fn(() => { throw new Error("An inbound reply must not send anything"); }));
  });
  const incoming = () => ({ id: "wamid.incoming", from: "+34600000123", text: "2", type: "text", replyTo: null, receivedAt: new Date().toISOString() });
  it("uses the manually sent draft's contact and Spanish menu to create the right unsent follow-up", async () => {
    await saveHealthInbound(incoming());
    expect(state.saved).toMatchObject({ status: "draft", language: "es", body: "Hola Rosa, estos son los módulos", metadata: { contactId: "rosa-original", sourceTemplateId: "module-base", deliveryEnabled: false, automationEnabled: false } });
    expect(fetch).not.toHaveBeenCalled();
  });
  it("does not fall back to another contact when the outbound identity no longer matches", async () => {
    state.contactId = "different-contact";
    await saveHealthInbound(incoming());
    expect(state.saved).toMatchObject({ status: "review", metadata: { contactId: null, deliveryEnabled: false } });
    expect(fetch).not.toHaveBeenCalled();
  });
  it("leaves duplicate matches for human review when no outbound context establishes the contact", async () => {
    state.sent = false;
    await saveHealthInbound(incoming());
    expect(state.saved).toMatchObject({ status: "review", metadata: { contactId: null, reviewReasons: expect.arrayContaining(["multiple_contacts_match_number"]), deliveryEnabled: false } });
    expect(fetch).not.toHaveBeenCalled();
  });
});
