import { createDecipheriv } from "node:crypto";
import { sealed } from "../lib/touchPilot/rotationContent.js";
import { choicePublic } from "../lib/touchPilot/project.js";
import { extraKeys, thinkCopy, thinkKeys } from "../../shared/thinkTouch.js";
import { Router } from "express";
import { createHmac, timingSafeEqual } from "node:crypto";
import { isDeepStrictEqual } from "node:util";
import { brotliDecompressSync } from "node:zlib";
import { createHash, randomUUID } from "node:crypto";

type Pack = {
  id: string;
  language: string;
  level: number;
  activityKey: string;
  contentVersion: string;
  status: string;
  reviewed: boolean;
  isActive: boolean;
  payload: {
    title: string;
    rounds: { id: string; answer: string; choices: { id: string }[] }[];
  };
};
function loadBank(): Pack[] {
  try {
    const bank = brotliDecompressSync(
      Buffer.from(
        (process.env.TOUCH_PILOT_BANK_A ?? "") +
          (process.env.TOUCH_PILOT_BANK_B ?? ""),
        "base64",
      ),
      { maxOutputLength: 150000 },
    );
    if (
      createHash("sha256").update(bank).digest("hex") !==
      "7395038d9226759657e4f49c96b68b8894d5dd5e3e65531c4043e288380fae6a"
    )
      return [];
    return JSON.parse(bank.toString("utf8"));
  } catch {
    return [];
  }
}
// These Touch-only packs have their own digest and never enter the Voice catalog.
// Missing or invalid content must leave the original games available.
function loadAdditions(): Pack[] {
  try {
    const raw = brotliDecompressSync(
      Buffer.from(process.env.THINK_TOUCH_V1 ?? "", "base64"),
      { maxOutputLength: 120000 },
    );
    if (createHash("sha256").update(raw).digest("hex") !==
      "eb18d40f408c1f7781d1b9d61e769651a4c5019ad5c2959fec9cb543f93845ae") return [];
    const rows: Pack[] = JSON.parse(raw.toString("utf8"));
    const expected = new Set(Object.keys(thinkCopy).flatMap(lang =>
      extraKeys.flatMap(key => [1,2,3,4,5].map(level => key + "-" + lang + "-v1-" + level))));
    for (const p of rows) {
      if (p.status !== "ai_reviewed" || p.reviewed !== true || p.isActive !== false ||
          p.contentVersion !== "think-extra-v1" ||
          p.id !== p.activityKey + "-" + p.language + "-v1-" + p.level ||
          !expected.delete(p.id) || !choicePublic(p.activityKey, p.payload)) return [];
    }
    return expected.size ? [] : rows;
  } catch {
    return [];
  }
}
// Keep the signed v1 payloads byte-for-byte compatible with open attempts.
function loadRotation(): Pack[] {
  try {
    const key = Buffer.from(process.env.THINK_ROTATION_V2_KEY ?? "", "base64");
    const bytes = Buffer.from(sealed, "base64");
    const decipher = createDecipheriv("aes-256-gcm", key, bytes.subarray(0, 12));
    decipher.setAuthTag(bytes.subarray(-16));
    const compressed = Buffer.concat([decipher.update(bytes.subarray(12, -16)), decipher.final()]);
    const rows: Pack[] = JSON.parse(brotliDecompressSync(compressed, { maxOutputLength: 500000 }).toString());
    const expected = new Set<string>();
    for (const language of Object.keys(thinkCopy)) for (const game of extraKeys) {
      for (let level = 1; level <= 5; level++) {
        const count = game === "mental_arithmetic_touch" ? 9 : 2;
        for (let i = 1; i <= count; i++) expected.add([game, language, "v2", level, i].join("-"));
      }
    }
    for (const row of rows) {
      const prefix = [row.activityKey, row.language, "v2", row.level, ""].join("-");
      if (!row.id.startsWith(prefix) || !expected.delete(row.id) ||
        row.contentVersion !== "think-extra-v2" || row.status !== "ai_reviewed" ||
        row.reviewed !== true || row.isActive !== false || !choicePublic(row.activityKey, row.payload)) return [];
    }
    return expected.size ? [] : rows;
  } catch {
    return [];
  }
}
const additions = [...loadRotation(), ...loadAdditions()];

async function previousSets(userId: string, key: string) {
  const [{ db }, { cognitiveSessionIndex: s }, { and, desc, eq, sql }] = await Promise.all([
    import("../db.js"), import("../../shared/schema.js"), import("drizzle-orm"),
  ]);
  return db.selectDistinctOn([s.language, s.difficulty], {
    language: s.language, level: s.difficulty, at: s.playedAt,
    id: sql<string>`${s.metadata}->>'contentId'`,
  }).from(s).where(and(eq(s.userId, userId), eq(s.activityType, key),
    eq(s.source, "think_touch"), eq(s.completed, true), eq(s.abandoned, false)))
    .orderBy(s.language, s.difficulty, desc(s.playedAt), desc(s.id));
}
const original = loadBank();
const packs: Pack[] = [...original, ...additions];


// Old open/score clients promised unsaved practice. Only start/finish records a session.
async function unlocked(userId: string, key: string) {
  const [{ db }, { cognitiveSessionIndex: sessions }, { and, between, desc, eq }] = await Promise.all([
    import("../db.js"), import("../../shared/schema.js"), import("drizzle-orm"),
  ]);
  // A passed level unlocks one more. A lower replay never erases an unlock.
  const [best] = await db.select({ level: sessions.difficulty, correct: sessions.score })
    .from(sessions)
    .where(and(
      eq(sessions.userId, userId), eq(sessions.activityType, key),
      eq(sessions.source, "think_touch"), eq(sessions.completed, true),
      eq(sessions.abandoned, false), between(sessions.difficulty, 1, 5),
      between(sessions.score, 0, 5),
    ))
    .orderBy(desc(sessions.difficulty), desc(sessions.score)).limit(1);
  const level = best ? Math.min(5, best.level + (best.correct >= 4 ? 1 : 0)) : 1;
  return level;
}
const router = Router();
const lifetime = 30 * 60 * 1000;
router.post("/", async (req, res) => {
  res.set("Cache-Control", "private, no-store");
  const {
    TOUCH_PILOT_ENABLED: flag,
    TOUCH_PILOT_SIGNING_KEY: secret,
  } = process.env;
  const user = req.user,
    provider = user?.authProvider;
  const scope = provider + ":" + user?.id;
  const deny = () => {
    res.sendStatus(404);
  };
  const now = Date.now();
  if (
    original.length !== 100 ||
    flag !== "1" ||
    !secret ||
    secret.length < 32 ||
    !user?.id ||
    !(provider === "supabase" || provider === "legacy")
  )
    return deny();
  const body = req.body;
  if (
    !req.is("application/json") ||
    !body ||
    typeof body !== "object" ||
    Array.isArray(body)
  )
    return deny();
  if (isDeepStrictEqual(body, { action: "list" })) {
    res.json(
      packs.map(({ id, language, level, activityKey, payload }) => ({
        id,
        language,
        level,
        activityKey,
        title: payload.title,
      })),
    );
    return;
  }
  if (isDeepStrictEqual(body, { action: "resume", activityKey: body.activityKey })) {
    const key = body.activityKey;
    if (!thinkKeys.includes(key)) return deny();
    try {
      const level = await unlocked(user.id, key);
      if (extraKeys.some(k => k === key)) {
        res.json({ level, previous: await previousSets(user.id, key) });
      } else res.json({ level });
    } catch {
      res.status(503).json({ error: "Could not load progress" });
    }
    return;
  }
  const pack = packs.find((x) => x.id === body.id);
  if (!pack) return deny();
  const extra = additions.includes(pack);
  if (!extra && (pack.isActive !== false || pack.reviewed !== false || pack.status !== "draft"))
    return deny();
  const { id, language, activityKey, contentVersion, payload, level } = pack;
  const view = choicePublic(activityKey, payload);
  if (!view || payload.rounds.length !== 5) return deny();
  const sign = (expires: number, attempt?: string) =>
    createHmac("sha256", secret)
      .update(JSON.stringify(attempt ? ["touch-result-1", scope, pack, expires, attempt] : ["touch-pilot-1", scope, pack, expires]))
      .digest();
  const start = isDeepStrictEqual(body, { action: "start", id });
  if (start || isDeepStrictEqual(body, { action: "open", id })) {
    if (extra) {
      if (!start) return deny();
      try {
        if (level > await unlocked(user.id, activityKey)) return deny();
      } catch {
        res.status(503).json({ error: "Could not load progress" });
        return;
      }
    }
    const attempt = start ? randomUUID() : undefined;
    const expires = now + lifetime;
    res.json({
      expires,
      ...(start ? { attempt } : {}),
      proof: sign(expires, attempt).toString("hex"),
      step: {
        step_index: 0,
        level,
        activity_key: activityKey,
        content: {
          id,
          language,
          content_version: contentVersion,
          payload: view,
        },
      },
    });
    return;
  }
  const { expires, proof, trace, attempt } = body;
  const finish = body.action === "finish";
  if (finish && (typeof attempt !== "string" || !/^[a-f0-9-]{36}$/.test(attempt))) return deny();
  if (
    !isDeepStrictEqual(body, finish ? { action: "finish", id, expires, proof, trace, attempt } : { action: "score", id, expires, proof, trace }) ||
    !Number.isSafeInteger(expires) ||
    expires <= now ||
    expires > now + lifetime ||
    typeof proof !== "string" ||
    !/^[a-f0-9]{64}$/.test(proof) ||
    !timingSafeEqual(sign(expires, attempt), Buffer.from(proof, "hex")) ||
    !Array.isArray(trace?.choices) ||
    trace.choices.length !== 5
  )
    return deny();
  let correct = 0;
  const choices = [];
  for (const [i, r] of payload.rounds.entries()) {
    const choice_id = trace.choices[i]?.choice_id;
    if (!r.choices.some((c) => c.id === choice_id)) return deny();
    choices.push({ round_id: r.id, choice_id });
    if (choice_id === r.answer) correct++;
  }
  if (
    !isDeepStrictEqual(trace, {
      content_id: id,
      content_version: contentVersion,
      step_index: 0,
      choices,
    })
  )
    return deny();
  if (finish) {
    if (!thinkKeys.includes(activityKey)) return deny();
    try {
      const [{ db }, { cognitiveSessionIndex: sessions }, { and, eq }] = await Promise.all([
        import("../db.js"), import("../../shared/schema.js"), import("drizzle-orm"),
      ]);
      const clientResultId = "think-touch:" + attempt;
      const [created] = await db.insert(sessions).values({
        userId: user.id, clientResultId, activityType: activityKey,
        domain: "executive_function", difficulty: level, difficultyScale: "level",
        completed: true, abandoned: false, score: correct, accuracyPct: String(correct * 20),
        durationSeconds: Math.max(0, Math.round((now - (expires - lifetime)) / 1000)),
        playedAt: new Date(now), language, source: "think_touch",
        metadata: { mode: "touch", contentId: id, contentVersion, correct, total: 5 },
      }).onConflictDoNothing({ target: [sessions.userId, sessions.clientResultId] })
        .returning({ id: sessions.id });
      if (!created) {
        const [prior] = await db.select({ score: sessions.score, activity: sessions.activityType })
          .from(sessions).where(and(eq(sessions.userId, user.id), eq(sessions.clientResultId, clientResultId))).limit(1);
        if (!prior || prior.activity !== activityKey || prior.score !== correct) {
          res.status(409).json({ error: "Result already submitted" });
          return;
        }
      }
    } catch {
      res.status(503).json({ error: "Could not confirm save" });
      return;
    }
  }
  res.json({
    mode: "touch",
    ...(finish ? { saved: true } : { pilot: true }),
    activityKey,
    language,
    level,
    contentVersion,
    correct,
    total: 5,
    accuracy: correct / 5,
  });
});
export default router;
