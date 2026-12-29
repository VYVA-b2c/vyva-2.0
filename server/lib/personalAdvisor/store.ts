import type {
  AdvisorCalculation, AdvisorCategory, AdvisorComparison, AdvisorLanguage, AdvisorSettings, AdvisorTopic,
} from "../../../shared/personalAdvisor.js";
import type { DocumentHelpReading } from "../../../shared/documentHelpReading.js";
import { ADVISOR_SESSION_MINUTES } from "./credentials.js";

// eslint-disable-next-line @typescript-eslint/no-explicit-any -- rows are shaped by each query below
export type Queryable = { query: (text: string, values?: unknown[]) => Promise<{ rows: any[]; rowCount?: number | null }> };
export type AdvisorOwner =
  | { realm: "b2c"; profileId: string }
  | { realm: "b2b"; organisationId: string; workspaceId: string; personId: string; actorId: string; jti: string };
export type AdvisorSession = {
  id: string; realm: "b2c" | "b2b"; profile_id: string | null; topics: AdvisorTopic[];
  calculation: AdvisorCalculation | null; document: DocumentHelpReading | null;
};
const COMPARISON_LIMIT = 20;
export const ADVISOR_DAILY_SESSIONS = 20;

export async function loadSettings(db: Queryable, profileId: string): Promise<AdvisorSettings | null> {
  const { rows: [row] } = await db.query("select * from personal_advisor_preferences where profile_id = $1", [profileId]);
  return row ? {
    topics: row.topics, language: row.language, country: row.country, remember: row.consent_at !== null,
    budget: row.budget, priorities: row.priorities, practicalNeeds: row.practical_needs,
  } : null;
}

/** Withdrawing consent removes the remembered preferences in the same statement. */
export async function saveSettings(db: Queryable, profileId: string, actorId: string, settings: AdvisorSettings) {
  await db.query(
    `insert into personal_advisor_preferences (profile_id, topics, language, country, budget, priorities, practical_needs, consent_at, consent_by)
     values ($1, $2::jsonb, $3, $4, $5, $6::jsonb, $7, case when $8 then now() end, case when $8 then $9 end)
     on conflict (profile_id) do update set
       topics = excluded.topics, language = excluded.language, country = excluded.country, budget = excluded.budget,
       priorities = excluded.priorities, practical_needs = excluded.practical_needs,
       consent_at = case when $8 then coalesce(personal_advisor_preferences.consent_at, now()) end,
       consent_by = case when $8 then coalesce(personal_advisor_preferences.consent_by, $9) end,
       updated_at = now()`,
    [profileId, JSON.stringify(settings.topics), settings.language, settings.country, settings.budget,
      JSON.stringify(settings.priorities), settings.practicalNeeds, settings.remember, actorId],
  );
}

/** Returns null when the person has reached today's limit or a bridge token is replayed. */
export async function createSession(db: Queryable, owner: AdvisorOwner, language: AdvisorLanguage, topics: AdvisorTopic[]) {
  // Letters and figures are only needed during the conversation.
  await db.query("update personal_advisor_sessions set document = null, calculation = null where expires_at < now() and (document is not null or calculation is not null)");
  const b2b = owner.realm === "b2b" ? owner : null;
  const { rows: [row] } = await db.query(
    `insert into personal_advisor_sessions (realm, profile_id, organisation_id, workspace_id, person_id, actor_id, bridge_jti, language, topics, expires_at)
     select $1, $2, $3, $4, $5, $6, $7, $8, $9::jsonb, now() + make_interval(mins => $10)
     where (select count(*) from personal_advisor_sessions where created_at > now() - interval '1 day' and realm = $1
       and profile_id is not distinct from $2 and workspace_id is not distinct from $4 and person_id is not distinct from $5) < $11
     on conflict (bridge_jti) do nothing
     returning id, expires_at`,
    [owner.realm, owner.realm === "b2c" ? owner.profileId : null, b2b?.organisationId ?? null, b2b?.workspaceId ?? null,
      b2b?.personId ?? null, b2b?.actorId ?? null, b2b?.jti ?? null, language, JSON.stringify(topics),
      ADVISOR_SESSION_MINUTES, ADVISOR_DAILY_SESSIONS],
  );
  return row ? { id: row.id as string, expiresAt: new Date(row.expires_at) } : null;
}

/** The first tool call ties the session to its conversation. Any other conversation is then refused. */
export async function bindSession(db: Queryable, sessionId: string, conversationId: string): Promise<AdvisorSession | "ended" | "other_conversation"> {
  const { rows: [row] } = await db.query(
    `update personal_advisor_sessions set conversation_id = $2
     where id = $1 and ended_at is null and expires_at > now() and (conversation_id is null or conversation_id = $2)
       and not exists (select 1 from personal_advisor_sessions other where other.conversation_id = $2 and other.id <> $1)
     returning id, realm, profile_id, topics, calculation, document`,
    [sessionId, conversationId],
  );
  if (row) return row;
  const { rows: [open] } = await db.query("select 1 from personal_advisor_sessions where id = $1 and ended_at is null and expires_at > now()", [sessionId]);
  return open ? "other_conversation" : "ended";
}

export async function endSession(db: Queryable, sessionId: string, profileId: string) {
  await db.query("update personal_advisor_sessions set ended_at = now(), document = null, calculation = null where id = $1 and profile_id = $2 and ended_at is null", [sessionId, profileId]);
}

export async function sessionIsOpen(db: Queryable, sessionId: string, profileId: string) {
  const { rows } = await db.query("select 1 from personal_advisor_sessions where id = $1 and profile_id = $2 and ended_at is null and expires_at > now()", [sessionId, profileId]);
  return rows.length === 1;
}

export async function saveDocument(db: Queryable, sessionId: string, profileId: string, reading: DocumentHelpReading) {
  const { rowCount } = await db.query(
    "update personal_advisor_sessions set document = $3::jsonb where id = $1 and profile_id = $2 and ended_at is null and expires_at > now()",
    [sessionId, profileId, JSON.stringify(reading)],
  );
  return rowCount === 1;
}

export async function saveCalculation(db: Queryable, sessionId: string, calculation: AdvisorCalculation) {
  await db.query("update personal_advisor_sessions set calculation = $2::jsonb where id = $1 and ended_at is null", [sessionId, JSON.stringify(calculation)]);
}

export async function saveComparison(db: Queryable, input: {
  profileId: string; sessionId: string; key: string; title: string; category: AdvisorCategory; language: AdvisorLanguage;
  content: AdvisorComparison["content"];
}) {
  const { rows: [row] } = await db.query(
    `insert into personal_advisor_comparisons (profile_id, session_id, idempotency_key, title, category, language, content, expires_at)
     values ($1, $2, $3, $4, $5, $6, $7::jsonb, now() + interval '6 months')
     on conflict (idempotency_key) do update set idempotency_key = excluded.idempotency_key
     returning id`,
    [input.profileId, input.sessionId, input.key, input.title, input.category, input.language, JSON.stringify(input.content)],
  );
  return row.id as string;
}

export async function listComparisons(db: Queryable, profileId: string): Promise<AdvisorComparison[]> {
  const { rows } = await db.query(
    `select id, title, category, content, created_at from personal_advisor_comparisons
     where profile_id = $1 and expires_at > now() order by created_at desc limit ${COMPARISON_LIMIT}`, [profileId]);
  return rows.map((row) => ({ id: row.id, title: row.title, category: row.category, content: row.content, createdAt: new Date(row.created_at).toISOString() }));
}

export async function deleteComparison(db: Queryable, profileId: string, id: string) {
  const { rowCount } = await db.query("delete from personal_advisor_comparisons where id = $1 and profile_id = $2", [id, profileId]);
  return rowCount === 1;
}

/** For the account export. Before the migration there is nothing to export. */
export async function exportAdvisorData(db: Queryable, profileId: string) {
  try {
    const [preferences, comparisons, sessions] = await Promise.all([
      db.query("select * from personal_advisor_preferences where profile_id = $1", [profileId]),
      db.query("select id, title, category, language, content, created_at, expires_at from personal_advisor_comparisons where profile_id = $1", [profileId]),
      db.query("select id, language, topics, created_at, ended_at from personal_advisor_sessions where profile_id = $1", [profileId]),
    ]);
    return { preferences: preferences.rows, comparisons: comparisons.rows, sessions: sessions.rows };
  } catch (error) {
    if ((error as { code?: string }).code === "42P01") return { preferences: [], comparisons: [], sessions: [] };
    throw error;
  }
}
