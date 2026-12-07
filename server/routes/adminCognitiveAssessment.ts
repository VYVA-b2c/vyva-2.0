import { Router, type Request, type Response } from "express";
import { z } from "zod";
import { pool } from "../db.js";
import {
  parseBulkUploadJson,
  validateBulkUploadItems,
  type BulkUploadContentType,
  type BulkUploadInsertRow,
  type BulkUploadInsertTable,
  type BulkUploadLanguage,
} from "../../shared/contentBulkUpload.js";
import { loadCognitiveAssessmentReadiness } from "../lib/cognitiveAssessmentReadiness.js";
import { dispatchCommunicationsByIds } from "../services/communicationDispatcher.js";
import { queueCognitiveAssessmentTestReminder } from "../services/cognitiveAssessmentReminders.js";

const bulkUploadBodySchema = z.object({
  contentType: z.enum([
    "cc_story_recall",
    "cc_similarities",
  ]),
  language: z.enum(["es", "de", "en", "fr", "pt"]),
  jsonText: z.string().min(1),
  skipAdminReview: z.boolean().optional().default(false),
});

const testReminderBodySchema = z.object({
  userId: z.string().min(1),
});

const BULK_UPLOAD_COLUMNS: Record<BulkUploadInsertTable, readonly string[]> = {
  cc_item_bank: [
    "task_definition_id",
    "content",
    "language",
    "difficulty_tier",
    "source",
    "reviewed_at",
    "reviewed_by",
    "rejected",
    "is_active",
  ],
};

function reviewerFor(req: Request) {
  return String(req.user?.email ?? req.user?.id ?? "admin");
}

function quoteBulkUploadIdentifier(value: string) {
  if (!/^[a-z_][a-z0-9_]*$/i.test(value)) throw new Error("Invalid SQL identifier.");
  return `"${value}"`;
}

function redactPreviewRows(rows: ReturnType<typeof validateBulkUploadItems>) {
  return {
    totalItems: rows.totalItems,
    validCount: rows.validItems.length,
    invalidItems: rows.invalidItems,
  };
}

function databaseErrorMessage(error: unknown) {
  if (!error || typeof error !== "object") return "Bulk content upload failed.";
  const { code, constraint, column, detail, message } = error as {
    code?: unknown;
    constraint?: unknown;
    column?: unknown;
    detail?: unknown;
    message?: unknown;
  };

  if (typeof column === "string" && column.trim()) {
    return `Database column mismatch: ${column}. Check that the Cognitive Compass migrations are applied.`;
  }
  if (typeof constraint === "string" && constraint.trim()) {
    return `Database constraint failed: ${constraint}.`;
  }
  if (typeof detail === "string" && detail.trim()) {
    return `Database insert failed: ${detail}`;
  }
  if (typeof code === "string" && code.trim()) {
    return `Database insert failed with code ${code}.`;
  }
  if (typeof message === "string" && message.trim()) {
    return `Database insert failed: ${message}`;
  }
  return "Bulk content upload failed.";
}

function adminActionErrorMessage(error: unknown) {
  return error instanceof Error ? error.message : "Admin action failed.";
}

async function insertBulkUploadRows(table: BulkUploadInsertTable, rows: BulkUploadInsertRow[]) {
  if (rows.length === 0) return 0;

  const columns = BULK_UPLOAD_COLUMNS[table];
  const values: unknown[] = [];
  const rowPlaceholders = rows.map((row) => {
    const placeholders = columns.map((column) => {
      values.push(row[column] ?? null);
      return `$${values.length}`;
    });
    return `(${placeholders.join(", ")})`;
  });

  const sql = `
    insert into public.${quoteBulkUploadIdentifier(table)}
      (${columns.map(quoteBulkUploadIdentifier).join(", ")})
    values ${rowPlaceholders.join(", ")}
    returning id
  `;

  const client = await pool.connect();
  try {
    await client.query("begin");
    const result = await client.query(sql, values);
    await client.query("commit");
    return result.rowCount ?? 0;
  } catch (error) {
    await client.query("rollback");
    throw error;
  } finally {
    client.release();
  }
}

const adminCognitiveAssessmentRouter = Router();

adminCognitiveAssessmentRouter.get("/readiness", async (_req: Request, res: Response) => {
  try {
    return res.json(await loadCognitiveAssessmentReadiness());
  } catch (error) {
    console.error("[admin] Cognitive assessment readiness failed:", error);
    return res.status(500).json({
      error: "Cognitive Assessment readiness could not be checked. Confirm the Cognitive Compass migrations are applied.",
    });
  }
});

adminCognitiveAssessmentRouter.post("/bulk-upload", async (req: Request, res: Response) => {
  const parsed = bulkUploadBodySchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: "Invalid bulk upload request.", details: parsed.error.flatten() });
  }

  let rawItems: unknown[];
  try {
    rawItems = parseBulkUploadJson(parsed.data.jsonText);
  } catch (error) {
    return res.status(400).json({
      error: error instanceof Error ? `Invalid JSON: ${error.message}` : "Invalid JSON.",
    });
  }

  const preview = validateBulkUploadItems(
    parsed.data.contentType as BulkUploadContentType,
    parsed.data.language as BulkUploadLanguage,
    rawItems,
    {
      skipAdminReview: parsed.data.skipAdminReview,
      reviewedAt: new Date().toISOString(),
      reviewedBy: reviewerFor(req),
    },
  );

  if (preview.validItems.length === 0) {
    return res.status(400).json({ error: "No valid items to upload.", preview: redactPreviewRows(preview) });
  }

  const table = preview.validItems[0].table;
  if (!preview.validItems.every((item) => item.table === table)) {
    return res.status(400).json({ error: "Bulk uploads must target a single table.", preview: redactPreviewRows(preview) });
  }

  try {
    const insertedCount = await insertBulkUploadRows(table, preview.validItems.map((item) => item.row));
    return res.json({
      insertedCount,
      skippedCount: preview.invalidItems.length,
      preview: redactPreviewRows(preview),
    });
  } catch (error) {
    console.error("[admin] Cognitive assessment bulk upload failed:", error);
    return res.status(500).json({ error: databaseErrorMessage(error) });
  }
});

adminCognitiveAssessmentRouter.post("/test-reminder", async (req: Request, res: Response) => {
  const parsed = testReminderBodySchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: "Choose a valid member before sending a test reminder." });
  }

  try {
    const queued = await queueCognitiveAssessmentTestReminder({
      userId: parsed.data.userId,
      requestedBy: reviewerFor(req),
    });
    if (!queued.communicationId) {
      return res.status(500).json({ error: "Test reminder could not be queued." });
    }

    const dispatch = await dispatchCommunicationsByIds([queued.communicationId]);
    const result = dispatch.results[0] ?? null;
    return res.json({
      communicationId: queued.communicationId,
      channel: queued.channel,
      recipient: queued.recipient,
      status: result?.status ?? "queued",
      error: result?.error ?? null,
      dispatch,
    });
  } catch (error) {
    console.error("[admin] Cognitive assessment test reminder failed:", error);
    return res.status(400).json({ error: adminActionErrorMessage(error) });
  }
});

/**
 * The responses the scorer could not score confidently, newest first.
 *
 * Read-only on purpose. The scorer flags three things today — an unmatched
 * similarity answer, a served-content mismatch, and a scoring error — and in
 * every case what a human does about it is a content or scoring decision that
 * is not yet made. Surfacing the queue is what was missing; adjudicating from
 * it is a separate change that needs those decisions first.
 *
 * `flag` filters on `scoring_flags` instead, through the GIN index from
 * migration 0127. That is how a `threshold_met` row can be found and counted
 * without this route deciding what acts on it: a PHQ-2 at threshold is a
 * clinical escalation question, and inventing an escalation path here would
 * break both the wellness positioning and the no-invented-norms rule.
 *
 * Returns `response_data` whole, because which key holds the member's answer
 * differs per task and a human adjudicating needs all of it. Admin-gated at
 * the mount (`authMiddleware, requireAdminUser`) — nothing here is reachable
 * by a member, and nothing is member-facing copy.
 */
const reviewQueueQuerySchema = z.object({
  flag: z.string().min(1).max(64).optional(),
  limit: z.coerce.number().int().min(1).max(200).optional().default(50),
  offset: z.coerce.number().int().min(0).optional().default(0),
});

adminCognitiveAssessmentRouter.get("/review-queue", async (req: Request, res: Response) => {
  const parsed = reviewQueueQuerySchema.safeParse(req.query);
  if (!parsed.success) {
    return res.status(400).json({ error: "Invalid review queue request.", details: parsed.error.flatten() });
  }
  const { flag, limit, offset } = parsed.data;

  // Either the flagged-for-review queue or one named scoring flag, never both:
  // they answer different questions and mixing them would hide which is which.
  const predicate = flag
    ? "(r.response_data -> 'scoring_flags') @> $1::jsonb"
    : "r.needs_review";
  const filterParams: unknown[] = flag ? [JSON.stringify(flag)] : [];

  try {
    const { rows } = await pool.query(`
      select
        r.id::text,
        r.session_id::text,
        s.user_id,
        r.task_definition_id,
        s.language,
        r.completed_at,
        r.item_bank_id::text,
        r.rotation_form_id::text,
        r.response_data
      from public.cc_task_responses r
      join public.cc_sessions s on s.id = r.session_id
      where ${predicate}
      order by r.completed_at desc, r.id desc
      limit $${filterParams.length + 1} offset $${filterParams.length + 2}
    `, [...filterParams, limit, offset]);

    const { rows: countRows } = await pool.query<{ total: string }>(`
      select count(*)::text as total
      from public.cc_task_responses r
      where ${predicate}
    `, filterParams);

    return res.json({
      filter: flag ? { kind: "flag" as const, flag } : { kind: "needs_review" as const },
      total: Number(countRows[0]?.total ?? 0),
      limit,
      offset,
      items: rows.map((row) => {
        const data = (row.response_data ?? {}) as Record<string, unknown>;
        return {
          responseId: row.id as string,
          sessionId: row.session_id as string,
          userId: row.user_id as string,
          taskDefinitionId: row.task_definition_id as string,
          language: (row.language ?? null) as string | null,
          completedAt: row.completed_at instanceof Date ? row.completed_at.toISOString() : row.completed_at ?? null,
          itemBankId: (row.item_bank_id ?? null) as string | null,
          rotationFormId: (row.rotation_form_id ?? null) as string | null,
          score: (data.score ?? null) as number | null,
          maxScore: (data.max_score ?? null) as number | null,
          scoringMethod: (data.scoring_method ?? null) as string | null,
          scoringVersion: (data.scoring_version ?? null) as string | null,
          scoringFlags: Array.isArray(data.scoring_flags) ? (data.scoring_flags as string[]) : [],
          responseData: data,
        };
      }),
    });
  } catch (error) {
    console.error("[admin] Cognitive assessment review queue failed:", error);
    return res.status(500).json({
      error: "Cognitive Assessment review queue could not be loaded. Confirm migration 0127 is applied.",
    });
  }
});

export default adminCognitiveAssessmentRouter;
