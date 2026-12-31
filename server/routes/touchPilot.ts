import { Router } from "express";
import { createHmac, timingSafeEqual } from "node:crypto";
import { isDeepStrictEqual } from "node:util";
import { brotliDecompressSync } from "node:zlib";
import { createHash } from "node:crypto";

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
const packs = loadBank();
import { choicePublic } from "../lib/touchPilot/project.js";

// Signed-in pilot, stateless. No planner, enrollment, sessions, events or reports.
const router = Router();
const lifetime = 30 * 60 * 1000;
router.post("/", (req, res) => {
  res.set("Cache-Control", "private, no-store");
  const {
    TOUCH_PILOT_ENABLED: flag,
    TOUCH_PILOT_SIGNING_KEY: secret,
    TOUCH_PILOT_UNTIL: until,
  } = process.env;
  const user = req.user,
    provider = user?.authProvider;
  const scope = provider + ":" + user?.id;
  const deny = () => {
    res.sendStatus(404);
  };
  const now = Date.now(),
    end = Date.parse(until ?? "");
  if (
    packs.length !== 100 ||
    flag !== "1" ||
    !Number.isFinite(end) ||
    now >= end ||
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
  const pack = packs.find((x) => x.id === body.id);
  if (
    !pack ||
    pack.isActive !== false ||
    pack.reviewed !== false ||
    pack.status !== "draft"
  )
    return deny();
  const { id, language, activityKey, contentVersion, payload, level } = pack;
  const view = choicePublic(activityKey, payload);
  if (!view || payload.rounds.length !== 5) return deny();
  const sign = (expires: number) =>
    createHmac("sha256", secret)
      .update(JSON.stringify(["touch-pilot-1", scope, pack, expires]))
      .digest();
  if (isDeepStrictEqual(body, { action: "open", id })) {
    const expires = Math.min(end, now + lifetime);
    res.json({
      expires,
      proof: sign(expires).toString("hex"),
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
  const { expires, proof, trace } = body;
  if (
    !isDeepStrictEqual(body, { action: "score", id, expires, proof, trace }) ||
    !Number.isSafeInteger(expires) ||
    expires <= now ||
    expires > end ||
    expires > now + lifetime ||
    typeof proof !== "string" ||
    !/^[a-f0-9]{64}$/.test(proof) ||
    !timingSafeEqual(sign(expires), Buffer.from(proof, "hex")) ||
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
  res.json({
    mode: "touch",
    pilot: true,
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
