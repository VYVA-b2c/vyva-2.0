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
 *  - every Remember Later intention is visible before a round begins and its
 *    component returns only raw coordinates for server-side scoring;
 *  - the runner says so plainly when another slot's activity is not wired.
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
  step_index: 0, activity_key: "remember_later", area: "memory", level: 4,
  completed: false,
  params: { round_type: "dual", filler_item_interval_ms: 1550, round_duration_seconds: 5 },
  content: {
    id: "33333333-3333-4333-8333-333333333333", content_version: "import-2026-11-29",
    language: null,
    payload: {
      ongoing_task_rule: "number_even",
      intentions: [
        { type: "event", cue_icon: "key", cue_position_index: 1, response_window_items: 1 },
        { type: "time", target_delay_seconds: 3, tolerance_seconds: 1 },
      ],
      filler_stream: [
        { type: "number", value: 4 },
        { type: "icon", value: "cue", icon: "key", cue: true },
        { type: "number", value: 2 },
      ],
    },
  },
  assets: [],
};

/**
 * A face_name_match step with its assets resolved, as the server now serves
 * them: the payload names personas by id and the assets carry the avatar and
 * the per-language names. Without the assets this step is five bare UUIDs.
 */
const FACE_PERSONAS = [
  { id: "aaaaaaaa-0001-4000-8000-000000000001", name: "Sergio" },
  { id: "aaaaaaaa-0002-4000-8000-000000000002", name: "Rosa" },
  { id: "aaaaaaaa-0003-4000-8000-000000000003", name: "Antonio" },
  { id: "aaaaaaaa-0004-4000-8000-000000000004", name: "Carmen" },
] as const;

const faceStep = {
  step_index: 0, activity_key: "face_name_match", area: "memory", level: 1,
  completed: false,
  params: { face_count: { min: 4, max: 4 }, recall_modes: ["name_to_face"], study_seconds: 30 },
  content: {
    id: "55555555-5555-4555-8555-555555555555", content_version: "import-2026-11-29",
    language: "es",
    payload: { persona_ids: FACE_PERSONAS.map((persona) => persona.id) },
  },
  assets: FACE_PERSONAS.map((persona) => ({
    id: persona.id,
    kind: "persona",
    attributes: { avatar_config: { faceShape: "oval", skinTone: "light", hairStyle: "short_straight", hairColor: "black", eyeShape: "almond", eyeColor: "brown", bgColor: "#E8D5F5" } },
    labels: { name_es: persona.name, name_en: persona.name, name_de: persona.name },
  })),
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

test("the memory slot shows every served instruction and posts only a raw trace", async ({ page }) => {
  test.setTimeout(60_000);
  const { recorded, completed } = await mockEngine(page, memoryStep);

  await page.goto(RUNNER);

  const eventInstruction = page.getByTestId("remember-later-intention-0");
  const timeInstruction = page.getByTestId("remember-later-intention-1");
  await expect(eventInstruction).toBeVisible({ timeout: 15_000 });
  await expect(timeInstruction).toBeVisible();
  await expect(eventInstruction.locator(".lucide-key-round")).toBeVisible();
  await expect(timeInstruction.locator(".lucide-clock")).toBeVisible();
  await expect(timeInstruction).toContainText("3");

  await page.getByTestId("button-rl-start").click();
  const reminder = page.getByTestId("button-rl-intention");
  await reminder.waitFor({ timeout: 15_000 });
  await page.waitForTimeout(3000);
  await reminder.click();

  await expect.poll(() => recorded.length, { timeout: 15_000 }).toBeGreaterThan(0);
  const body = recorded[0]!.raw_response as Record<string, unknown>;
  expect(Object.keys(body).sort()).toEqual(["abandoned", "intention_fires", "ongoing_taps"]);
  expect(body.ongoing_taps).toEqual([]);
  expect(body.intention_fires).toEqual([
    expect.objectContaining({ intention_index: 0 }),
    expect.objectContaining({ intention_index: 1 }),
  ]);
  for (const key of Object.keys(body)) {
    expect(key, `${key} looks like a self-reported result`).not.toMatch(/accuracy|score|correct|total|points/i);
  }
  await expect.poll(() => completed.length, { timeout: 15_000 }).toBe(1);
});

test("the face slot renders served assets and reports picks, not a verdict", async ({ page }) => {
  test.setTimeout(90_000);
  const { recorded } = await mockEngine(page, faceStep);

  await page.goto(RUNNER);
  await page.getByTestId("button-face-name-start").click();

  // Study phase, then recall. The options are the studied faces: the level
  // params carry no distractor count, and a distractor would be a face the
  // server never served and cannot score.
  await page.getByTestId("button-face-name-recall").click({ timeout: 30_000 });

  for (let answered = 0; answered < FACE_PERSONAS.length; answered += 1) {
    const option = page.getByTestId(/^option-face-name-/).first();
    await option.waitFor({ timeout: 20_000 });
    await option.click();
    await page.waitForTimeout(1400);
  }

  await expect.poll(() => recorded.length, { timeout: 60_000 }).toBeGreaterThan(0);
  const body = recorded[0]!.raw_response as Record<string, unknown>;
  const picks = body.picks as Array<Record<string, unknown>>;

  // A name and a chosen persona per answer. Whether they agree is the
  // server's call: it holds the name-to-persona mapping on the assets.
  expect(picks.length).toBe(FACE_PERSONAS.length);
  const names = FACE_PERSONAS.map((persona) => persona.name);
  const ids = FACE_PERSONAS.map((persona) => persona.id);
  for (const pick of picks) {
    expect(names).toContain(pick.prompt_name);
    expect(ids).toContain(pick.chosen_persona_id);
  }

  for (const key of Object.keys(body)) {
    expect(key, `${key} looks like a self-reported result`).not.toMatch(/accuracy|score|correct|n2f|f2n/i);
  }
});

test("the face slot studies for the served duration, not the flat default", async ({ page }) => {
  test.setTimeout(90_000);
  await mockEngine(page, faceStep);

  await page.goto(RUNNER);
  await page.getByTestId("button-face-name-start").click();

  // The engine sets study time per level — 45 seconds at level 1 — while the
  // legacy helper is a flat 10. Cutting it is not cosmetic: less study means
  // worse recall, and recall accuracy is what moves the member's level. This
  // step serves 30, so after 14 seconds the member must still be studying.
  const recall = page.getByTestId("button-face-name-recall");
  await recall.waitFor({ timeout: 20_000 });
  await page.waitForTimeout(14_000);
  await expect(recall).toBeVisible();
  await expect(page.getByTestId(/^option-face-name-/).first()).toHaveCount(0);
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
