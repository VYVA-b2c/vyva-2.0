import { createHash, createHmac, randomUUID } from "node:crypto";
import { localDay } from "./scheduleZone.mjs";

function subject(phone) {
  const key = process.env.B2C_TRIAL_KEY;
  if (!/^[a-f0-9]{64}$/.test(key ?? "") || !/^\+(?:33[67]|34[67])\d{8}$/.test(phone))
    throw Error("Med trial identity unavailable");
  return createHmac("sha256", key).update("med-clock-20261228:" + phone).digest("hex");
}

export async function activateMed(db, phone, due, plan) {
  if (!Number.isSafeInteger(due) || due >= Date.now() + 168 * 3600000) return null;
  const trial = subject(phone);
  const { rows } = await db.query(
    `insert into vyva_private.med_trial(subject,zone) values ($1,$2)
     on conflict(subject) do update set subject=excluded.subject
     returning zone, reminders, floor(extract(epoch from ends_at)*1000)::bigint as deadline`,
    [trial, plan.timeZone]);
  const trialEndsAt = Number(rows[0].deadline);
  if (rows[0].reminders >= 28 || trialEndsAt <= Math.max(Date.now(),due)) return null;
  return { trial, trialEndsAt, trialZone: rows[0].zone };
}

// Pin the daily allowance to the first confirmed zone, even across edits.
export async function reserveMed(db, p, phone, now) {
  if (p.trial !== subject(phone) || !Number.isSafeInteger(p.due) ||
      p.due > now || now >= p.trialEndsAt || now - p.due >= 60000) return false;
  const day = localDay(p.due, p.trialZone);
  const { rows } = await db.query(
    `update vyva_private.med_trial set reminders=reminders+1,
       slots=slots || jsonb_build_object($2::text,true),
       days=days || jsonb_build_object($3::text,coalesce((days->>$3)::int,0)+1)
     where subject=$1 and zone=$4 and reminders<28 and not (slots ? $2)
       and coalesce((days->>$3)::int,0)<4
       and ends_at > greatest(clock_timestamp(), to_timestamp($5::float8/1000))
     returning reminders`, [p.trial,String(p.due),day,p.trialZone,now]);
  return rows.length === 1;
}

// Do not hold a DB transaction open across a network request.
export async function atomic(db, fn) {
  if (db.transaction) return db.transaction(fn);
  const client = await db.connect();
  try {
    await client.query("begin");
    const result = await fn(client);
    await client.query("commit");
    return result;
  } catch (e) {
    await client.query("rollback");
    throw e;
  } finally { client.release(); }
}

const digest = id => createHash("sha256").update(id).digest("hex");
export async function tracked(db, route, phone, kind, body, send) {
  const ticket = randomUUID();
  await db.query(`insert into vyva_private.med_delivery(ticket,subject,sender,account,kind,state)
    values ($1,$2,$3,$4,$5,'reserved')`,
    [ticket,subject(phone),route.phoneId,route.accountId,kind]);
  let id;
  try {
    id = await send({...body,biz_opaque_callback_data:"med:"+ticket});
    if (!id?.startsWith("wamid.")) throw Error("Missing Med receipt");
  } catch (e) {
    await db.query("update vyva_private.med_delivery set state='unknown' where ticket=$1 and state='reserved'",[ticket]);
    throw e;
  }
  await db.query(`update vyva_private.med_delivery set receipt=$2,
    state=case when state='reserved' then 'accepted' else state end
    where ticket=$1 and (receipt is null or receipt=$2)`,[ticket,digest(id)]);
  return id;
}

// Called only after signature, WABA and sending number validation. The random
// callback ticket also covers a webhook arriving before Graph returns its ID.
export async function medReceipt(db, route, event) {
  if (!event.recipient.startsWith(route.prefix) || !/^\+(?:33[67]|34[67])\d{8}$/.test(event.recipient)) return;
  const ticket = /^med:[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/.test(event.callback)
    ? event.callback.slice(4) : null;
  const result = await db.query(`update vyva_private.med_delivery set
    receipt=$1, state=$2, error_code=$3, changed_at=clock_timestamp()
    where (receipt=$1 or (receipt is null and ticket=$4)) and subject=$5 and sender=$6 and account=$7
    and array_position(array['reserved','unknown','accepted','sent','failed','delivered','read'],$2::text)
      > array_position(array['reserved','unknown','accepted','sent','failed','delivered','read'],state)`,
    [digest(event.id),event.status,event.status==="failed" ? event.errors[0]?.code ?? null : null,
      ticket,subject(event.recipient),route.phoneId,route.accountId]);
  return result.rowCount;
}

// Reject a booking that cannot run before asking for another WhatsApp tap.
// This read never starts a trial. Confirmation rechecks under the row lock.
export async function canBookMed(db, phone, due) {
  if (!due) return false;
  const { rows } = await db.query(
    `select reminders < 28 and ends_at > greatest(clock_timestamp(),to_timestamp($2::float8/1000))
      as available from vyva_private.med_trial where subject=$1`,[subject(phone),due]);
  return !rows.length || rows[0].available;
}
