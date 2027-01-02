import { randomBytes, randomUUID } from "node:crypto";
import express, { type Request, type RequestHandler } from "express";
import { rateLimit } from "express-rate-limit";
import { pool } from "../db.js";
import { getActiveProfileContext } from "../lib/profileAccess.js";
import { requireEntitlement } from "../middleware/entitlements.js";
import {
  defaultJourneySettings, journeyDateEligible, journeySettings, type JourneySettings,
} from "../../shared/extraordinaryJourneys/settings.js";
import { initialJourney, publicJourneyChoices } from "../lib/extraordinaryJourneys/catalogue.js";
import { hash, journeyProviderConfig, providerToken, readJourneyCallback, secretMatches, signedJourneySession } from "../lib/extraordinaryJourneys/provider.js";
import { listJourneyTitles, parseJourneyTool, runJourneyTool } from "../lib/extraordinaryJourneys/tools.js";

function enabled() {
  return process.env.VYVA_B2C_JOURNEYS_ENABLED === "true";
}

async function ownProfile(req: Request) {
  const account = req.user?.id;
  const owner = process.env.VYVA_B2C_JOURNEYS_TEST_OWNER;
  if (!enabled() || !account || (owner !== undefined && owner.trim() !== account)) return null;
  const context = await getActiveProfileContext(account);
  return context.role === "elder" ? context.profileId : null;
}

function safeRoute(handler: RequestHandler): RequestHandler {
  return async (req, res, next) => {
    res.set("Cache-Control", "private, no-store");
    try {
      await handler(req, res, next);
    } catch {
      res.status(503).json({ code: "journeys_unavailable" });
    }
  };
}

// Settings stay empty until the person saves their own, so VYVA asks where to go.
type PreferenceRow = { settings: JourneySettings | Record<string, never>; next_destination: string | null; keep_names: boolean };
async function preferences(profileId: string) {
  const { rows: [row] } = await pool.query<PreferenceRow>(
    "select settings, next_destination, keep_names from public.b2c_journey_preferences where profile_id = $1", [profileId],
  );
  return row;
}

function profileDate(timeZone: string | null, now = new Date()) {
  let formatter;
  try {
    formatter = new Intl.DateTimeFormat("sv-SE", { timeZone: timeZone || "UTC", dateStyle: "short" });
  } catch {
    formatter = new Intl.DateTimeFormat("sv-SE", { timeZone: "UTC", dateStyle: "short" });
  }
  return formatter.format(now);
}

export const extraordinaryJourneysRouter = express.Router();

const journeyUserRateLimit = rateLimit({
  windowMs: 60_000,
  limit: 30,
  keyGenerator: (req) => req.user?.id ?? req.ip ?? "anonymous",
});
extraordinaryJourneysRouter.use(journeyUserRateLimit);

extraordinaryJourneysRouter.get("/availability", journeyUserRateLimit, safeRoute(async (req, res) => {
  res.json({ enabled: Boolean(await ownProfile(req)) });
}));

extraordinaryJourneysRouter.get("/", journeyUserRateLimit, safeRoute(async (req, res) => {
  const profileId = await ownProfile(req);
  if (!profileId) return void res.sendStatus(404);
  const [record, { rows: [lastResult] }] = await Promise.all([
    preferences(profileId),
    pool.query(`select outcome as status, duration_seconds as "durationSeconds"
      from public.b2c_journey_sessions where profile_id = $1 and outcome is not null
      order by created_at desc limit 1`, [profileId]),
  ]);
  res.json({
    enabled: true, settings: journeySettings.safeParse(record?.settings).data ?? null, choices: publicJourneyChoices(),
    nextDestination: record?.next_destination ?? null, lastResult: lastResult ?? null,
  });
}));

extraordinaryJourneysRouter.put("/preferences", journeyUserRateLimit, safeRoute(async (req, res) => {
  const profileId = await ownProfile(req);
  if (!profileId) return void res.sendStatus(404);
  const checked = journeySettings.safeParse(req.body);
  if (!checked.success) return void res.status(400).json({ code: "invalid_preferences" });
  const settings = checked.data;
  if (settings.adventure !== "surprise" && (
    !publicJourneyChoices().some(({ adventure }) => adventure === settings.adventure) ||
    (settings.first_journey !== "surprise" && !publicJourneyChoices().some(({ key, adventure }) =>
      key === settings.first_journey && adventure === settings.adventure))
  )) return void res.status(400).json({ code: "journey_unavailable" });
  await pool.query(`insert into public.b2c_journey_preferences (profile_id, settings) values ($1, $2)
    on conflict (profile_id) do update set settings = excluded.settings, updated_at = now()`, [profileId, settings]);
  res.json({ settings });
}));

extraordinaryJourneysRouter.post("/session", journeyUserRateLimit, safeRoute(async (req, res, next) => {
  const profileId = await ownProfile(req);
  if (!profileId) return void res.sendStatus(404);
  res.locals.journeyProfileId = profileId;
  next();
}), rateLimit({
  windowMs: 60_000, limit: 6, keyGenerator: (req) => req.user!.id,
}), requireEntitlement("voice_assistant"), safeRoute(async (req, res) => {
  const profileId = res.locals.journeyProfileId as string;
  if (!profileId || req.entitlement?.profileId !== profileId) return void res.sendStatus(404);
  const config = journeyProviderConfig();
  if (!config) return void res.status(503).json({ code: "journeys_unavailable" });
  const [record, { rows: [profile] }] = await Promise.all([
    preferences(profileId), pool.query<{ timezone: string | null }>("select timezone from public.profiles where id = $1", [profileId]),
  ]);
  const saved = journeySettings.safeParse(record?.settings).data;
  const settings = saved ?? defaultJourneySettings(req.language);
  if (!journeyDateEligible(settings.schedule, profileDate(profile?.timezone))) {
    return void res.status(409).json({ code: "outside_dates" });
  }
  const titles = record?.keep_names ? await listJourneyTitles(pool, profileId) : [];
  const next = record?.next_destination ?? null;
  const journey = saved || next ? initialJourney(settings, next, titles) : undefined;
  const connection = await signedJourneySession(config);
  if (!connection) return void res.status(503).json({ code: "journeys_unavailable" });
  const token = randomBytes(32).toString("base64url");
  if (!record) {
    await pool.query(`insert into public.b2c_journey_preferences (profile_id, settings) values ($1, '{}'::jsonb)
      on conflict (profile_id) do nothing`, [profileId]);
  }
  await pool.query(`insert into public.b2c_journey_sessions (conversation_id, profile_id, token_hash, expires_at)
    values ($1, $2, $3, now() + interval '75 minutes')`, [connection.conversationId, profileId, hash(token)]);
  const variables = journey?.variables;
  res.json({
    signed_url: connection.signedUrl,
    dynamic_variables: {
      preferred_name: "none", preferred_language: settings.language,
      participant_id: `tmp_${randomUUID().replaceAll("-", "")}`, appointment_id: "unavailable",
      secret__time_machine_session: token,
      adventure: journey?.adventure ?? (settings.adventure === "surprise" ? "none" : settings.adventure),
      surprise_journey: journey?.hidden === true ? "yes" : "no",
      historical_period: variables?.historical_period ?? "none", destination: variables?.destination ?? "none",
      historical_personality: variables?.historical_personality ?? "none", journey_theme: variables?.journey_theme ?? "none",
      journey_mode: variables?.journey_mode ?? "none", previous_journeys: titles.slice(0, 5).join(", ") || "none",
      current_journey: "none", last_scene: "none", journeys_notice: "none", journeys_end_date: "none",
      preferred_detail_level: settings.detail_level, interactive_preference: settings.playful_questions ? "yes" : "no",
      avoid_topics: settings.avoid_topics.join(", ") || "none",
    },
    conversation_config_override: { agent: { language: settings.language } },
  });
}));

export const extraordinaryJourneysProviderRouter = express.Router();

const journeyProviderRateLimit = rateLimit({
  windowMs: 60_000,
  limit: 60,
  keyGenerator: (req) => req.ip ?? "anonymous",
});
extraordinaryJourneysProviderRouter.use(journeyProviderRateLimit);
extraordinaryJourneysProviderRouter.use((_, res, next) => {
  if (!enabled()) return void res.sendStatus(404);
  next();
});

extraordinaryJourneysProviderRouter.post("/post-call", journeyProviderRateLimit, express.raw({
  type: "application/json", limit: "48kb", inflate: false,
}), safeRoute(async (req, res) => {
  const config = journeyProviderConfig();
  if (!config) return void res.sendStatus(503);
  if (!Buffer.isBuffer(req.body)) return void res.sendStatus(400);
  const event = readJourneyCallback(req.body, req.get("elevenlabs-signature") ?? "", config);
  if (event.status === 401) return void res.status(401).json({ code: "unauthorised" });
  if (event.status === 400) return void res.status(400).json({ code: "invalid_request" });
  if (event.status === 200) {
    await pool.query(`update public.b2c_journey_sessions set outcome = $2, duration_seconds = $3,
      token_hash = null, tool_receipts = '{}'::jsonb where conversation_id = $1 and outcome is null`,
    [event.conversationId, event.outcome, event.duration]);
  }
  res.status(204).end();
}));

extraordinaryJourneysProviderRouter.post("/{*path}", journeyProviderRateLimit, express.json({
  limit: "16kb", inflate: false,
}), safeRoute(async (req, res) => {
  const config = journeyProviderConfig();
  if (!config) return void res.sendStatus(503);
  const token = providerToken.safeParse(req.get("x-vyva-session-token"));
  if (!token.success || !secretMatches(config.toolSecret, req.get("x-vyva-tool-secret") ?? "")) {
    return void res.status(401).json({ status: "unauthorised" });
  }
  const input = parseJourneyTool(req.params.path, req.body);
  if (!input) return void res.status(400).json({ status: "invalid_request" });
  const client = await pool.connect();
  try {
    await client.query("begin");
    await client.query("set local statement_timeout = '4s'");
    const { code, ...result } = await runJourneyTool(client, input, token.data);
    await client.query("commit");
    res.status(code).json(result);
  } catch (error) {
    await client.query("rollback");
    throw error;
  } finally {
    client.release();
  }
}));
