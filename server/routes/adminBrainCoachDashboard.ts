import { runComparison } from "../lib/brainCoach/qa.js";
import { testCoachText, productionCoachEnabled } from "../lib/brainCoach/studioClient.js";
import { Router, type Request, type Response } from "express";
import { z } from "zod";
import { pool } from "../db.js";
import { FilterError, parseFilters } from "../lib/brainCoach/dashboard/filters.js";
import { ALL_SCOPE, type Scope } from "../lib/brainCoach/dashboard/repository.js";
import { buildInventory, buildLive, buildOverview, buildSessionDetail } from "../lib/brainCoach/dashboard/service.js";
import { createSnapshot, getSnapshot, listSnapshots, revokeSnapshot } from "../lib/brainCoach/dashboard/snapshots.js";

/**
 * Protected Brain Coach voice dashboard (Development preview).
 * Mounted behind authMiddleware + requireAdminUser. No client ever receives
 * answer keys, transcripts, raw responses or audio: only aggregates and
 * pseudonymous session labels are serialised.
 */
const router = Router();

/** Admin accounts are global today; this is the single place workspace scoping would narrow them. */
const scopeOf = (_req: Request): Scope => ALL_SCOPE;
const actorOf = (req: Request) => String((req as Request & { user?: { id: string } }).user?.id ?? "admin");

router.use((_req, res, next) => { res.setHeader("Cache-Control", "no-store"); next(); });

function filtersOr400(req: Request, res: Response) {
  try { return parseFilters(req.query as Record<string, unknown>); }
  catch (e) {
    if (e instanceof FilterError) { res.status(400).json({ error: e.message }); return null; }
    throw e;
  }
}
const fail = (res: Response, e: unknown) => { console.error("[brainCoachDashboard]", e); res.status(500).json({ error: "Dashboard request failed" }); };

router.post("/comparison", async (req, res) => {
  if (!z.object({}).strict().safeParse(req.body).success) {
    res.status(400).json({ error: "Only built-in test cases are allowed." });
    return;
  }
  if (!productionCoachEnabled(process.env)) {
    res.status(503).json({ error: "The published coach is unavailable in this environment." });
    return;
  }
  res.json(await runComparison((intent, facts) => testCoachText(process.env, intent, facts)));
});

router.get("/overview", async (req, res) => {
  const f = filtersOr400(req, res); if (!f) return;
  try { res.json(await buildOverview(pool, f, scopeOf(req))); } catch (e) { fail(res, e); }
});

router.get("/live", async (req, res) => {
  const f = filtersOr400(req, res); if (!f) return;
  try { res.json(await buildLive(pool, f, scopeOf(req))); } catch (e) { fail(res, e); }
});

router.get("/inventory", async (req, res) => {
  const f = filtersOr400(req, res); if (!f) return;
  try { res.json(await buildInventory(pool, f, scopeOf(req))); } catch (e) { fail(res, e); }
});

router.get("/sessions/:id", async (req, res) => {
  if (!/^[0-9a-f-]{36}$/i.test(req.params.id!)) return res.status(404).json({ error: "Session not found" });
  try {
    const d = await buildSessionDetail(pool, req.params.id!, scopeOf(req));
    return d ? res.json(d) : res.status(404).json({ error: "Session not found" });
  } catch (e) { return fail(res, e); }
});

const resolveBody = z.object({ resolution_id: z.string().regex(/^[A-Za-z0-9_-]{8,64}$/), points: z.number().min(0).max(100) });
router.post("/details/:id/resolve", async (req, res) => {
  if (!/^[0-9a-f-]{36}$/i.test(req.params.id!)) return res.status(404).json({ error: "Detail not found" });
  const b = resolveBody.safeParse(req.body);
  if (!b.success) return res.status(400).json({ error: "resolution_id and points are required" });
  try {
    const r = await pool.query(`select public.bc_resolve_step_detail($1::uuid, $2, $3, $4) as changed`,
      [req.params.id, b.data.resolution_id, b.data.points, actorOf(req)]);
    return res.json({ changed: r.rows[0].changed === true });
  } catch (e) {
    const m = e instanceof Error ? e.message : "";
    if (/not awaiting review|out of range/.test(m)) return res.status(409).json({ error: m });
    return fail(res, e);
  }
});

// ── shareable snapshots: dated, read-only, aggregate-only, signed-in access ──
const snapshotBody = z.object({ title: z.string().max(140).optional(), expires_in_days: z.number().int().min(1).max(30).optional() });
router.post("/snapshots", async (req, res) => {
  const f = filtersOr400(req, res); if (!f) return;
  const b = snapshotBody.safeParse(req.body ?? {});
  if (!b.success) return res.status(400).json({ error: "Invalid snapshot request" });
  try {
    const overview = await buildOverview(pool, f, scopeOf(req));
    return res.status(201).json(await createSnapshot(pool, actorOf(req), f, overview, b.data.title, b.data.expires_in_days));
  } catch (e) { return fail(res, e); }
});
router.get("/snapshots", async (_req, res) => { try { res.json({ snapshots: await listSnapshots(pool) }); } catch (e) { fail(res, e); } });
router.get("/snapshots/:id", async (req, res) => {
  // A snapshot is immutable: any query parameter is an attempt to re-filter it.
  if (Object.keys(req.query).length) return res.status(400).json({ error: "A snapshot cannot be re-filtered" });
  try {
    const s = await getSnapshot(pool, req.params.id!);
    if (s.state === "missing") return res.status(404).json({ error: "Snapshot not found" });
    if (s.state === "revoked") return res.status(410).json({ error: "This snapshot was revoked", state: "revoked" });
    if (s.state === "expired") return res.status(410).json({ error: "This snapshot has expired", state: "expired" });
    const r = s.row!;
    return res.json({ id: r.id, title: r.title, createdAt: r.created_at, expiresAt: r.expires_at, audience: r.audience, payload: r.payload });
  } catch (e) { return fail(res, e); }
});
router.post("/snapshots/:id/revoke", async (req, res) => {
  try { return (await revokeSnapshot(pool, req.params.id!, actorOf(req))) ? res.json({ revoked: true }) : res.status(404).json({ error: "Snapshot not found or already revoked" }); }
  catch (e) { return fail(res, e); }
});

export default router;
