import { z } from "zod";
import type { PoolClient } from "pg";
import { journeyLanguages } from "../../../shared/extraordinaryJourneys/settings.js";
import { enabledPerson, findPassages, type JourneyPassage } from "./notes.js";
import { hash, providerId } from "./provider.js";

const envelope = z.object({
  conversation_id: providerId,
  participant_id: providerId.optional(),
  appointment_id: providerId.optional(),
});
const requestId = z.string().regex(/^[A-Za-z0-9_-]{1,64}$/).transform((id) => `action:${id}`);
const language = z.enum(journeyLanguages).optional();
const publicLabel = z.string().trim().min(1).max(80)
  .refine((value) => /\p{L}/u.test(value) && !/[{}\r\n\u0085\u2028\u2029]/u.test(value) &&
    !/[\w.+-]+@[\w-]+\.[\w.]+|\+?\d[\d ()-]{7,}\d|\b(?:i|me|my|mine|our|ours|you|your|yours|mr|mrs|ms)\b|\b(?:health|illness|diagnosis|address|phone|birthday|depression|family|sister|brother|spouse|daughter|son|grandchild|income|password|quiz|score|belief|religion|politics)\b/iu.test(value));
const lookup = z.string().trim().min(1).max(160);
const toolInput = z.discriminatedUnion("path", [
  envelope.extend({ path: z.literal("documents"), query: lookup, kind: z.enum(["personality", "place", "period", "theme", "object", "mystery"]), language }).strict(),
  envelope.extend({ path: z.literal("visuals"), subject: lookup, period: lookup.optional(), language }).strict(),
  envelope.extend({ path: z.literal("journeys/previous"), scope: z.enum(["unfinished", "all_titles"]) }).strict(),
  envelope.extend({
    path: z.literal("interests"), request_id: requestId, participant_asked: z.literal(true),
    kind: z.enum(["period", "place", "personality", "theme", "series"]), label: publicLabel,
  }).strict(),
  envelope.extend({
    path: z.literal("journeys/progress"), request_id: requestId, status: z.enum(["in_progress", "paused", "completed"]),
    title: publicLabel, journey_mode: z.enum(["time", "place", "personality", "theme", "mystery", "today", "conversation"]),
    historical_period: lookup.optional(), destination: lookup.optional(), personality: lookup.optional(), theme: lookup.optional(),
    last_scene: z.string().max(200).optional(), facts_shared: z.array(z.string().max(150)).max(4).optional(),
    preferred_detail_level: z.enum(["light", "rich"]).optional(), interactive_questions: z.boolean().optional(),
  }).strict(),
  envelope.extend({
    path: z.literal("memory"), request_id: requestId, confirmed: z.literal(true),
    action: z.enum(["stop_keeping_names", "forget_all", "forget_journey"]), journey_title: publicLabel.optional(),
  }).strict(),
]);
export type ToolInput = z.infer<typeof toolInput>;

export function parseJourneyTool(path: string | string[], body: unknown) {
  if (!body || typeof body !== "object" || Array.isArray(body) || "path" in body) return null;
  const parsed = toolInput.safeParse({ ...body, path: Array.isArray(path) ? path.join("/") : path });
  return parsed.success ? parsed.data : null;
}

type ToolSession = {
  profile_id: string;
  keep_names: boolean;
  tool_calls: number;
  tool_receipts: Record<string, { digest: string; status: string }>;
};

export async function listJourneyTitles(db: Pick<PoolClient, "query">, profileId: string) {
  const { rows } = await db.query<{ title: string }>(
    "select title from public.b2c_journey_titles where profile_id = $1 order by taken_at desc limit 20", [profileId],
  );
  return rows.map(({ title }) => title);
}

export async function runJourneyTool(db: Pick<PoolClient, "query">, input: ToolInput, token: string) {
  const { rows: [session] } = await db.query<ToolSession>(`
    select s.profile_id, s.tool_calls, s.tool_receipts, p.keep_names
    from public.b2c_journey_sessions s join public.b2c_journey_preferences p using (profile_id)
    where s.conversation_id = $1 and s.token_hash = $2 and s.expires_at > now() and s.outcome is null
    for update of s, p`, [input.conversation_id, hash(token)]);
  if (!session) return { code: 401, status: "unauthorised" };
  const id = "request_id" in input ? input.request_id : null;
  const digest = id ? hash(JSON.stringify(input)) : "";
  const previous = id ? session.tool_receipts[id] : undefined;
  if (previous) return previous.digest === digest
    ? { code: 200, status: previous.status }
    : { code: 409, status: "invalid_request" };
  if (session.tool_calls >= 40) return { code: 429, status: "rate_limited" };

  let result: {
    status: string; titles?: string[]; name?: string; encounter_enabled?: boolean; passages?: JourneyPassage[];
  } = { status: "not_found" };
  switch (input.path) {
    case "journeys/previous": {
      const titles = input.scope === "all_titles" && session.keep_names
        ? await listJourneyTitles(db, session.profile_id)
        : [];
      result = titles.length ? { status: "found", titles } : { status: "empty" };
      break;
    }
    case "interests": {
      const person = input.kind === "personality" ? enabledPerson(input.label) : undefined;
      if (input.kind === "personality" && !person) {
        result = { status: "unavailable" };
        break;
      }
      await db.query("update public.b2c_journey_preferences set next_destination = $2 where profile_id = $1",
        [session.profile_id, person?.name ?? input.label]);
      result = { status: "saved" };
      break;
    }
    case "journeys/progress": {
      // Keep public journey titles only. Conversation text and meetings outside this release are never saved.
      const person = input.journey_mode === "personality"
        ? enabledPerson(input.personality ?? input.title) ?? enabledPerson(input.title) : undefined;
      if ((input.journey_mode === "personality" && !person) || input.status !== "completed" || !session.keep_names) {
        result = { status: "unavailable" };
        break;
      }
      await db.query(`insert into public.b2c_journey_titles (profile_id, title) values ($1, $2)
        on conflict (profile_id, title) do update set taken_at = now()`, [session.profile_id, person?.name ?? input.title]);
      result = { status: "saved" };
      break;
    }
    case "memory":
      if ((input.action === "forget_journey") !== Boolean(input.journey_title)) {
        return { code: 400, status: "invalid_request" };
      }
      if (input.journey_title) {
        await db.query("delete from public.b2c_journey_titles where profile_id = $1 and lower(title) = lower($2)",
          [session.profile_id, input.journey_title]);
        await db.query(`update public.b2c_journey_preferences set next_destination = null
          where profile_id = $1 and lower(next_destination) = lower($2)`, [session.profile_id, input.journey_title]);
      } else {
        await db.query("delete from public.b2c_journey_titles where profile_id = $1", [session.profile_id]);
        await db.query(`update public.b2c_journey_preferences set next_destination = null,
          keep_names = case when $2 then false else keep_names end where profile_id = $1`,
        [session.profile_id, input.action === "stop_keeping_names"]);
      }
      result = { status: "applied" };
      break;
    case "documents": {
      if (input.kind === "personality") {
        const person = enabledPerson(input.query);
        if (person) result = { status: "found", encounter_enabled: true, ...person };
        break;
      }
      const passages = findPassages(input.query);
      if (passages.length) result = { status: "found", encounter_enabled: false, passages };
      break;
    }
    // The release has no approved image assets to return.
    case "visuals":
      break;
  }

  await db.query(`update public.b2c_journey_sessions set tool_calls = tool_calls + 1,
    tool_receipts = tool_receipts || $2::jsonb where conversation_id = $1`,
  [input.conversation_id, JSON.stringify(id ? { [id]: { digest, status: result.status } } : {})]);
  return { code: 200, ...result };
}
