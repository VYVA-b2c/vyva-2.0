import { createHmac, timingSafeEqual } from "node:crypto";
import type { Pool } from "pg";
import { sendOperationalEmail } from "../../email.js";
import { dayKey, loadFamilyFacts, safeTz, type FSession, type FStep } from "./family.js";

/**
 * Weekly family digest. Aggregates only: days practised, sessions, minutes.
 * No transcripts, answers, or ability judgements. Wording is practice-focused
 * and non-diagnostic. Week boundaries are Monday–Sunday in DIGEST_TZ.
 */
export const DIGEST_LANGS = ["es", "en", "fr", "de", "pt"] as const;
export type DigestLang = typeof DIGEST_LANGS[number];
export const normalizeDigestLang = (v: unknown): DigestLang => {
  const s = String(v ?? "").slice(0, 2).toLowerCase();
  return (DIGEST_LANGS as readonly string[]).includes(s) ? (s as DigestLang) : "en";
};

const DAY = 86_400_000;
const addDays = (key: string, n: number) => new Date(Date.parse(`${key}T00:00:00Z`) + n * DAY).toISOString().slice(0, 10);
const weekdayOf = (key: string) => (new Date(`${key}T00:00:00Z`).getUTCDay() + 6) % 7; // Mon=0

/** Monday of the week that contains `now`, as a local date key. */
export const currentWeekStart = (now: Date, tz: string) => { const k = dayKey(now, tz); return addDays(k, -weekdayOf(k)); };

export interface DigestData {
  weekStart: string; weekEnd: string;
  daysPracticed: number; prevDaysPracticed: number;
  sessions: number; minutes: number; prevSessions: number;
  dayFlags: boolean[]; voiceSessions: number; hasAny: boolean; hadPrev: boolean;
  direction: "up" | "same" | "down";
  topArea: string | null;
}

/** Digest for the last full Mon–Sun week before the one containing `now`. */
export function buildDigest(sessions: FSession[], steps: FStep[], opts: { now: Date; tz: string }): DigestData {
  const thisMon = currentWeekStart(opts.now, opts.tz);
  const weekStart = addDays(thisMon, -7), prevStart = addDays(thisMon, -14), weekEnd = addDays(thisMon, -1);
  const valid = sessions.filter((s) => !s.abandoned || s.completedAt);
  const inRange = (s: FSession, a: string, b: string) => { const k = dayKey(s.startedAt, opts.tz); return k >= a && k <= b; };
  const cur = valid.filter((s) => inRange(s, weekStart, weekEnd));
  const prev = valid.filter((s) => inRange(s, prevStart, addDays(prevStart, 6)));
  const days = (l: FSession[]) => new Set(l.map((s) => dayKey(s.startedAt, opts.tz))).size;
  const ids = new Set(cur.map((s) => s.id));
  const seconds = steps.filter((x) => ids.has(x.sessionId)).reduce((a, x) => a + x.seconds, 0);
  const byCat = new Map<string, number>();
  for (const x of steps) if (ids.has(x.sessionId)) byCat.set(x.activityKey, (byCat.get(x.activityKey) ?? 0) + 1);
  const top = [...byCat.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null;
  const d = days(cur), pd = days(prev);
  return {
    weekStart, weekEnd, daysPracticed: d, prevDaysPracticed: pd, sessions: cur.length, minutes: Math.round(seconds / 60),
    prevSessions: prev.length, dayFlags: Array.from({ length: 7 }, (_, i) => cur.some((x) => dayKey(x.startedAt, opts.tz) === addDays(weekStart, i))), voiceSessions: cur.filter((s) => s.mode === "voice").length,
    hasAny: cur.length > 0, hadPrev: prev.length > 0, direction: d > pd ? "up" : d < pd ? "down" : "same", topArea: top,
  };
}

type Copy = {
  subject: (n: string) => string; hello: string; head: (d: number, n: string) => string;
  up: string; same: string; down: string; first: string; none: (n: string) => string;
  detail: (s: number, m: number) => string; wd: string[]; lDays: string; lSess: string; lMin: string; of7: string; vsPrev: (n: number) => string; cta: string; join: string; disclaimer: string; unsub: string;
};
const COPY: Record<DigestLang, Copy> = {
  en: { wd: ["M","T","W","T","F","S","S"], lDays: "days practised", lSess: "sessions", lMin: "minutes", of7: "of 7 days", vsPrev: n=>`${n} the week before`, subject: (n) => `${n}'s week of voice practice`, hello: "Hello,", head: (d, n) => `${n} practised on ${d} of 7 days last week.`, up: "That is up on the week before.", same: "Same as the week before.", down: "A little quieter than the week before.", first: "A first week of data to build on.", none: (n) => `${n} did not do any voice practice last week. A short call or a message is a friendly way to nudge things along.`, detail: (s, m) => `${s} session${s === 1 ? "" : "s"}, about ${m} minute${m === 1 ? "" : "s"} in total.`, cta: "See the full picture", join: "Ways to join in: ask about the last session, or practise together for a few minutes.", disclaimer: "Tracking signals are not a diagnosis. They are intended to support reflection and better conversations with a healthcare professional.", unsub: "Stop these weekly emails" },
  es: { wd: ["L","M","X","J","V","S","D"], lDays: "días de práctica", lSess: "sesiones", lMin: "minutos", of7: "de 7 días", vsPrev: n=>`${n} la semana anterior`, subject: (n) => `La semana de práctica de voz de ${n}`, hello: "Hola:", head: (d, n) => `${n} practicó ${d} de 7 días la semana pasada.`, up: "Más que la semana anterior.", same: "Igual que la semana anterior.", down: "Algo más tranquila que la semana anterior.", first: "Una primera semana de datos para ir construyendo.", none: (n) => `${n} no hizo práctica de voz la semana pasada. Una llamada o un mensaje es una forma amable de animar.`, detail: (s, m) => `${s} sesión${s === 1 ? "" : "es"}, unos ${m} minuto${m === 1 ? "" : "s"} en total.`, cta: "Ver el panorama completo", join: "Formas de participar: pregunte por la última sesión o practiquen juntos unos minutos.", disclaimer: "Las señales de seguimiento no son un diagnóstico. Sirven para apoyar la reflexión y mejores conversaciones con un profesional sanitario.", unsub: "Dejar de recibir estos correos semanales" },
  fr: { wd: ["L","M","M","J","V","S","D"], lDays: "jours de pratique", lSess: "séances", lMin: "minutes", of7: "sur 7 jours", vsPrev: n=>`${n} la semaine précédente`, subject: (n) => `La semaine de pratique vocale de ${n}`, hello: "Bonjour,", head: (d, n) => `${n} a pratiqué ${d} jour(s) sur 7 la semaine dernière.`, up: "C'est plus que la semaine précédente.", same: "Comme la semaine précédente.", down: "Un peu plus calme que la semaine précédente.", first: "Une première semaine de données sur laquelle construire.", none: (n) => `${n} n'a pas fait de pratique vocale la semaine dernière. Un appel ou un message est une façon aimable d'encourager.`, detail: (s, m) => `${s} séance${s > 1 ? "s" : ""}, environ ${m} minute${m > 1 ? "s" : ""} au total.`, cta: "Voir l'ensemble", join: "Pour participer : demandez comment s'est passée la dernière séance, ou pratiquez ensemble quelques minutes.", disclaimer: "Les signaux de suivi ne constituent pas un diagnostic. Ils servent à nourrir la réflexion et de meilleures conversations avec un professionnel de santé.", unsub: "Ne plus recevoir ces e-mails hebdomadaires" },
  de: { wd: ["M","D","M","D","F","S","S"], lDays: "Übungstage", lSess: "Sitzungen", lMin: "Minuten", of7: "von 7 Tagen", vsPrev: n=>`${n} in der Vorwoche`, subject: (n) => `${n}s Woche mit Sprachübungen`, hello: "Guten Tag,", head: (d, n) => `${n} hat letzte Woche an ${d} von 7 Tagen geübt.`, up: "Das sind mehr als in der Vorwoche.", same: "Genauso viel wie in der Vorwoche.", down: "Etwas ruhiger als in der Vorwoche.", first: "Eine erste Woche an Daten, auf der sich aufbauen lässt.", none: (n) => `${n} hat letzte Woche keine Sprachübung gemacht. Ein Anruf oder eine Nachricht ist eine freundliche Ermunterung.`, detail: (s, m) => `${s} Sitzung${s === 1 ? "" : "en"}, insgesamt etwa ${m} Minute${m === 1 ? "" : "n"}.`, cta: "Gesamtbild ansehen", join: "Mitmachen: Fragen Sie nach der letzten Sitzung oder üben Sie ein paar Minuten gemeinsam.", disclaimer: "Beobachtungssignale sind keine Diagnose. Sie sollen die Reflexion und bessere Gespräche mit medizinischem Fachpersonal unterstützen.", unsub: "Diese Wochen-E-Mails abbestellen" },
  pt: { wd: ["S","T","Q","Q","S","S","D"], lDays: "dias de prática", lSess: "sessões", lMin: "minutos", of7: "de 7 dias", vsPrev: n=>`${n} na semana anterior`, subject: (n) => `A semana de prática de voz de ${n}`, hello: "Olá,", head: (d, n) => `${n} praticou em ${d} de 7 dias na semana passada.`, up: "É mais do que na semana anterior.", same: "Igual à semana anterior.", down: "Um pouco mais calma do que na semana anterior.", first: "Uma primeira semana de dados para construir.", none: (n) => `${n} não fez prática de voz na semana passada. Uma chamada ou mensagem é uma forma amável de incentivar.`, detail: (s, m) => `${s} sessã${s === 1 ? "o" : "es"}, cerca de ${m} minuto${m === 1 ? "" : "s"} no total.`, cta: "Ver o panorama completo", join: "Formas de participar: pergunte pela última sessão ou pratiquem juntos alguns minutos.", disclaimer: "Os sinais de acompanhamento não são um diagnóstico. Servem para apoiar a reflexão e melhores conversas com um profissional de saúde.", unsub: "Deixar de receber estes e-mails semanais" },
};

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]!));

export function renderDigest(data: DigestData, o: { lang: DigestLang; name: string; link: string; unsubscribeUrl: string }) {
  const c = COPY[o.lang];
  const lines: string[] = [];
  if (!data.hasAny) lines.push(c.none(o.name));
  else {
    lines.push(c.head(data.daysPracticed, o.name));
    lines.push(!data.hadPrev ? c.first : data.direction === "up" ? c.up : data.direction === "down" ? c.down : c.same);
    lines.push(c.detail(data.sessions, data.minutes));
  }
  const text = [c.hello, "", ...lines, "", `${c.cta}: ${o.link}`, "", c.join, "", c.disclaimer, "", `${c.unsub}: ${o.unsubscribeUrl}`].join("\n");
  const G = "#0d6b4f", INK = "#1f2937", MUTE = "#6b7280";
  const dot = (on: boolean, i: number) => `<td align="center" style="padding:0 3px"><table role="presentation" cellpadding="0" cellspacing="0"><tr><td align="center" valign="middle" width="34" height="34" style="width:34px;height:34px;border-radius:17px;font:600 13px system-ui,sans-serif;${on ? `background:${G};color:#fff` : "background:#eef2f0;color:#9ca3af"}">${esc(c.wd[i])}</td></tr></table></td>`;
  const stat = (v: string | number, l: string) => `<td align="center" style="padding:14px 6px;background:#f6faf8;border-radius:12px"><div style="font:700 24px system-ui,sans-serif;color:${INK}">${esc(String(v))}</div><div style="font:12px system-ui,sans-serif;color:${MUTE}">${esc(l)}</div></td>`;
  const chip = !data.hasAny ? "" : !data.hadPrev ? c.first : data.direction === "up" ? `↑ ${c.up}` : data.direction === "down" ? c.down : c.same;
  const hero = data.hasAny
    ? `<div style="font:800 56px/1 system-ui,sans-serif;color:${G}">${data.daysPracticed}<span style="font:600 20px system-ui,sans-serif;color:${MUTE}"> ${esc(c.of7)}</span></div>${chip ? `<div style="display:inline-block;margin-top:10px;padding:5px 12px;border-radius:999px;background:#e6f4ee;color:${G};font:600 13px system-ui,sans-serif">${esc(chip)}</div>` : ""}`
    : `<div style="font:16px/1.5 system-ui,sans-serif;color:${INK}">${esc(c.none(o.name))}</div>`;
  const html = `<!doctype html><html><body style="margin:0;background:#f3f4f6"><div style="display:none;max-height:0;overflow:hidden">${esc(lines[0])}</div><table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f3f4f6"><tr><td align="center" style="padding:24px 12px"><table role="presentation" width="520" cellpadding="0" cellspacing="0" style="max-width:520px;width:100%;background:#ffffff;border-radius:16px;overflow:hidden"><tr><td style="background:${G};padding:18px 28px;font:800 18px system-ui,sans-serif;color:#fff;letter-spacing:.08em">VYVA</td></tr><tr><td style="padding:28px 28px 8px"><div style="font:700 13px system-ui,sans-serif;color:${MUTE};letter-spacing:.06em;text-transform:uppercase;margin-bottom:10px">${esc(o.name)} · ${esc(data.weekStart.slice(5).replace("-", "/"))}–${esc(data.weekEnd.slice(5).replace("-", "/"))}</div>${hero}</td></tr>${data.hasAny ? `<tr><td style="padding:16px 25px"><table role="presentation" cellpadding="0" cellspacing="0" align="center"><tr>${data.dayFlags.map(dot).join("")}</tr></table></td></tr><tr><td style="padding:4px 28px 8px"><table role="presentation" width="100%" cellpadding="0" cellspacing="6"><tr>${stat(data.sessions, c.lSess)}${stat(data.minutes, c.lMin)}</tr></table></td></tr>` : ""}<tr><td align="center" style="padding:20px 28px 8px"><a href="${esc(o.link)}" style="display:inline-block;padding:14px 26px;background:${G};color:#fff;border-radius:12px;font:700 15px system-ui,sans-serif;text-decoration:none">${esc(c.cta)} →</a></td></tr><tr><td style="padding:16px 28px 4px;font:14px/1.5 system-ui,sans-serif;color:${INK}">💬 ${esc(c.join)}</td></tr><tr><td style="padding:20px 28px 24px;font:12px/1.5 system-ui,sans-serif;color:${MUTE};border-top:1px solid #eef2f0">${esc(c.disclaimer)}<br><a href="${esc(o.unsubscribeUrl)}" style="color:${MUTE}">${esc(c.unsub)}</a></td></tr></table></td></tr></table></body></html>`;
  return { subject: c.subject(o.name), text, html };
}

/* ── unsubscribe tokens (HMAC, no table, no login) ── */
const secret = () => process.env.DIGEST_SECRET || process.env.SESSION_SECRET || process.env.CRON_SECRET || "";
const sign = (p: string) => createHmac("sha256", secret()).update(`bc-digest:${p}`).digest("base64url");
export function makeUnsubscribeToken(userId: string, profileId: string): string {
  const p = Buffer.from(JSON.stringify([userId, profileId])).toString("base64url");
  return `${p}.${sign(p)}`;
}
export function parseUnsubscribeToken(token: string): { userId: string; profileId: string } | null {
  if (!secret()) return null;
  const [p, sig] = String(token ?? "").split(".");
  if (!p || !sig) return null;
  const want = Buffer.from(sign(p)), got = Buffer.from(sig);
  if (want.length !== got.length || !timingSafeEqual(want, got)) return null;
  try { const [u, pr] = JSON.parse(Buffer.from(p, "base64url").toString()); return typeof u === "string" && typeof pr === "string" ? { userId: u, profileId: pr } : null; } catch { return null; }
}

const appUrl = () => (process.env.APP_URL?.trim() || "https://v2.vyva.life").replace(/\/+$/, "");

/** Weekly sweep. Runs from the operations cron; sends on Mondays (DIGEST_TZ) once per recipient/profile/week. */
export async function runBrainCoachFamilyDigestSweep(pool: Pool, opts: { now?: Date; force?: boolean; send?: typeof sendOperationalEmail } = {}) {
  const now = opts.now ?? new Date(), tz = safeTz(process.env.DIGEST_TZ || "Europe/Madrid");
  const send = opts.send ?? sendOperationalEmail;
  const out = { sent: 0, skipped: 0, failed: 0, considered: 0 };
  if (!opts.force) {
    const hour = Number(new Intl.DateTimeFormat("en-GB", { timeZone: tz, hour: "2-digit", hour12: false }).format(now)) % 24;
    if (weekdayOf(dayKey(now, tz)) !== 0 || hour < 9) return out;
  }
  const week = addDays(currentWeekStart(now, tz), -7);
  // Recipients: active memberships whose brain_coach.view_summary is explicitly true, plus accepted care-team consent when no explicit brain_coach block exists.
  const r = await pool.query(
    `select m.user_id, m.profile_id, u.email, coalesce(cp.language_preference, cp.language) as lang,
            coalesce(nullif(sp.preferred_name,''), nullif(split_part(sp.full_name,' ',1),'')) as person
       from public.profile_memberships m
       join public.users u on u.id = m.user_id
       left join public.profiles cp on cp.id = m.user_id
       join public.profiles sp on sp.id = m.profile_id
      where m.status = 'active' and m.role in ('caregiver','family') and u.email is not null
        and (case when m.permissions ? 'brain_coach' then (m.permissions->'brain_coach'->>'view_summary') = 'true'
                  else exists (select 1 from public.team_invitations t where t.senior_id = m.profile_id and t.accepted_user_id = m.user_id and t.status = 'accepted' and t.can_view_dashboard and t.can_view_journal_summaries) end)
        and not exists (select 1 from public.bc_family_digest_optouts o where o.user_id = m.user_id and o.profile_id = m.profile_id)`);
  const cache = new Map<string, DigestData>();
  for (const row of r.rows) {
    out.considered++;
    const claim = await pool.query(
      `insert into public.bc_family_digest_sends (user_id, profile_id, week_start) values ($1,$2,$3) on conflict do nothing returning 1`, [row.user_id, row.profile_id, week]);
    if (!claim.rowCount) { out.skipped++; continue; }
    const mark = (status: string, detail?: string) => pool.query(`update public.bc_family_digest_sends set status=$4, detail=$5, updated_at=now() where user_id=$1 and profile_id=$2 and week_start=$3`, [row.user_id, row.profile_id, week, status, detail ?? null]);
    try {
      let data = cache.get(row.profile_id);
      if (!data) {
        const { sessions, steps } = await loadFamilyFacts(pool, row.profile_id, new Date(now.getTime() - 21 * DAY));
        data = buildDigest(sessions.filter((s) => !s.synthetic), steps, { now, tz });
        cache.set(row.profile_id, data);
      }
      // Nothing at all in the last two weeks: stay quiet rather than send an empty digest.
      if (!data.hasAny && !data.hadPrev) { await mark("skipped", "no_recent_activity"); out.skipped++; continue; }
      const name = row.person || (normalizeDigestLang(row.lang) === "es" ? "su ser querido" : "your loved one");
      const mail = renderDigest(data, { lang: normalizeDigestLang(row.lang), name, link: `${appUrl()}/caregiver/brain-coach/${encodeURIComponent(row.profile_id)}`, unsubscribeUrl: `${appUrl()}/api/brain-coach-digest/unsubscribe?t=${makeUnsubscribeToken(row.user_id, row.profile_id)}` });
      await send({ to: row.email, subject: mail.subject, text: mail.text, html: mail.html, debugLabel: "BrainCoachFamilyDigest" });
      await mark("sent"); out.sent++;
    } catch (e) {
      await mark("failed", String((e as Error)?.message ?? e).slice(0, 200)).catch(() => {}); out.failed++;
    }
  }
  return out;
}

export async function optOutOfDigest(pool: Pool, userId: string, profileId: string) {
  await pool.query(`insert into public.bc_family_digest_optouts (user_id, profile_id) values ($1,$2) on conflict do nothing`, [userId, profileId]);
}
