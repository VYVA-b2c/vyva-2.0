import {appointmentCredential} from "./checkinCredential.mjs";
import { timingSafeEqual, createHash } from "node:crypto";
import { keys } from "../memory/callerIdeas.mjs";
import { purpose, nextDue, protect, reveal } from "./publicCheckin.mjs";
const date = (t) =>
  new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Paris" }).format(t);
const add = (d, n) =>
  new Date(Date.parse(d + "T12:00Z") + n * 86400000).toISOString().slice(0, 10);
const start = (d) =>
  Date.parse(
    d +
      "T00:00:00" +
      (date(Date.parse(d + "T00:00:00+02:00")) === d ? "+02:00" : "+01:00"),
  );
const fields = {
  get_schedule: [],
  stop_all: [],
  change_schedule: ["days", "time"],
  pause_until: ["date"],
  update_topics: ["add", "remove", "avoid"],
};
const deny = { error: "Unavailable" };
function schedule(p) {
  return p.phase === "stopped"
    ? { stopped: true }
    : {
        days: p.days,
        time: p.time,
        zone: "Europe/Paris",
        paused_until: p.pauseUntil || null,
        next: new Date(p.due).toISOString(),
      };
}
export async function manage(db, key, header, b, now = Date.now()) {
  const secret = appointmentCredential(b?.appointment_id);
  if (
    process.env.CHECKIN_VOICE_CHANGES_ENABLED !== "true" ||
    !secret ||
    secret.length < 32 ||
    typeof header !== "string" ||
    Buffer.byteLength(header) !== Buffer.byteLength(secret) ||
    !timingSafeEqual(Buffer.from(header), Buffer.from(secret))
  )
    return deny;
  const {
    appointment_id: a,
    conversation_id: c,
    request_id: r,
    action,
  } = b || {};
  if (
    ![a, c].every(
      (x) => typeof x === "string" && /^[a-zA-Z0-9_-]{1,128}$/.test(x),
    ) ||
    typeof action !== "string" ||
    !Object.hasOwn(fields, action)
  )
    return deny;
  const stop = action === "stop_all";
  if (
    !stop &&
    (!r ||
      typeof r !== "string" ||
      !/^[a-zA-Z0-9_-]{1,128}$/.test(r) ||
      Object.keys(b).some(
        (k) =>
          ![
            "action",
            "request_id",
            "appointment_id",
            "conversation_id",
            ...fields[action],
          ].includes(k),
      ))
  )
    return deny;
  const digest = createHash("sha256")
    .update(JSON.stringify([a, c, stop ? "stop" : r]))
    .digest("hex");
  if (stop) {
    // Stop atomically, even when a simultaneous edit has won a compare-and-swap.
    const stopped = await db.query(
      `update communications_log set metadata=jsonb_build_object(
 'phase','stopped','stamp',$4::bigint,'language',metadata->>'language','channel',metadata->>'channel','receipt',$5::text,'stopProof',$5::text,
 'changeLog',jsonb_build_array(jsonb_build_object('action','stop_all','at',$4::bigint)))||
 case when metadata->>'memory'='true' or metadata->>'forget'='true' then '{"forget":true}'::jsonb else '{}'::jsonb end
 where purpose=$1 and metadata->>'call'=$2 and metadata->>'conversation'=$3 and metadata->>'phase'='active' and metadata->>'outcome'='dispatched'
 and (metadata->>'toolStarted')::bigint between $4::bigint-899999 and $4::bigint returning id`,
      [purpose, a, c, now, digest],
    );
    if (stopped.rows.length) return { stopped: true };
    return (
      await db.query(
        "select id from communications_log where purpose=$1 and metadata->>'stopProof'=$2",
        [purpose, digest],
      )
    ).rows.length
      ? { stopped: true }
      : deny;
  }
  for (let i = 0; i < 4; i++) {
    const { rows } = await db.query(
      "select id,metadata from communications_log where purpose=$1 and metadata->>'call'=$2 and metadata->>'conversation'=$3 limit 2",
      [purpose, a, c],
    );
    if (rows.length !== 1) return deny;
    const { id, metadata: p } = rows[0];
    if (
      p.phase !== "active" ||
      !p.consent ||
      p.outcome !== "dispatched" ||
      p.call !== a ||
      p.conversation !== c ||
      !(p.toolStarted <= now && now - p.toolStarted < 15 * 60000)
    )
      return deny;
    const log = [...(p.changeLog || []), { action, at: now }].slice(-50);
    let updated;
    {
      if (action === "get_schedule" || p.requests?.includes(digest))
        return schedule(p);
      const today = date(now);
      const tomorrow = add(today, 1);
      updated = {
        ...p,
        attempt: 0,
        callbackAt: null,
        messageId: null,
        changedCall: a,
        changeLog: log,
        requests: [...(p.requests || []), digest],
      };
      if (action === "change_schedule") {
        const valid =
          Array.isArray(b.days) &&
          b.days.length &&
          b.days.every((n) => Number.isInteger(n) && n >= 1 && n <= 7) &&
          new Set(b.days).size === b.days.length;
        const clipped = [
          ...new Set(
            (Array.isArray(b.days) ? b.days : [])
              .filter(Number.isInteger)
              .map((x) => Math.max(1, Math.min(7, x))),
          ),
        ];
        const match =
          typeof b.time === "string" && /^(\d{1,2}):(\d{1,2})$/.exec(b.time);
        if (
          !valid ||
          !match ||
          !/^\d\d:\d\d$/.test(b.time) ||
          +match[1] < 8 ||
          +match[1] > 20 ||
          +match[2] > 59
        )
          return {
            error: "Use unique weekdays 1–7 and 08:00–20:59 Paris time",
            nearest: {
              days: valid ? b.days : clipped.length ? clipped : p.days,
              time:
                !match || +match[1] < 8
                  ? "08:00"
                  : +match[1] > 20
                    ? "20:59"
                    : [+match[1], Math.min(59, +match[2])]
                        .map((x) => String(x).padStart(2, "0"))
                        .join(":"),
            },
          };
        updated.days = b.days;
        updated.time = b.time;
      }
      if (action === "pause_until") {
        const max = add(today, 90);
        if (
          typeof b.date !== "string" ||
          !/^\d{4}-\d\d-\d\d$/.test(b.date) ||
          !Number.isFinite(Date.parse(b.date)) ||
          add(b.date, 0) !== b.date ||
          b.date < tomorrow ||
          b.date > max
        )
          return {
            error: "Choose the first day back within 90 days",
            nearest:
              typeof b.date === "string" && b.date > max ? max : tomorrow,
          };
        updated.pauseUntil = b.date;
      }
      if (action === "update_topics") {
        const { add: plus = [], remove = [], avoid = [] } = b;
        if (
          ![plus, remove, avoid].every(
            (list) =>
              Array.isArray(list) && list.every((k) => keys.includes(k)),
          ) ||
          !(plus.length + remove.length + avoid.length)
        )
          return { error: "Use supported topics", nearest: keys };
        const f = p.choices
          ? JSON.parse(reveal(key, p.choices))
          : { topics: [], avoid_topics: [], memory: false };
        f.avoid_topics = [...new Set([...f.avoid_topics, ...avoid])];
        f.topics = [...new Set([...f.topics, ...plus])].filter(
          (k) => !remove.includes(k) && !f.avoid_topics.includes(k),
        );
        updated.choices = protect(key, JSON.stringify(f));
      }
      updated.due = nextDue(
        updated,
        start(updated.pauseUntil > tomorrow ? updated.pauseUntil : tomorrow) -
          1,
      );
    }
    const result = await db.query(
      "update communications_log set metadata=$3::jsonb where id=$1 and metadata=$2::jsonb returning id",
      [id, JSON.stringify(p), JSON.stringify(updated)],
    );
    if (result.rows.length) return schedule(updated);
  }
  return deny;
}
