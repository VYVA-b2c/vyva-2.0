import type { Pool, PoolClient } from "pg";
import { normalizeContentLanguage } from "../../../../shared/brainCoachLanguage.js";
import type { BrainCoachStorage } from "./interface.js";
import type {
  Activity, ActivityRecency, Area, AreaLevel, ContentAsset, ContentItem, ContentServe, JsonObject,
  MemberContext, ProgramDefinition, CompletedAreaStep, SessionMode, SessionRecord, SessionStep, Slot,
} from "../core/types.js";

type Row = Record<string, unknown>;

function asDate(value: Date | string | null): Date | null {
  return value == null ? null : value instanceof Date ? value : new Date(value);
}
function activity(row: Row): Activity {
  return { key: row.key as string, area: row.area as Area, needsScreen: row.needs_screen as boolean,
    supportsScreen: row.supports_screen as boolean, isActive: row.is_active as boolean };
}
function content(row: Row): ContentItem {
  return {
    id: row.id as string, activityKey: row.activity_key as string, level: row.level as number,
    language: row.language as string | null, payload: (row.payload ?? {}) as JsonObject,
    contentVersion: row.content_version as string, isActive: row.is_active as boolean,
  };
}
function session(row: Row): SessionRecord {
  return {
    id: row.id as string, profileId: row.profile_id as string, memberProgramId: row.member_program_id as string,
    programKey: (row.program_key as string | undefined) ?? (row.metadata as { program_key?: string } | null)?.program_key ?? "",
    mode: row.mode as SessionMode, language: row.language as string, source: row.source as "program",
    clientResultId: row.client_result_id as string, startedAt: asDate(row.started_at as Date | string)!,
    completedAt: asDate(row.completed_at as Date | string | null), abandoned: row.abandoned as boolean,
  };
}
function step(row: Row): SessionStep {
  return {
    id: row.id as string, sessionId: row.session_id as string, stepIndex: row.step_index as number,
    activityKey: row.activity_key as string, area: row.area as Area, level: row.level as number,
    contentItemId: row.content_item_id as string | null, contentVersion: row.content_version as string | null,
    rawResponse: row.raw_response ?? null, accuracyPct: row.accuracy_pct == null ? null : Number(row.accuracy_pct),
    score: row.score == null ? null : Number(row.score),
    completed: row.completed as boolean, createdAt: asDate(row.created_at as Date | string)!,
  };
}
const SESSION_SELECT = `select s.*, coalesce(mp.program_key, s.metadata->>'program_key') as program_key
  from public.bc_sessions s left join public.bc_member_programs mp on mp.id = s.member_program_id`;
const STEP_SELECT = `select * from public.bc_session_steps`;

function programSlot(value: unknown): Slot | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const row = value as Record<string, unknown>;
  if (row.kind === "area" && ["memory", "words", "focus", "thinking", "calm"].includes(String(row.area))) {
    return {
      kind: "area",
      area: row.area as Area,
      ...(Number.isInteger(row.maxLevel) ? { maxLevel: Number(row.maxLevel) } : {}),
    };
  }
  if (row.kind !== "activity" || typeof row.activityKey !== "string" || !row.activityKey) return null;
  if (row.contentItemIds !== undefined && (!Array.isArray(row.contentItemIds)
    || !row.contentItemIds.length
    || row.contentItemIds.some((id) => typeof id !== "string" || !id))) return null;
  return {
    kind: "activity",
    activityKey: row.activityKey,
    ...(Number.isInteger(row.level) ? { level: Number(row.level) } : {}),
    ...(typeof row.contentVersion === "string" && row.contentVersion ? { contentVersion: row.contentVersion } : {}),
    ...(Array.isArray(row.contentItemIds) ? { contentItemIds: [...row.contentItemIds] as string[] } : {}),
    ...(row.deliveryMode === "screen" || row.deliveryMode === "voice" ? { deliveryMode: row.deliveryMode } : {}),
    ...(row.assignment && typeof row.assignment === "object" && !Array.isArray(row.assignment)
      ? { assignment: row.assignment as JsonObject }
      : {}),
  };
}

function program(row: Row): ProgramDefinition | null {
  const slots = Array.isArray(row.slots) ? row.slots.map(programSlot) : [];
  if (!slots.length || slots.some((slot) => !slot)) return null;
  const explicit = slots.find((slot): slot is Extract<Slot, { kind: "activity" }> => slot?.kind === "activity");
  return {
    key: row.key as string,
    name: row.name as string,
    slots: slots as Slot[],
    sessionsWeek: Number(row.sessions_week) || 1,
    sessionTarget: Number(row.session_target) || Number(row.sessions_week) || 1,
    minutes: Number(row.minutes) || 5,
    signatureActivityKey: (row.signature_activity_key as string | null) ?? explicit?.activityKey ?? "",
    needsScreen: row.needs_screen === true,
  };
}

export class PostgresBrainCoachStorage implements BrainCoachStorage {
  constructor(private readonly pool: Pool) {}

  async getMemberContext(profileId: string): Promise<MemberContext | null> {
    // bc_member_state may have no row yet for a member; profiles carries the
    // language. Absent state means the defaults in 1a: a screen, mixed mode.
    const result = await this.pool.query(`
      select p.id, p.language, p.language_preference,
             coalesce(ms.has_screen, true) as has_screen
        from public.profiles p
        left join public.bc_member_state ms on ms.profile_id = p.id
       where p.id = $1
    `, [profileId]);
    const row = result.rows[0];
    if (!row) return null;
    return {
      profileId: row.id as string,
      // profiles.language is dirty ("en", "English", "Spanish"); normalise or
      // the content query matches nothing. See shared/brainCoachLanguage.ts.
      language: normalizeContentLanguage(
        row.language_preference as string | null,
        row.language as string | null,
      ),
      hasScreen: row.has_screen as boolean,
    };
  }

  async getProgramDefinition(programKey: string): Promise<ProgramDefinition | null> {
    const result = await this.pool.query(`
      select key,name,slots,sessions_week,session_target,minutes,signature_activity_key,needs_screen
        from public.bc_programs
       where key=$1 and is_active=true
    `, [programKey]);
    return result.rows[0] ? program(result.rows[0]) : null;
  }

  async listContentAssets(ids: readonly string[]): Promise<ContentAsset[]> {
    if (!ids.length) return [];
    const result = await this.pool.query(`
      select id,activity_key,kind,attributes,labels,is_active
        from public.bc_content_assets where id = any($1::uuid[])
    `, [[...ids]]);
    return result.rows.map((row: Row): ContentAsset => ({
      id: row.id as string,
      activityKey: row.activity_key as string,
      kind: row.kind as string,
      attributes: (row.attributes ?? {}) as JsonObject,
      labels: (row.labels ?? {}) as Record<string, unknown>,
      isActive: row.is_active as boolean,
    }));
  }

  async getActivity(key: string): Promise<Activity | null> {
    const result = await this.pool.query(`select key,area,needs_screen,supports_screen,is_active from public.bc_activities where key=$1`, [key]);
    return result.rows[0] ? activity(result.rows[0]) : null;
  }
  async listActivitiesByArea(area: Area): Promise<Activity[]> {
    const result = await this.pool.query(`select key,area,needs_screen,supports_screen,is_active from public.bc_activities where area=$1 and is_active=true`, [area]);
    return result.rows.map(activity);
  }
  async getAreaLevel(profileId: string, area: Area): Promise<AreaLevel> {
    const result = await this.pool.query(`select level,updated_at from public.bc_member_area_levels where profile_id=$1 and area=$2`, [profileId, area]);
    return result.rows[0]
      ? { level: result.rows[0].level as number, updatedAt: asDate(result.rows[0].updated_at as Date | string) }
      : { level: 1, updatedAt: null };
  }
  async getLevelParams(activityKey: string, level: number): Promise<JsonObject> {
    const result = await this.pool.query(`select params from public.bc_activity_levels where activity_key=$1 and level=$2`, [activityKey, level]);
    if (!result.rows[0]) throw new Error(`Missing level parameters for ${activityKey} level ${level}`);
    return (result.rows[0].params ?? {}) as JsonObject;
  }
  async getActivityRecency(profileId: string, activityKeys: string[]): Promise<ActivityRecency[]> {
    if (!activityKeys.length) return [];
    const result = await this.pool.query(`
      select st.activity_key, max(st.created_at) as last_served_at
      from public.bc_session_steps st
      join public.bc_sessions s on s.id=st.session_id
      where s.profile_id=$1 and st.activity_key = any($2::text[])
      group by st.activity_key
    `, [profileId, activityKeys]);
    return result.rows.map((row) => ({ activityKey: row.activity_key as string, lastServedAt: asDate(row.last_served_at as Date | string | null) }));
  }
  async listContentItems(activityKey: string, level: number, language: string, contentVersion?: string): Promise<ContentItem[]> {
    const result = await this.pool.query(`
      select id,activity_key,level,language,payload,content_version,is_active
      from public.bc_content_items
      where activity_key=$1 and level=$2 and is_active=true and (language=$3 or language is null)
        and ($4::text is null or content_version=$4)
    `, [activityKey, level, language, contentVersion ?? null]);
    return result.rows.map(content);
  }
  async listContentServes(profileId: string, activityKey: string, level: number): Promise<ContentServe[]> {
    const result = await this.pool.query(`
      select st.content_item_id, st.created_at
      from public.bc_session_steps st join public.bc_sessions s on s.id=st.session_id
      where s.profile_id=$1 and st.activity_key=$2 and st.level=$3 and st.content_item_id is not null
      order by st.created_at
    `, [profileId, activityKey, level]);
    return result.rows.map((row) => ({ contentItemId: row.content_item_id as string, servedAt: asDate(row.created_at as Date | string)! }));
  }
  async getActiveMemberProgramId(profileId: string, programKey: string): Promise<string | null> {
    const result = await this.pool.query(`
      select mp.id from public.bc_member_programs mp
      join public.bc_programs p on p.key=mp.program_key and p.is_active=true
      where mp.profile_id=$1 and mp.program_key=$2 and mp.state='active'
    `, [profileId, programKey]);
    return (result.rows[0]?.id as string | undefined) ?? null;
  }
  async getSessionByClientResult(profileId: string, clientResultId: string): Promise<SessionRecord | null> {
    const result = await this.pool.query(`${SESSION_SELECT} where s.profile_id=$1 and s.client_result_id=$2`, [profileId, clientResultId]);
    return result.rows[0] ? session(result.rows[0]) : null;
  }
  async createSession(input: {
    profile: MemberContext; memberProgramId: string; program: ProgramDefinition;
    mode: SessionMode; clientResultId: string;
  }): Promise<SessionRecord> {
    const result = await this.pool.query(`
      insert into public.bc_sessions
        (profile_id,member_program_id,mode,channel,source,language,client_result_id,metadata)
      values ($1,$2,$3,$4,'program',$5,$6,jsonb_build_object('program_key',$7::text))
      on conflict (profile_id,client_result_id) where client_result_id is not null do nothing
      returning *
    `, [input.profile.profileId, input.memberProgramId, input.mode,
      input.mode === "voice" ? "phone" : "in_app", input.profile.language,
      input.clientResultId, input.program.key]);
    if (result.rows[0]) return session({ ...result.rows[0], program_key: input.program.key });
    const existing = await this.getSessionByClientResult(input.profile.profileId, input.clientResultId);
    if (!existing) throw new Error("Session deduplication conflict could not be resolved");
    return existing;
  }
  async getSession(sessionId: string): Promise<SessionRecord | null> {
    const result = await this.pool.query(`${SESSION_SELECT} where s.id=$1`, [sessionId]);
    return result.rows[0] ? session(result.rows[0]) : null;
  }
  async listSessionSteps(sessionId: string): Promise<SessionStep[]> {
    const result = await this.pool.query(`${STEP_SELECT} where session_id=$1 order by step_index`, [sessionId]);
    return result.rows.map(step);
  }
  async getSessionStep(sessionId: string, stepIndex: number): Promise<SessionStep | null> {
    const result = await this.pool.query(`${STEP_SELECT} where session_id=$1 and step_index=$2`, [sessionId, stepIndex]);
    return result.rows[0] ? step(result.rows[0]) : null;
  }
  async getContentItem(id: string): Promise<ContentItem | null> {
    const result = await this.pool.query(`
      select id,activity_key,level,language,payload,content_version,is_active
      from public.bc_content_items where id=$1
    `, [id]);
    return result.rows[0] ? content(result.rows[0]) : null;
  }
  async createSessionStep(input: Omit<SessionStep, "id" | "createdAt">): Promise<SessionStep> {
    const result = await this.pool.query(`
      insert into public.bc_session_steps
        (session_id,step_index,activity_key,area,level,content_item_id,content_version,
         raw_response,accuracy_pct,completed)
      values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)
      on conflict (session_id,step_index) do nothing
      returning *
    `, [input.sessionId,input.stepIndex,input.activityKey,input.area,input.level,
      input.contentItemId,input.contentVersion,input.rawResponse,input.accuracyPct,input.completed]);
    if (result.rows[0]) return step(result.rows[0]);
    const existing = await this.getSessionStep(input.sessionId, input.stepIndex);
    if (!existing) throw new Error("Session-step insert conflict could not be resolved");
    return existing;
  }
  async recordSessionStep(input: {
    sessionId: string; stepIndex: number; rawResponse: unknown;
    accuracyPct: number | null; score?: number | null;
  }): Promise<{ step: SessionStep; newlyCompleted: boolean }> {
    const result = await this.pool.query(`
      update public.bc_session_steps
         set raw_response=$3::jsonb, accuracy_pct=$4, score=$5, completed=true
       where session_id=$1 and step_index=$2 and completed=false
      returning *
    `, [input.sessionId,input.stepIndex,JSON.stringify(input.rawResponse),input.accuracyPct,input.score ?? null]);
    if (result.rows[0]) return { step: step(result.rows[0]), newlyCompleted: true };
    const existing = await this.getSessionStep(input.sessionId, input.stepIndex);
    if (!existing) throw new Error("Session step does not exist");
    return { step: existing, newlyCompleted: false };
  }
  async completeSession(sessionId: string): Promise<{ session: SessionRecord; newlyCompleted: boolean }> {
    const client: PoolClient = await this.pool.connect();
    let newlyCompleted = false;
    try {
      await client.query("begin");
      const changed = await client.query(`
        update public.bc_sessions
        set completed_at=now(), duration_seconds=greatest(0,floor(extract(epoch from (now()-started_at)))::integer)
        where id=$1 and completed_at is null and abandoned=false
        returning member_program_id
      `, [sessionId]);
      if (changed.rows[0]) {
        newlyCompleted = true;
        if (changed.rows[0].member_program_id) {
          await client.query(`
            update public.bc_member_programs
            set sessions_completed=sessions_completed+1
            where id=$1
          `, [changed.rows[0].member_program_id as string]);
        }
      }
      await client.query("commit");
    } catch (error) {
      await client.query("rollback");
      throw error;
    } finally {
      client.release();
    }
    const saved = await this.getSession(sessionId);
    if (!saved) throw new Error("Session does not exist");
    return { session: saved, newlyCompleted };
  }
  async abandonSession(sessionId: string): Promise<SessionRecord> {
    await this.pool.query(`update public.bc_sessions set abandoned=true where id=$1 and completed_at is null`, [sessionId]);
    const saved = await this.getSession(sessionId);
    if (!saved) throw new Error("Session does not exist");
    return saved;
  }
  async getLastCompletedSteps(profileId: string, area: Area, limit: number): Promise<CompletedAreaStep[]> {
    const result = await this.pool.query(`
      select st.area, st.accuracy_pct, st.created_at
      from public.bc_session_steps st join public.bc_sessions s on s.id=st.session_id
      where s.profile_id=$1 and st.area=$2 and st.completed=true
      order by st.created_at desc limit $3
    `, [profileId,area,limit]);
    return result.rows.map((row) => ({
      area: row.area as Area, accuracyPct: row.accuracy_pct == null ? null : Number(row.accuracy_pct), createdAt: asDate(row.created_at as Date | string)!,
    }));
  }
  async setAreaLevel(profileId: string, area: Area, level: number): Promise<void> {
    await this.pool.query(`
      insert into public.bc_member_area_levels(profile_id,area,level,updated_at)
      values($1,$2,$3,now())
      on conflict(profile_id,area) do update set level=excluded.level,updated_at=now()
    `, [profileId,area,level]);
  }
}
