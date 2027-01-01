import { expect, it, vi } from "vitest";
import {
  BRAIN_COACH_AGENT,
  GUIDE_MODE,
  guideEndpoint,
  reservedGuide,
} from "./brainGuide.js";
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

const main = "agtbrch_main0001",
  review = "agtbrch_review01";
const all = ["en", "es", "fr", "de", "it", "pt"];
function published(branch = main) {
  const is = (name: string, value: string) => ({
    type: "eq_operator",
    left: { type: "dynamic_variable", name },
    right: { type: "string_literal", value },
  });
  return {
    agent_id: BRAIN_COACH_AGENT,
    branch_id: branch,
    main_branch_id: main,
    conversation_config: {
      agent: {
        language: "en",
        dynamic_variables: {
          dynamic_variable_placeholders: { session_mode: "none" },
        },
      },
      language_presets: { es: {}, fr: {}, de: {}, it: {}, pt: {} } as Record<
        string,
        object
      >,
    },
    platform_settings: {
      overrides: {
        conversation_config_override: {
          agent: { first_message: true, language: true },
        },
      },
    },
    workflow: {
      nodes: {
        start_node: { edge_order: ["to_b2c_guide", "to_b2b"] },
        b2c_guide_node: { label: "B2C in-app guide" },
      } as Record<string, { label?: string; edge_order?: string[] }>,
      edges: {
        to_b2c_guide: {
          source: "start_node",
          target: "b2c_guide_node",
          forward_condition: {
            type: "expression",
            expression: {
              type: "and_operator",
              children: [
                is("session_mode", GUIDE_MODE),
                is("scheduled_whatsapp", "false"),
              ],
            },
          },
        },
      },
    },
  };
}
async function runShared(
  language: string,
  settings: Record<string, string> = {},
  info: object = published(),
) {
  const urls: string[] = [];
  const request = vi.fn(async (input: string | URL | Request) => {
    urls.push(String(input));
    return Response.json(
      String(input).includes("get-signed-url")
        ? { signed_url: signed("x").replace(agent, BRAIN_COACH_AGENT) }
        : info,
    );
  });
  const result = await guideEndpoint(
    {
      ...env,
      ELEVENLABS_BRAIN_COACH_AGENT_ID: BRAIN_COACH_AGENT,
      VYVA_GUIDE_SHARED_AGENT: "1",
      ...settings,
    },
    request as unknown as typeof fetch,
  )(
    {
      user: { id: "a" },
      body: { language, profile: "a" },
      get: () => "same-origin",
      is: () => true,
    } as unknown as Request,
    {
      set: () => {},
      sendStatus: (n: number) => n,
      json: (body: unknown) => body,
    } as unknown as ExpressResponse,
  );
  return { urls, result };
}

it.each(all)("uses the one shared agent for the %s guide", async (language) => {
  const { urls, result } = await runShared(language);
  expect(result).toMatchObject({ mode: GUIDE_MODE });
  expect(urls).toHaveLength(2);
  expect(urls.every((u) => u.includes(BRAIN_COACH_AGENT))).toBe(true);
  expect(urls.join()).not.toContain(agent);
  expect(urls.join()).not.toContain("branch_id");
});
it("never falls through to a scheduled session when the guide route is missing", async () => {
  const changes: ((info: ReturnType<typeof published>) => void)[] = [
    (i) => (i.workflow.edges = {} as never),
    (i) => (i.workflow.nodes.start_node.edge_order = ["to_b2b"]),
    (i) =>
      (i.workflow.nodes.start_node.edge_order = ["to_b2b", "to_b2c_guide"]),
    (i) => (i.workflow.nodes.b2c_guide_node.label = "Other"),
    (i) =>
      (i.workflow.edges.to_b2c_guide.forward_condition.expression.children[0].right.value =
        "voice"),
    (i) => (i.branch_id = review),
    (i) => (i.agent_id = agent),
    (i) =>
      (i.platform_settings.overrides.conversation_config_override.agent.first_message = false),
    (i) => delete i.conversation_config.language_presets.it,
  ];
  for (const change of changes) {
    const info = published();
    change(info);
    const { urls, result } = await runShared("it", {}, info);
    expect(result).toBe(503);
    expect(urls.join()).not.toContain("get-signed-url");
  }
});
it("opens a review version in previews only", async () => {
  const settings = { VYVA_GUIDE_REVIEW_BRANCH: review };
  const preview = await runShared("fr", settings, published(review));
  expect(preview.result).toMatchObject({ mode: GUIDE_MODE });
  expect(preview.urls.every((u) => u.includes("branch_id=" + review))).toBe(
    true,
  );
  const live = await runShared("fr", { ...settings, VERCEL_ENV: "production" });
  expect(live.result).toMatchObject({ mode: GUIDE_MODE });
  expect(live.urls.join()).not.toContain("branch_id");
});
it("returns to the earlier guide when the switch is off", async () => {
  const { urls, result } = await runShared("es", {
    VYVA_GUIDE_SHARED_AGENT: "",
  });
  expect(urls).toHaveLength(1);
  expect(urls[0]).toContain("agent_id=" + agent + "&");
  expect(result).toBe(502); // The stub signs the shared agent, so the pin rejects it.
  expect(reservedGuide(agent, env)).toBe(true);
  expect(reservedGuide(BRAIN_COACH_AGENT, env)).toBe(false);
});
