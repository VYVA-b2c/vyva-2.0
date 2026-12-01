import { expect, test, type Page, type Route } from "@playwright/test";

/**
 * The engine path, end to end at the HTTP boundary.
 *
 * The runner owns the session, so these drive the runner route rather than a
 * game page. That is the seam that matters: a program is a sequence of slots
 * the server fills, and Memory and Focus opens on its memory slot, so the step
 * a component is handed is whatever the slot filler picked and not the
 * activity the member tapped to get there.
 *
 * What is pinned here:
 *  - the body carries the member's actions and nothing resembling a result;
 *  - the trace is node INDICES, so the label the member sees never has to
 *    agree with how the server counts;
 *  - a wrong tap stays in the trace, because a tidied trace is a flawless run
 *    the member did not play;
 *  - the runner says so plainly when a slot's activity is not wired, instead
 *    of handing a component content it cannot render.
 */

const fulfillJson = (route: Route, status: number, body: unknown) =>
  route.fulfill({ status, contentType: "application/json", body: JSON.stringify(body) });

const SESSION_ID = "11111111-1111-4111-8111-111111111111";

/** The runner only starts a session once it has a signed-in user. */
const futureToken = [
  "eyJhbGciOiJub25lIiwidHlwIjoiSldUIn0",
  btoa(JSON.stringify({ exp: Math.floor(Date.now() / 1000) + 60 * 60 })),
  "signature",
].join(".");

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

const session = {
  id: SESSION_ID, program_key: "memory_and_focus", mode: "screen",
  language: "es", completed_at: null, abandoned: false,
};

const trailStep = (trailType: "numeric" | "alternating", stepIndex = 0) => ({
  step_index: stepIndex, activity_key: "number_trails", area: "focus", level: 3,
  completed: false,
  params: { trail_type: trailType, par_time_seconds: 80, node_count: { min: 5, max: 5 } },
  content: {
    id: "22222222-2222-4222-8222-222222222222", content_version: "import-2026-11-29",
    language: null, payload: { nodes: nodesFor(trailType) },
  },
  assets: [],
});

/**
 * What the real slot filler puts in slot 0 of memory_and_focus, shaped as the
 * route actually serves it: `matches_rule` redacted out of every filler item,
 * because it is the answer, and the cue already sitting at
 * `cue_position_index` so indices line up without the client injecting it.
 */
const memoryStep = {
  step_index: 0, activity_key: "remember_later", area: "memory", level: 1,
  completed: false,
  params: { round_type: "event_based", filler_item_interval_ms: 1900, round_duration_seconds: 35 },
  content: {
    id: "33333333-3333-4333-8333-333333333333", content_version: "import-2026-11-29",
    language: null,
    payload: {
      ongoing_task_rule: "number_even",
      intentions: [{ type: "event", cue_icon: "key", cue_position_index: 2, response_window_items: 4 }],
      filler_stream: [
        { type: "number", value: 4 },
        { type: "number", value: 7 },
        { type: "icon", value: "cue", icon: "cue", cue: true },
        { type: "number", value: 2 },
        { type: "number", value: 9 },
        { type: "number", value: 6 },
      ],
    },
  },
  assets: [],
};

/** An activity the runner still has no component for. */
const unwiredStep = {
  step_index: 0, activity_key: "listen_closely", area: "calm", level: 1,
  completed: false, params: {},
  content: {
    id: "44444444-4444-4444-8444-444444444444", content_version: "import-2026-11-29",
    language: null, payload: { target_sound_character: "drip", target_event_times: [1000] },
  },
  assets: [],
};

async function mockEngine(page: Page, firstStep: unknown) {
  const recorded: Array<Record<string, unknown>> = [];
  const completed: string[] = [];
  const abandoned: string[] = [];

  await page.route("**/api/brain-coach/sessions", (route) =>
    fulfillJson(route, 200, { session, step: firstStep }));

  await page.route(`**/api/brain-coach/sessions/${SESSION_ID}/steps/*`, async (route) => {
    recorded.push(JSON.parse(route.request().postData() ?? "{}"));
    await fulfillJson(route, 200, {
      session,
      recorded_step: { step_index: 0, activity_key: "number_trails", accuracy_pct: 100, completed: true },
      next_step: null,
    });
  });

  await page.route(`**/api/brain-coach/sessions/${SESSION_ID}/complete`, (route) => {
    completed.push(SESSION_ID);
    return fulfillJson(route, 200, {
      session: { ...session, completed_at: new Date().toISOString() },
    });
  });

  await page.route(`**/api/brain-coach/sessions/${SESSION_ID}/abandon`, (route) => {
    abandoned.push(SESSION_ID);
    return fulfillJson(route, 200, { session: { ...session, abandoned: true } });
  });

  await page.addInitScript((token) => localStorage.setItem("vyva_auth_token", token), futureToken);
  await page.addInitScript(() => localStorage.setItem("numberTrails:tutorialSeen:v1", "true"));

  // Anything else the page asks for while it boots. Without a signed-in user
  // the runner never starts a session.
  await page.route("**/api/**", async (route) => {
    const url = new URL(route.request().url());
    if (url.pathname.startsWith("/api/brain-coach/")) return route.fallback();
    if (url.pathname === "/api/auth/me") {
      return fulfillJson(route, 200, {
        id: "user-engine", email: "engine@example.com", phone: null,
        language: "es", activeProfileId: "profile-engine", role: "user",
      });
    }
    return fulfillJson(route, 200, {});
  });

  return { recorded, completed, abandoned };
}

const RUNNER = "/brain-coach/program/memory_and_focus";

for (const trailType of ["numeric", "alternating"] as const) {
  test(`the trace is node indices on a ${trailType} trail`, async ({ page }) => {
    test.setTimeout(60_000);
    const { recorded, completed } = await mockEngine(page, trailStep(trailType));

    await page.goto(RUNNER);
    await page.getByTestId("button-trail-start").click();

    for (const label of NODE_LABELS[trailType]) {
      await page.getByTestId(`node-trail-${label}`).click();
    }

    await expect.poll(() => recorded.length, { timeout: 15_000 }).toBeGreaterThan(0);
    const body = recorded[0]!.raw_response as Record<string, unknown>;

    // Indices, in order — never the rendered labels. On an alternating trail
    // the member saw 1, A, 2, B, 3 and the trace is still 0..4.
    expect(body.taps).toEqual([0, 1, 2, 3, 4]);

    // Nothing resembling a result. The server scores from what it served.
    for (const key of Object.keys(body)) {
      expect(key, `${key} looks like a self-reported result`).not.toMatch(/accuracy|score|correct|nodes_total|errors/i);
    }

    // The runner, not the component, closes the session — and only once the
    // server stops offering steps.
    await expect.poll(() => completed.length, { timeout: 15_000 }).toBe(1);
  });
}

test("a wrong tap stays in the trace", async ({ page }) => {
  test.setTimeout(60_000);
  const { recorded } = await mockEngine(page, trailStep("numeric"));

  await page.goto(RUNNER);
  await page.getByTestId("button-trail-start").click();

  // Tap 5 when 3 was next. The board turns it down and the member carries on,
  // which is how Trail Making is administered — so the slip belongs in the
  // trace, and the server is what decides it cost anything.
  for (const label of ["1", "2", "5", "3", "4", "5"]) {
    await page.getByTestId(`node-trail-${label}`).click();
  }

  await expect.poll(() => recorded.length, { timeout: 15_000 }).toBeGreaterThan(0);
  const body = recorded[0]!.raw_response as Record<string, unknown>;
  expect(body.taps).toEqual([0, 1, 4, 2, 3, 4]);
});

test("the memory slot plays and reports filler indices, not a verdict", async ({ page }) => {
  test.setTimeout(90_000);
  const { recorded } = await mockEngine(page, memoryStep);

  await page.goto(RUNNER);
  await page.getByTestId("button-rl-start").click();

  // The stream advances on its own, so tap the ongoing control a few times and
  // press the reminder once; which of those counted is the server's business.
  const ongoing = page.getByTestId("button-rl-ongoing");
  await ongoing.waitFor({ timeout: 30_000 });
  await ongoing.click();
  await page.getByTestId("button-rl-intention").click();
  await ongoing.click();

  await expect.poll(() => recorded.length, { timeout: 60_000 }).toBeGreaterThan(0);
  const body = recorded[0]!.raw_response as Record<string, unknown>;

  // Filler indices and intention presses. The served payload has no
  // matches_rule, so this component could not grade itself even if it tried.
  expect(Array.isArray(body.ongoing_taps)).toBe(true);
  expect((body.ongoing_taps as number[]).length).toBeGreaterThan(0);
  const fires = body.intention_fires as Array<Record<string, unknown>>;
  expect(fires.length).toBeGreaterThan(0);
  expect(fires[0]).toHaveProperty("intention_index");
  // Both coordinates ride along: which one applies belongs to the payload.
  expect(fires[0]).toHaveProperty("at_seconds");
  expect(fires[0]).toHaveProperty("at_filler_index");

  for (const key of Object.keys(body)) {
    expect(key, `${key} looks like a self-reported result`).not.toMatch(/accuracy|score|hits|correct|matches_rule/i);
  }
});

test("an unwired slot says so rather than rendering empty content", async ({ page }) => {
  test.setTimeout(60_000);
  const { recorded, abandoned } = await mockEngine(page, unwiredStep);

  await page.goto(RUNNER);

  // Slot 0 of memory_and_focus is the memory area, which 2b does not wire.
  // The runner must not hand that step to a trail component.
  await expect(page.getByTestId("runner-unwired-activity")).toBeVisible({ timeout: 15_000 });
  expect(recorded).toHaveLength(0);

  // Leaving has to close the session. Both programs open on a slot this phase
  // does not wire, so this is the ordinary way out of the runner, and a
  // session nobody closes is a row that stays open for good.
  await page.getByTestId("button-runner-exit").click();
  await expect.poll(() => abandoned.length, { timeout: 15_000 }).toBe(1);
});
