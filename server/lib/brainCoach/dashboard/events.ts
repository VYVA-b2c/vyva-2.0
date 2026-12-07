import type { Pool } from "pg";

/**
 * Stage evidence only a voice client can supply. The engine itself records
 * start, steps, scores, completion and abandonment (via triggers, migration 0125);
 * these are the extra stages the dashboard may show as "listening", "answering"
 * or a technical issue. Anything else is rejected.
 */
export const MEMBER_REPORTABLE = ["listening", "answering", "transcription_failed", "disconnected", "reconnected"] as const;
export type MemberEventType = (typeof MEMBER_REPORTABLE)[number];
export const DEVICE_TYPES = ["ios", "android", "web", "phone"] as const;
const MAX_FUTURE_MS = 2 * 60_000;
const MAX_PAST_MS = 24 * 3_600_000;

export interface ValidEvent {
  clientEventId: string; type: MemberEventType; occurredAt: Date; deviceType: string | null; stepIndex: number | null;
}

export function validateMemberEvent(body: unknown, now = new Date()): ValidEvent | { error: string } {
  const b = (body ?? {}) as Record<string, unknown>;
  const id = typeof b.client_event_id === "string" ? b.client_event_id.trim() : "";
  if (!/^[A-Za-z0-9_-]{8,64}$/.test(id)) return { error: "client_event_id must be 8–64 URL-safe characters" };
  if (!MEMBER_REPORTABLE.includes(b.type as MemberEventType)) return { error: "type is not a reportable stage" };
  // Reject anything that smuggles content: only whitelisted keys are read.
  const at = b.occurred_at == null ? now : new Date(String(b.occurred_at));
  if (Number.isNaN(at.getTime())) return { error: "occurred_at is not a valid time" };
  if (at.getTime() - now.getTime() > MAX_FUTURE_MS) return { error: "occurred_at is in the future" };
  if (now.getTime() - at.getTime() > MAX_PAST_MS) return { error: "occurred_at is too old" };
  const dev = typeof b.device_type === "string" ? b.device_type.toLowerCase() : null;
  const stepIndex = Number.isInteger(b.step_index) && (b.step_index as number) >= 0 && (b.step_index as number) < 50 ? (b.step_index as number) : null;
  return {
    clientEventId: id, type: b.type as MemberEventType, occurredAt: at,
    deviceType: dev ? ((DEVICE_TYPES as readonly string[]).includes(dev) ? dev : "other") : null, stepIndex,
  };
}

/**
 * Idempotent: the same (session, client_event_id) is written once. Ownership
 * is checked in SQL so another member's session id behaves exactly like a
 * missing one.
 */
export async function ingestMemberEvent(
  pool: Pool, callerProfileId: string, sessionId: string, ev: ValidEvent, voicePracticeOnly = false,
): Promise<"accepted" | "duplicate" | "not_found" | "closed"> {
  const c = await pool.connect();
  try {
    await c.query("begin");
    const filter = voicePracticeOnly ? " and mode='voice' and metadata->>'voice_api'='v1'" : "";
    const s = await c.query("select completed_at, abandoned, mode, device_type from public.bc_sessions where id = $1 and profile_id = $2" + filter + " for update",[sessionId,callerProfileId]);
    let outcome: "accepted" | "duplicate" | "not_found" | "closed";
    if (!s.rows[0]) outcome = "not_found";
    else {
      const key = "client:" + sessionId + ":" + ev.clientEventId;
      const before = await c.query("select 1 from public.bc_session_events where event_key=$1",[key]);
      if (before.rowCount) outcome = "duplicate";
      else if (s.rows[0].completed_at || s.rows[0].abandoned) outcome = "closed";
      else {
        // Keep the device recorded at start. Legacy sessions can fill it once.
        if (ev.deviceType && !s.rows[0].device_type) await c.query("update public.bc_sessions set device_type=$2 where id=$1 and device_type is null",[sessionId,ev.deviceType]);
        let activity: string | null = null; let level: number | null = null;
        if (ev.stepIndex != null) {
          const st = await c.query("select activity_key,level from public.bc_session_steps where session_id=$1 and step_index=$2",[sessionId,ev.stepIndex]);
          activity=st.rows[0]?.activity_key??null; level=st.rows[0]?.level??null;
        }
        await c.query("select public.bc_emit_event($1,$2::uuid,$3,$4,$5,$6,$7)",[key,sessionId,ev.type,ev.stepIndex,activity,level,ev.occurredAt]);
        outcome="accepted";
      }
    }
    await c.query("commit"); return outcome;
  } catch (error) { await c.query("rollback"); throw error; } finally { c.release(); }
}
