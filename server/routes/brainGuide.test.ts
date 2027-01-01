import { expect, it, vi } from "vitest";
import { guideEndpoint } from "./brainGuide.js";
import type { Request, Response as ExpressResponse } from "express";

const agent = "agent_synthetic123";
const env = { ELEVENLABS_API_KEY: "fixture", VYVA_GUIDE_AGENT_ES: agent };
const signed = (id: string) =>
  "wss://api.elevenlabs.io/v1/convai/conversation?agent_id=" +
  agent +
  "&conversation_signature=fixture&conversation_id=" +
  id;
async function run(
  profile: string,
  language = "es",
  owner = "a",
  site = "same-origin",
  settings = env,
) {
  const request = vi.fn(async () =>
    Response.json({ signed_url: signed(owner) }),
  );
  const result = await guideEndpoint(settings, request)(
    {
      user: owner ? { id: owner, authProvider: "legacy" } : undefined,
      body: { language, profile },
      get: () => site,
      is: () => true,
    } as unknown as Request,
    {
      set: () => {},
      sendStatus: (n: number) => n,
      json: (body: unknown) => body,
    } as unknown as ExpressResponse,
  );
  return { request, result };
}
it("issues a fresh URL only for a matching signed-in Spanish user", async () => {
  for (const id of ["a", "b", "a"]) {
    const { request, result } = await run(id, "es", id);
    expect(request).toHaveBeenCalledOnce();
    expect(result).toEqual({ signed_url: signed(id) });
  }
});
it("fails closed before provider access", async () => {
  for (const trial of [
    run("a", "es", ""),
    run("b"),
    run("a", "fr"),
    run("a", "es", "a", "cross-site"),
    run("a", "es", "a", "same-origin", { ...env, VYVA_GUIDE_AGENT_ES: "" }),
  ]) {
    const { request, result } = await trial;
    expect(request).not.toHaveBeenCalled();
    expect([401, 403, 503]).toContain(result);
  }
});

it("uses the reviewed bilingual guide for English on the same authenticated account", async () => {
  const { request, result } = await run("a", "en");
  expect(request).toHaveBeenCalledOnce();
  expect(request).toHaveBeenCalledWith(
    expect.stringContaining("agent_id=" + agent + "&"),
    expect.anything(),
  );
  expect(result).toEqual({ signed_url: signed("a") });
});
