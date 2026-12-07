import { randomUUID } from "node:crypto";
import type { Pool, PoolClient } from "pg";
import { z } from "zod";
import {
  brainCoachAssignmentIntentSchema,
  compileBrainCoachAssignment,
  type BrainCoachAssignmentIntent,
  type BrainCoachAssignmentStatus,
  type BrainCoachCompiledAssignment,
  type BrainCoachMode,
  type BrainCoachEligibleActivity,
} from "../../../shared/brainCoachAssignment.js";
import { loadBrainCoachAssignmentInventory } from "./assignmentEligibility.js";

const ASSIGNMENT_PROGRAM_PREFIX = "bca_";

type Queryable = Pick<Pool, "query"> | Pick<PoolClient, "query">;

const assignmentMetadataSchema = z.object({
  id: z.string().uuid(),
  version: z.number().int().positive(),
  createdAt: z.string().datetime(),
  mode: z.enum(["touch", "voice"]),
  previewStatus: z.enum(["green", "amber", "red"]),
  intent: brainCoachAssignmentIntentSchema,
}).strict();

export type BrainCoachAssignmentVersionState = "active" | "paused" | "closed";

export type BrainCoachAssignmentVersion = {
  assignmentId: string;
  version: number;
  createdAt: string;
  lastActivatedAt: string;
  state: BrainCoachAssignmentVersionState;
  previewStatus: BrainCoachAssignmentStatus;
  intent: BrainCoachAssignmentIntent;
  programs: Partial<Record<BrainCoachMode, string>>;
};

export type BrainCoachAssignmentProgramInsert = {
  key: string;
  name: string;
  mode: BrainCoachMode;
  modes: BrainCoachMode[];
  slots: Array<Record<string, unknown>>;
  sessionsWeek: number;
  sessionTarget: number;
  minutes: number;
  signatureActivityKey: string;
  needsScreen: boolean;
};

export class BrainCoachAssignmentVersionError extends Error {
  constructor(readonly status: number, message: string, readonly preview?: BrainCoachCompiledAssignment) {
    super(message);
  }
}

function modeCode(mode: BrainCoachMode) {
  return mode === "touch" ? "t" : "v";
}

export function buildBrainCoachAssignmentPrograms(input: {
  assignmentId: string;
  version: number;
  createdAt: string;
  preview: BrainCoachCompiledAssignment;
}): BrainCoachAssignmentProgramInsert[] {
  const compactId = input.assignmentId.replaceAll("-", "");
  const programs: BrainCoachAssignmentProgramInsert[] = [];

  for (const mode of ["touch", "voice"] as const) {
    const compiled = input.preview.modes[mode];
    if (!compiled || compiled.status === "red" || compiled.slots.length === 0) continue;
    const assignment = {
      id: input.assignmentId,
      version: input.version,
      createdAt: input.createdAt,
      mode,
      previewStatus: input.preview.status,
      intent: input.preview.intent,
    };
    const slots = compiled.slots.map((slot) => {
      if (mode === "voice" && !slot.contentItemIds?.length) {
        throw new BrainCoachAssignmentVersionError(
          409,
          "Voice assignments require an explicit released content allowlist",
          input.preview,
        );
      }
      return {
        kind: "activity",
        activityKey: slot.activityKey,
        level: slot.level,
        contentVersion: slot.contentVersion,
        deliveryMode: mode === "voice" ? "voice" : "screen",
        ...(mode === "voice" ? { contentItemIds: [...slot.contentItemIds!] } : {}),
        assignment,
      };
    });
    programs.push({
      key: `${ASSIGNMENT_PROGRAM_PREFIX}${input.version}_${compactId}_${modeCode(mode)}`,
      name: `Brain Coach assignment v${input.version} — ${mode === "voice" ? "Voice" : "Touch"}`,
      mode,
      modes: [mode],
      slots,
      sessionsWeek: input.preview.intent.cadence.sessionsPerWeek,
      sessionTarget: input.preview.intent.cadence.sessionsPerWeek,
      minutes: input.preview.intent.session.targetMinutes,
      signatureActivityKey: compiled.slots[0]!.activityKey,
      needsScreen: mode === "touch",
    });
  }

  if (!programs.length) throw new BrainCoachAssignmentVersionError(409, "No valid Brain Coach program can be activated", input.preview);
  if (programs.length === 2) {
    const [touch, voice] = programs;
    return [{
      key: `${ASSIGNMENT_PROGRAM_PREFIX}${input.version}_${compactId}_e`,
      name: `Brain Coach assignment v${input.version} — Touch or Voice`,
      mode: "touch",
      modes: ["touch", "voice"],
      slots: [...touch!.slots, ...voice!.slots],
      sessionsWeek: input.preview.intent.cadence.sessionsPerWeek,
      sessionTarget: input.preview.intent.cadence.sessionsPerWeek,
      minutes: input.preview.intent.session.targetMinutes,
      signatureActivityKey: touch!.signatureActivityKey,
      needsScreen: true,
    }];
  }
  return programs;
}

function metadataFromSlots(value: unknown) {
  if (!Array.isArray(value) || !value.length) return [];
  const found = new Map<BrainCoachMode, z.infer<typeof assignmentMetadataSchema>>();
  for (const raw of value) {
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) continue;
    const parsed = assignmentMetadataSchema.safeParse((raw as Record<string, unknown>).assignment);
    if (parsed.success && !found.has(parsed.data.mode)) found.set(parsed.data.mode, parsed.data);
  }
  return [...found.values()];
}

export async function listBrainCoachAssignmentVersions(
  database: Queryable,
  profileId: string,
): Promise<BrainCoachAssignmentVersion[]> {
  const result = await database.query(`
    select distinct on (mp.program_key)
           mp.program_key,mp.state,mp.started_at,mp.ended_at,p.slots
      from public.bc_member_programs mp
      join public.bc_programs p on p.key=mp.program_key
     where mp.profile_id=$1 and left(mp.program_key,$2)=$3
     order by mp.program_key,mp.started_at desc,mp.id desc
  `, [profileId, ASSIGNMENT_PROGRAM_PREFIX.length, ASSIGNMENT_PROGRAM_PREFIX]);

  const grouped = new Map<string, BrainCoachAssignmentVersion>();
  for (const row of result.rows) {
    for (const metadata of metadataFromSlots(row.slots)) {
      const current = grouped.get(metadata.id);
      const rowState: BrainCoachAssignmentVersionState = row.state === "active"
        ? "active"
        : row.state === "paused" ? "paused" : "closed";
      const activatedAt = new Date(row.started_at).toISOString();
      if (!current) {
        grouped.set(metadata.id, {
          assignmentId: metadata.id,
          version: metadata.version,
          createdAt: metadata.createdAt,
          lastActivatedAt: activatedAt,
          state: rowState,
          previewStatus: metadata.previewStatus,
          intent: metadata.intent,
          programs: { [metadata.mode]: row.program_key },
        });
        continue;
      }
      current.programs[metadata.mode] = row.program_key;
      if (activatedAt > current.lastActivatedAt) current.lastActivatedAt = activatedAt;
      if (rowState === "active" || (rowState === "paused" && current.state === "closed")) current.state = rowState;
    }
  }

  return [...grouped.values()].sort((a, b) => b.version - a.version);
}

function assertActivatable(preview: BrainCoachCompiledAssignment, acknowledgeAmber: boolean) {
  if (preview.status === "red") {
    throw new BrainCoachAssignmentVersionError(409, "This Brain Coach assignment is blocked", preview);
  }
  if (preview.status === "amber" && !acknowledgeAmber) {
    throw new BrainCoachAssignmentVersionError(409, "Acknowledge the Brain Coach assignment warnings before activation", preview);
  }
}

async function closeCurrentAssignmentEnrollments(client: Queryable, profileId: string) {
  await client.query(`
    update public.bc_member_programs
       set state='closed',ended_at=coalesce(ended_at,now())
     where profile_id=$1 and state in ('active','paused')
  `, [profileId]);
}

function languageMatches(candidate: string, requested: string) {
  const available = candidate.toLowerCase();
  const desired = requested.toLowerCase();
  return available === "*" || available === desired || available === desired.split("-")[0];
}

async function revalidatePinnedPrograms(
  client: Queryable,
  target: BrainCoachAssignmentVersion,
  inventory: BrainCoachEligibleActivity[],
  preview: BrainCoachCompiledAssignment,
): Promise<BrainCoachCompiledAssignment> {
  const programKeys = [...new Set(Object.values(target.programs).filter((value): value is string => Boolean(value)))];
  const result = await client.query(`
    select key,slots
      from public.bc_programs
     where key=any($1::text[]) and is_active=true
  `, [programKeys]);
  const rows = new Map(result.rows.map((row) => [String(row.key), row]));
  const unavailable: string[] = [];

  for (const [mode, programKey] of Object.entries(target.programs) as Array<[BrainCoachMode, string | undefined]>) {
    if (!programKey) continue;
    const row = rows.get(programKey);
    if (!row || !Array.isArray(row.slots)) {
      unavailable.push(`${mode} program`);
      continue;
    }
    for (const rawSlot of row.slots) {
      if (!rawSlot || typeof rawSlot !== "object" || Array.isArray(rawSlot)) {
        unavailable.push(`${mode} program slot`);
        continue;
      }
      const slot = rawSlot as Record<string, unknown>;
      const deliveryMode = slot.deliveryMode === "voice" ? "voice" : slot.deliveryMode === "screen" ? "touch" : null;
      if (deliveryMode && deliveryMode !== mode) continue;
      const activityKey = typeof slot.activityKey === "string" ? slot.activityKey : "";
      const contentVersion = typeof slot.contentVersion === "string" ? slot.contentVersion : "";
      const level = Number(slot.level);
      const eligibleEntry = inventory.find((entry) =>
        entry.active
        && entry.released
        && entry.releasedContentCount > 0
        && entry.mode === mode
        && entry.activityKey === activityKey
        && entry.contentVersion === contentVersion
        && entry.level === level
        && languageMatches(entry.language, target.intent.language));
      const contentItemIds = Array.isArray(slot.contentItemIds)
        ? slot.contentItemIds.filter((id): id is string => typeof id === "string")
        : [];
      const releasedIds = new Set(eligibleEntry?.releasedContentItemIds ?? []);
      const pinsEligible = mode !== "voice" || (
        contentItemIds.length > 0
        && contentItemIds.length === new Set(contentItemIds).size
        && contentItemIds.every((id) => releasedIds.has(id))
      );
      if (!eligibleEntry || !pinsEligible) unavailable.push(`${mode}:${activityKey || "unknown"}@${contentVersion || "unknown"}/level-${level || "unknown"}`);
    }
  }

  if (!unavailable.length) return preview;
  return {
    ...preview,
    status: "red",
    issues: [
      ...preview.issues,
      ...unavailable.map((selection) => ({
        severity: "blocker" as const,
        code: "released_slot_unavailable" as const,
        message: `${selection} is no longer an active released selection`,
      })),
    ],
  };
}

async function insertEnrollment(
  client: Queryable,
  input: { profileId: string; programKey: string; state: "active" | "paused"; actorUserId: string },
) {
  await client.query(`
    insert into public.bc_member_programs(profile_id,program_key,state,assigned_by)
    values($1,$2,$3,$4)
  `, [input.profileId, input.programKey, input.state, input.actorUserId]);
}

async function transaction<T>(pool: Pool, work: (client: PoolClient) => Promise<T>): Promise<T> {
  const client = await pool.connect();
  try {
    await client.query("begin");
    const result = await work(client);
    await client.query("commit");
    return result;
  } catch (error) {
    await client.query("rollback");
    throw error;
  } finally {
    client.release();
  }
}

export async function activateBrainCoachAssignment(
  pool: Pool,
  input: {
    profileId: string;
    actorUserId: string;
    intent: BrainCoachAssignmentIntent;
    acknowledgeAmber?: boolean;
    assignmentId?: string;
    now?: Date;
  },
): Promise<{ assignment: BrainCoachAssignmentVersion; preview: BrainCoachCompiledAssignment }> {
  const intent = brainCoachAssignmentIntentSchema.parse(input.intent);
  return transaction(pool, async (client) => {
    await client.query("select pg_advisory_xact_lock(hashtextextended($1,0))", [`brain-coach-assignment:${input.profileId}`]);
    const inventory = await loadBrainCoachAssignmentInventory(client as PoolClient);
    const preview = compileBrainCoachAssignment(intent, inventory);
    assertActivatable(preview, input.acknowledgeAmber === true);

    const history = await listBrainCoachAssignmentVersions(client, input.profileId);
    const version = Math.max(0, ...history.map((entry) => entry.version)) + 1;
    const assignmentId = input.assignmentId ?? randomUUID();
    const createdAt = (input.now ?? new Date()).toISOString();
    const programs = buildBrainCoachAssignmentPrograms({ assignmentId, version, createdAt, preview });

    for (const program of programs) {
      await client.query(`
        insert into public.bc_programs
          (key,name,slots,sessions_week,session_target,minutes,ramp_weeks,signature_activity_key,needs_screen,check_every,is_active)
        values($1,$2,$3::jsonb,$4,$5,$6,2,$7,$8,4,true)
      `, [
        program.key,
        program.name,
        JSON.stringify(program.slots),
        program.sessionsWeek,
        program.sessionTarget,
        program.minutes,
        program.signatureActivityKey,
        program.needsScreen,
      ]);
    }

    await closeCurrentAssignmentEnrollments(client, input.profileId);
    const state = intent.paused ? "paused" : "active";
    for (const program of programs) {
      await insertEnrollment(client, {
        profileId: input.profileId,
        programKey: program.key,
        state,
        actorUserId: input.actorUserId,
      });
    }

    return {
      preview,
      assignment: {
        assignmentId,
        version,
        createdAt,
        lastActivatedAt: createdAt,
        state,
        previewStatus: preview.status,
        intent,
        programs: Object.fromEntries(programs.flatMap((program) => program.modes.map((mode) => [mode, program.key]))),
      },
    };
  });
}

export async function rollbackBrainCoachAssignment(
  pool: Pool,
  input: {
    profileId: string;
    actorUserId: string;
    assignmentId: string;
    acknowledgeAmber?: boolean;
  },
): Promise<{ assignment: BrainCoachAssignmentVersion; preview: BrainCoachCompiledAssignment }> {
  return transaction(pool, async (client) => {
    await client.query("select pg_advisory_xact_lock(hashtextextended($1,0))", [`brain-coach-assignment:${input.profileId}`]);
    const history = await listBrainCoachAssignmentVersions(client, input.profileId);
    const target = history.find((entry) => entry.assignmentId === input.assignmentId);
    if (!target) throw new BrainCoachAssignmentVersionError(404, "Brain Coach assignment version not found");

    const inventory = await loadBrainCoachAssignmentInventory(client as PoolClient);
    const compiled = compileBrainCoachAssignment(target.intent, inventory);
    const preview = await revalidatePinnedPrograms(client, target, inventory, compiled);
    assertActivatable(preview, input.acknowledgeAmber === true);
    await closeCurrentAssignmentEnrollments(client, input.profileId);
    const state = target.intent.paused ? "paused" : "active";
    for (const programKey of new Set(Object.values(target.programs))) {
      if (!programKey) continue;
      await insertEnrollment(client, { profileId: input.profileId, programKey, state, actorUserId: input.actorUserId });
    }

    return {
      preview,
      assignment: {
        ...target,
        state,
        previewStatus: preview.status,
        lastActivatedAt: new Date().toISOString(),
      },
    };
  });
}
