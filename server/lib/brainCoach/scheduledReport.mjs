import { createHash } from 'node:crypto';
import { localDay } from '../scheduleZone.mjs';
import { synthetic } from '../../../shared/brain-reporting.mjs';

// Never include private binding fields in the response.
export function reportBinding(play) {
  if (!play?.scheduleId || !play.session || !play.sender || !Number.isSafeInteger(play.confirmed)) return null;
  return {scheduleId:play.scheduleId, session:play.session, confirmed:play.confirmed, sender:play.sender};
}

export function occurrenceId(binding) {
  const id = createHash('sha256').update(JSON.stringify(['brain-report/1',binding.scheduleId,
    binding.session,binding.confirmed,binding.sender])).digest('hex').slice(0,32);
  return id.replace(/(.{8})(.{4})(.{4})(.{4})(.{12})/, '$1-$2-$3-$4-$5');
}

export function currentPermission(active, binding, now = Date.now()) {
  return Boolean(active && reportBinding(binding) && !synthetic(active) &&
    active.sender === binding.sender && active.confirmed === binding.confirmed &&
    (!active.end || localDay(now,active.timeZone) <= active.end) &&
    (active.trialEndsAt == null || active.trialEndsAt > now));
}

// Atomic insert selects a single sender. A late Touch completion updates only
// the marks on that same token, leaving the original expiry unchanged.
export async function saveReport(db, purpose, recipient, metadata) {
  const id = occurrenceId(metadata.binding);
  const inserted = await db.query(
    `insert into communications_log(id,channel,recipient,purpose,status,metadata)
       values ($1,'web',$2,$3,'accepted',$4::jsonb) on conflict(id) do nothing returning id`,
    [id,recipient,purpose,JSON.stringify(metadata)]);
  if (inserted.rows.length === 1) return true;
  if (metadata.touchStatus !== 'pending') await finishTouch(db, purpose, metadata.binding, metadata.rows);
  return false;
}

// Refresh a Voice-first link even if template preflight is temporarily unavailable.
export async function finishTouch(db, purpose, binding, rows) {
  const result = await db.query(
    `update communications_log set metadata = metadata || $3::jsonb
       where id=$1 and purpose=$2 and metadata->'binding'=$4::jsonb
         and metadata->>'touchStatus'='pending' returning id`,
    [occurrenceId(binding),purpose,JSON.stringify({rows,touchStatus:rows.length ? 'scored' : 'unscored'}),
      JSON.stringify(binding)]);
  return result.rows.length === 1;
}

export function touchState(metadata, now = Date.now()) {
  if (metadata.rows.length) return 'scored';
  return metadata.touchStatus === 'pending' && metadata.touchUntil > now ? 'pending' : 'unscored';
}
