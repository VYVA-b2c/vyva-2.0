/* eslint-disable @typescript-eslint/no-explicit-any -- manual script reading untyped JSON from the server under test */
// Runs full synthetic voice sessions through the real server routes (server-side scoring, caregiver view).
// Synthetic members only (profile id must start with "dev-synthetic-"). Approved database only.
//
//   DATABASE_URL=... npx tsx scripts/bc-run-synthetic-voice-session.ts [--sessions 1] [--miss-every 0]
//     [--member dev-synthetic-voice-program-v1] [--caregiver dev-synthetic-voice-caregiver-v1] [--program voice_practice_en_v1]
//
// --miss-every N makes every Nth answer deliberately wrong so scoring shows variation (0 = all correct).
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import express from "express";
import type { AddressInfo } from "node:net";

const ref = "atrcywgzhbylcwxzgskt";
const argv = process.argv.slice(2);
const arg = (n: string, d: string) => { const i = argv.indexOf(`--${n}`); return i >= 0 ? argv[i + 1]! : d; };
const member = arg("member", "dev-synthetic-voice-program-v1");
const caregiver = arg("caregiver", "dev-synthetic-voice-caregiver-v1");
const program = arg("program", "voice_practice_en_v1");
const sessions = Number(arg("sessions", "1"));
const missEvery = Number(arg("miss-every", "0"));
const connection = process.env.DATABASE_URL;
if (!connection) throw Error("DATABASE_URL is not set (copy .env.example to .env and fill it in)");
if (!member.startsWith("dev-synthetic-")) throw Error("Refusing: member must be a dev-synthetic-* profile");
const db = new URL(connection);
const approved = db.hostname === `db.${ref}.supabase.co` ||
  (db.hostname.endsWith(".pooler.supabase.com") && decodeURIComponent(db.username).endsWith(`.${ref}`));
if (!approved) throw Error("Refusing any database except the approved Supabase project");

process.env.JWT_SECRET ??= randomUUID();
const { pool } = await import("../server/db.js");
const { authMiddleware, requireUser } = await import("../server/middleware/auth.js");
const { default: brainCoach } = await import("../server/routes/brainCoach.js");
const { default: caregiverBrainCoach } = await import("../server/routes/caregiverBrainCoach.js");

const app = express();
app.use(express.json(), authMiddleware);
app.use("/api/brain-coach", requireUser, brainCoach);
app.use("/api/caregiver/brain-coach", caregiverBrainCoach);
const server = app.listen(0, "127.0.0.1");
await new Promise<void>((res, rej) => { server.once("listening", res); server.once("error", rej); });
const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
const call = async (path: string, body?: unknown, actor = member, wanted = 200): Promise<any> => {
  const r = await fetch(base + path, {
    method: body === undefined ? "GET" : "POST",
    headers: { "x-user-id": actor, "Content-Type": "application/json" },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    signal: AbortSignal.timeout(20_000),
  });
  const j = await r.json() as any;
  assert.equal(r.status, wanted, `${path}: ${String(j.error ?? "unexpected status")}`);
  return j;
};

let answered = 0;
const rawFor = (src: any, wrong: boolean) => {
  const k = src.answer_key;
  if (src.scorer_key === "role_responses") return { answers: Object.fromEntries(k.details.map((d: any) => [d.id, wrong ? "nothing" : d.variants[0]])) };
  if (src.scorer_key === "ordered_tokens") return { answer: wrong ? "0" : k.sequence.join("") };
  if (src.scorer_key === "spoken_count") return { answer: wrong ? Number(k.count) + 1 : Number(k.count) };
  if (src.scorer_key === "accepted_phrase") return { answer: wrong ? "nothing" : (k.primary ?? k.accept[0]) };
  if (src.scorer_key === "distinct_details") return { answer: wrong ? "nothing" : k.details.map((d: any) => d.variants[0]).join(" ") };
  throw Error(`No synthetic answer rule for scorer ${src.scorer_key}`);
};

let sessionId: string | undefined;
try {
  const caregiverPath = `/api/caregiver/brain-coach/${member}/voice-practice`;
  const before = await call(caregiverPath, undefined, caregiver);
  for (let n = 0; n < sessions; n++) {
    const started = await call("/api/brain-coach/sessions", { mode: "voice", device_type: "web", program_key: program, client_result_id: randomUUID() });
    sessionId = started.session.id as string;
    const sp = `/api/brain-coach/sessions/${sessionId}`;
    let step = started.step; const played: string[] = [];
    while (step) {
      const src = (await pool.query(`select i.scorer_key,i.answer_key from public.bc_content_items c
        join bc_editorial.voice_practice_items i on i.id::text=c.payload->>'editorial_item_id'
        where c.id=$1 and c.is_active=true`, [step.content.id])).rows[0];
      assert.ok(src, "Served item must be an active, released item");
      answered++;
      const raw = rawFor(src, missEvery > 0 && answered % missEvery === 0);
      await call(`${sp}/steps/${step.step_index}`, { raw_response: raw });
      const rec = await call(`${sp}/steps/${step.step_index}/details`, { raw_response: raw });
      played.push(step.activity_key ?? step.content?.activity_key ?? "?");
      step = rec.next_step;
    }
    await call(`${sp}/complete`, {});
    console.log(`session ${n + 1}/${sessions} ${sessionId}: ${played.join(", ")}`);
    sessionId = undefined;
  }
  const after = await call(caregiverPath, undefined, caregiver);
  console.log(JSON.stringify({ member, program, caregiver_sessions_before: before.total.voice, caregiver_sessions_after: after.total.voice }));
} catch (e) {
  if (sessionId) { try { await pool.query("update public.bc_sessions set abandoned=true where id=$1 and profile_id=$2 and completed_at is null", [sessionId, member]); } catch { /* keep original error */ } }
  throw e;
} finally {
  server.close(); server.closeAllConnections(); await pool.end();
}
