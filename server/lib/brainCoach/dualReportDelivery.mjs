import { createHmac, randomBytes } from "node:crypto";

export function dualReportRecipient(phone, key) {
  return key ? createHmac("sha256", key).update("brain-dual-recipient:" + phone).digest("hex") : null;
}

export const dualVoiceReportPurpose = "vyva_demo_brain_dual_voice_v1";

export async function readyDualReports(pool, playPurpose, occurrence) {
  const { rows } = await pool.query(
    `select p.id, p.metadata from communications_log p
     join communications_log v on v.id::text=p.metadata->>'session'
       and v.recipient=p.metadata->>'scheduleId' and v.purpose=$2
     where p.purpose=$1 and p.metadata#>>'{dualDelivery,state}'='queued'
       and (p.metadata->>'expires')::bigint>$3 and (v.metadata->>'expires')::bigint>$3
       and jsonb_array_length(v.metadata->'rows')>0
       and ($4::text is null or (p.metadata->>'session'=$4 and p.metadata->>'scheduleId'=$5))
     order by p.created_at limit 12`,
    [playPurpose, dualVoiceReportPurpose, Date.now(), occurrence?.session ?? null, occurrence?.scheduleId ?? null],
  );
  return rows;
}

// The same write claims the only provider submission and creates its private
// report. An ambiguous provider outcome remains claimed for reconciliation.
export async function dispatchDualReport(pool, job, deps) {
  const play = job.metadata;
  const destination = await deps.prepare(play);
  if (!destination) return false;
  const { phone, sender } = destination;
  const token = deps.prefix + randomBytes(26).toString("hex");
  const delivery = { state: "sending", sender, recipient: deps.recipientHash(phone) };
  const report = { language: play.language, date: play.date, rows: deps.rows(play.marks),
    dual: { session: play.session, scheduleId: play.scheduleId }, expires: Date.now() + 30 * 86400000 };
  if (!report.rows.length) return false;

  const claimed = await pool.query(
    `with claim as (
       update communications_log set metadata=jsonb_set(metadata,'{dualDelivery}',$3::jsonb)
       where id=$1 and purpose=$2 and metadata#>>'{dualDelivery,state}'='queued'
         and (metadata->>'expires')::bigint>$4
       returning id
     )
     insert into communications_log(channel,recipient,purpose,status,metadata)
       select 'web',$5,$6,'accepted',$7::jsonb from claim returning id`,
    [job.id, deps.playPurpose, JSON.stringify(delivery), Date.now(), deps.hash(token), deps.reportPurpose, JSON.stringify(report)],
  );
  if (!claimed.rows.length) return false;

  let receipt;
  try {
    receipt = await deps.submit(destination, play, token, "brain-dual:" + job.id);
  } catch {
    // Meta can accept a request before the response is lost. A signed
    // callback may still supply its ID. Never submit the same report twice.
    await setSubmissionState(pool, job.id, deps.playPurpose, "unconfirmed");
    return false;
  }
  if (!receipt) {
    await setSubmissionState(pool, job.id, deps.playPurpose, "blocked");
    return false;
  }
  await setSubmissionState(pool, job.id, deps.playPurpose, "accepted", receipt);
  return true;
}

async function setSubmissionState(pool, id, purpose, state, receipt = null) {
  await pool.query(
    `update communications_log set
       metadata=jsonb_set(metadata,'{dualDelivery,state}',to_jsonb($3::text)),
       provider_message_id=coalesce(provider_message_id,$4)
     where id=$1 and purpose=$2 and metadata#>>'{dualDelivery,state}'='sending'
       and (provider_message_id is null or provider_message_id=$4)`,
    [id, purpose, state, receipt],
  );
}

export async function saveDualReportReceipt(pool, purpose, sender, receipt, recipientHash) {
  const row = /^brain-dual:([a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12})$/.exec(receipt.callback ?? "")?.[1];
  if (!recipientHash) return false;
  const result = await pool.query(
    `update communications_log set provider_message_id=$3,
       metadata=jsonb_set(metadata,'{dualDelivery}',(metadata->'dualDelivery') || $6::jsonb)
     where (id=$1::uuid or ($1::uuid is null and provider_message_id=$3))
       and purpose=$2 and metadata#>>'{dualDelivery,sender}'=$4
       and metadata#>>'{dualDelivery,recipient}'=$5
       and (provider_message_id is null or provider_message_id=$3)
       and (coalesce((metadata#>>'{dualDelivery,rank}')::int,0)<$7 or
         ((metadata#>>'{dualDelivery,rank}')::int=$7 and metadata#>>'{dualDelivery,at}'<$8))
     returning id`,
    [row ?? null, purpose, receipt.id, sender, recipientHash, JSON.stringify({
      state: receipt.status, rank: { sent: 1, failed: 2, delivered: 3, read: 4 }[receipt.status],
      at: receipt.at, errors: receipt.status === "failed" ? receipt.errors.map(error => error.code) : [],
    }), { sent: 1, failed: 2, delivered: 3, read: 4 }[receipt.status], receipt.at],
  );
  return result.rows.length === 1;
}
