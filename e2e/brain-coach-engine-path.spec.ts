import { expect, test, type Page, type Route } from "@playwright/test";

/**
 * The engine path, end to end at the HTTP boundary.
 *
 * Covers both label shapes in the content: a numeric trail and an alternating
 * one (Trail Making B), whose letters are stored in the payload rather than
 * derived. Either way the trace is node INDICES, so the label the member sees
 * never has to agree with how the server counts.
 *
 * It pins the contract that matters most: the body carries the member's
 * actions and nothing resembling a result. The server scores from the content
 * item it served, and a client that reports its own accuracy is the hole phase
 * 2b exists to close.
 */

const fulfillJson = (route: Route, status: number, body: unknown) =>
  route.fulfill({ status, contentType: "application/json", body: JSON.stringify(body) });

const SESSION_ID = "11111111-1111-4111-8111-111111111111";

/**
 * Both label shapes bc_content_items actually stores. An alternating trail
 * (Trail Making B) carries its letters in the payload — the component renders
 * node.label as given, it does not derive them.
 */
const NODE_LABELS = {
  numeric: ["1", "2", "3", "4", "5"],
  alternating: ["1", "A", "2", "B", "3"],
} as const;

const nodesFor = (trailType: "numeric" | "alternating") =>
  NODE_LABELS[trailType].map((label, index) => ({ label, x: 0.15 * (index + 1), y: 0.2 + (index % 2) * 0.4 }));

async function mockEngine(page: Page, trailType: "numeric" | "alternating") {
  const recorded: Array<Record<string, unknown>> = [];

  await page.route("**/api/brain-coach/sessions", (route) =>
    fulfillJson(route, 200, {
      session: {
        id: SESSION_ID, program_key: "memory_and_focus", mode: "screen",
        language: "es", completed_at: null, abandoned: false,
      },
      step: {
        step_index: 0, activity_key: "number_trails", area: "focus", level: 3,
        completed: false,
        params: { trail_type: trailType, par_time_seconds: 80, node_count: { min: 5, max: 5 } },
        content: { id: "22222222-2222-4222-8222-222222222222", content_version: "import-2026-11-29", language: null, payload: { nodes: nodesFor(trailType) } },
      },
    }));

  await page.route(`**/api/brain-coach/sessions/${SESSION_ID}/steps/0`, async (route) => {
    recorded.push(JSON.parse(route.request().postData() ?? "{}"));
    await fulfillJson(route, 200, {
      session: { id: SESSION_ID, program_key: "memory_and_focus", mode: "screen", language: "es", completed_at: null, abandoned: false },
      recorded_step: { step_index: 0, activity_key: "number_trails", accuracy_pct: 100, completed: true },
      next_step: null,
    });
  });

  await page.route(`**/api/brain-coach/sessions/${SESSION_ID}/complete`, (route) =>
    fulfillJson(route, 200, {
      session: { id: SESSION_ID, program_key: "memory_and_focus", mode: "screen", language: "es", completed_at: new Date().toISOString(), abandoned: false },
    }));

  // Anything else the page asks for while it boots.
  await page.route("**/api/**", (route) => (route.request().url().includes("/api/brain-coach/")
    ? route.fallback()
    : fulfillJson(route, 200, {})));

  return recorded;
}



for (const trailType of ["numeric", "alternating"] as const) {
  test(`number trails reports node indices on a ${trailType} trail`, async ({ page }) => {
    test.setTimeout(60_000);
    const recorded = await mockEngine(page, trailType);

    // The tutorial gates the intro screen on a first visit.
    await page.addInitScript(() => localStorage.setItem("numberTrails:tutorialSeen:v1", "1"));
    await page.goto("/executive-function/number-trails?engine=1");
    await page.getByTestId("button-trail-start").click();

    const labels = NODE_LABELS[trailType];
    for (const label of labels) {
      await page.getByTestId(`node-trail-${label}`).click();
    }

    await expect.poll(() => recorded.length, { timeout: 15_000 }).toBeGreaterThan(0);
    const body = recorded[0]!.raw_response as Record<string, unknown>;

    // Indices, in order — never the rendered labels. On an alternating trail
    // the member saw 1, A, 2, B, 3 and the trace is still 0..4.
    expect(body.taps).toEqual([0, 1, 2, 3, 4]);

    // Nothing resembling a result. The server scores from what it served.
    for (const key of Object.keys(body)) {
      expect(key, `${key} looks like a self-reported result`).not.toMatch(/accuracy|score|correct|nodes_total/i);
    }
  });
}
