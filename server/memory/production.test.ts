import { it, expect, vi, afterEach } from "vitest";
import { production, configured } from "./production";
import { mem0 } from "./core/provider.mjs";
const connect = vi.hoisted(() => vi.fn());
vi.mock("../db.js", () => ({ pool: { connect } }));
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.resetAllMocks();
});
it("blocks another Mem0 project before database initialization or a single memory request", async () => {
  vi.stubEnv("VERCEL_ENV", "production");
  vi.stubEnv("VYVA_MEM0_PROJECT_ID", "expected");
  vi.stubEnv("VYVA_SHARED_MEM0_API_KEY", "fake");
  const send = vi.fn(async () => Response.json({ project_id: "different" }));
  vi.stubGlobal("fetch", send);
  await expect(production()).rejects.toThrow("memory_project_mismatch");
  expect(connect).not.toHaveBeenCalled();
  expect(send).toHaveBeenCalledTimes(1);
  expect((send.mock.calls[0] as unknown as string[])[0]).toBe(
    "https://api.mem0.ai/v1/ping/",
  );
});
it("prevents preview deployments from accessing shared production data", () => {
  vi.stubEnv("VERCEL_ENV", "preview");
  vi.stubEnv("VYVA_MEM0_PROJECT_ID", "expected");
  vi.stubEnv("VYVA_SHARED_MEM0_API_KEY", "fake");
  expect(configured()).toBe(false);
});
it("supplies the category and extraction rules on a single write without patching project settings", async () => {
  const calls: [
    unknown,
    string | undefined,
    { custom_categories: object[]; custom_instructions: string },
  ][] = [];
  const client = mem0("fake", async (url, params) => {
    calls.push([url, params.method, JSON.parse(String(params.body))]);
    return Response.json({ status: "PENDING", event_id: "first" });
  });
  await client.sync({
    id: "one",
    stage: "queued",
    alias: "random",
    category: "interests_and_hobbies",
    source: "garden",
    channel: "voice",
    conversational: true,
    text: "I love growing roses.",
  });
  expect(calls).toHaveLength(1);
  expect(calls[0][0]).toBe("https://api.mem0.ai/v3/memories/add/");
  expect(calls[0][1]).toBe("POST");
  expect(calls[0][2].custom_categories[0]).toHaveProperty(
    "interests_and_hobbies",
  );
  expect(calls[0][2].custom_instructions).toContain("VYVA");
});
