import { createHash, timingSafeEqual } from "node:crypto";
import type { Request, Response } from "express";
import type { PoolClient } from "pg";
import { z } from "zod";
import { pool } from "../db.js";
import { ACTIVE_VOICE_QUESTION_SQL, VoiceSessions } from "../lib/brainCoach/voiceSessions.js";
import { qaCallPurpose } from "./vyvaHealthWhatsAppQa.js";

const activities = ["reverse_digits", "number_sequence"] as const;
const language = "en-GB";
const level = 1;
const hash = (value: string) => createHash("sha256").update(value).digest();
const request = z.discriminatedUnion("action", [
  z.strictObject({ action: z.literal("start"), sessionId: z.uuid() }),
  z.strictObject({ action: z.literal("answer"), sessionId: z.uuid(), index: z.number().int().min(0).max(activities.length - 1),
    answer: z.union([z.string().regex(/^[0-9]{1,12}$/), z.number().int().min(0).max(1000), z.null()]) }),
]);
const item = z.strictObject({ id: z.uuid(), version: z.string().min(1) });
const stored = z.strictObject({ items: z.array(item).length(activities.length), scores: z.array(z.union([z.literal(0), z.literal(1), z.null()])).max(activities.length) });

async function question(client: PoolClient, index: number, pinned?: z.infer<typeof item>) {
  const scorer = index === 0 ? "ordered_tokens" : "numeric_match";
  const { rows } = await client.query(ACTIVE_VOICE_QUESTION_SQL +
    "and c.activity_key=$2 and c.level=$3 and i.scorer_key=$4 and ($5::text is null or c.id::text=$5) " +
    "and ($6::text is null or c.content_version=$6) order by random() limit 1",
    [language, activities[index], level, scorer, pinned?.id ?? null, pinned?.version ?? null]);
  const row = rows[0];
  if (!row || typeof row.prompt !== "string" || !row.prompt.trim() || row.prompt.length > 500) throw new Error("Practice question unavailable");
  return row;
}

const result = (scores: (0 | 1 | null)[]) => ({
  answered: scores.filter(score => score !== null).length,
  correct: scores.filter(score => score === 1).length,
  completed: scores.length === activities.length,
});

export async function postWhatsAppQaPractice(req: Request, res: Response) {
  res.setHeader("Cache-Control", "no-store");
  const secret = process.env.VYVA_WHATSAPP_PRACTICE_TOKEN;
  const tester = process.env.VYVA_PRIVATE_CALL_TESTER;
  if (!secret || secret.length < 48 || !tester || !/^\d{7,15}$/.test(tester) || process.env.VYVA_PRIVATE_CALL_ENABLED !== "1" ||
    !timingSafeEqual(hash(req.get("authorization") ?? ""), hash("Bearer " + secret))) return res.sendStatus(401);
  const input = request.safeParse(req.body);
  if (!input.success) return res.sendStatus(400);
  const data = input.data;
  const client = await pool.connect().catch(() => null);
  if (!client) return res.sendStatus(503);
  try {
    await client.query("begin");
    const { rows: [call] } = await client.query(
      "select id, metadata from public.communications_log where purpose=$1 and recipient=$2 " +
      "and status='accepted' and metadata->>'sessionId'=$3 and metadata->>'practiceEnabled'='true' " +
      "and created_at > now() - interval '3 minutes' limit 1 for update", [qaCallPurpose, "+" + tester, data.sessionId]);
    if (!call) {
      await client.query("rollback");
      return res.sendStatus(404);
    }
    const prior = call.metadata?.voicePractice;
    const practice = prior ? stored.parse(prior) : null;
    const save = async (value: z.infer<typeof stored>) => {
      await client.query("update public.communications_log set metadata=jsonb_set(metadata,'{voicePractice}',$2::jsonb) where id=$1",
        [call.id, JSON.stringify(value)]);
    };

    if (data.action === "start") {
      const questions = await Promise.all(activities.map((_, index) => question(client, index, practice?.items[index])));
      if (!practice) await save({ items: questions.map(q => ({ id: q.id, version: q.content_version })), scores: [] });
      await client.query("commit");
      return res.json({ language: "en", items: questions.map(q => ({ prompt: q.prompt })), next: practice?.scores.length ?? 0 });
    }
    if (!practice || data.index > practice.scores.length) {
      await client.query("rollback");
      return res.sendStatus(409);
    }
    if (data.index === practice.scores.length) {
      let score: 0 | 1 | null = null;
      if (data.answer !== null) {
        const q = await question(client, data.index, practice.items[data.index]);
        const [detail] = await new VoiceSessions(pool).score(client, q, { raw_response: { answer: data.answer } });
        if (detail?.status === "confirmed") score = detail.points === 1 ? 1 : 0;
      }
      practice.scores.push(score);
      await save(practice);
    }
    await client.query("commit");
    return res.json({ ...result(practice.scores), score: practice.scores[data.index] });
  } catch {
    await client.query("rollback").catch(() => undefined);
    return res.sendStatus(503);
  } finally { client.release(); }
}
