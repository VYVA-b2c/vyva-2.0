import { createHmac } from "node:crypto";

// Never accept trial identity or entitlement from wizard inputs.
export function subject(phone) {
  const key = process.env.B2C_TRIAL_KEY;
  if (!/^[a-f0-9]{64}$/.test(key ?? "") || !/^\+[1-9]\d{7,14}$/.test(phone))
    throw Error("Trial identity unavailable");
  return createHmac("sha256", key).update("trial-v1:" + phone).digest("hex");
}

// A confirmed public trial cannot establish ownership of an account schedule.
export const keepSchedule = {
  en: "Your existing schedule is unchanged.",
  fr: "Votre programme reste inchangé.",
  es: "Tu horario no ha cambiado.",
  de: "Ihr Zeitplan bleibt unverändert.",
  pt: "O seu horário não foi alterado.",
};

export const trialUnavailable = {
  en: "This session is outside your 7-day trial. Please check the date or sign in to VYVA.",
  fr: "Cette séance est hors de votre essai de 7 jours. Vérifiez la date ou connectez-vous à VYVA.",
  es: "Esta sesión queda fuera de tus 7 días de prueba. Comprueba la fecha o inicia sesión en VYVA.",
  de: "Diese Sitzung liegt außerhalb Ihrer 7 Testtage. Prüfen Sie das Datum oder melden Sie sich bei VYVA an.",
  pt: "Esta sessão está fora dos 7 dias de experiência. Verifique a data ou inicie sessão na VYVA.",
};

// Profile access comes only from the authenticated B2C route. Never trust a
// public request's plan, phone number, tier or alleged account identifier.
export async function accountBooking(db, actor, profile, phone, initial = true) {
  if (!actor || !profile || typeof phone !== "string" || !/^\+(34[6789]|33[1-9])\d{8}$/.test(phone)) return null;
  const { rows } = await db.query(
    `select p.subscription_status, p.subscription_tier, p.stripe_subscription_id,
       coalesce(nullif(p.phone_number,''),p.whatsapp_number) as phone
     from users u join profile_memberships m on m.user_id=u.id
     join profiles p on p.id=m.profile_id
     where u.id=$1 and p.id=$2 and (not $3::boolean or u.active_profile_id=p.id)
       and m.role='elder' and m.status='active' and p.account_status='enabled'
       and p.disabled_at is null`, [actor,profile,initial]);
  if (rows.length !== 1) return null;
  const row=rows[0];
  const number=String(row.phone ?? "").replace(/[\s().-]/g,"").replace(/^00/,"+");
  if (!row.stripe_subscription_id && (row.subscription_tier === "free" || row.subscription_status==="trial")) return {};
  if (number !== phone || row.subscription_status !== "active" ||
      !["essential","plus","premium","unlimited"].includes(row.subscription_tier) ||
      !/^sub_[A-Za-z0-9]+$/.test(row.stripe_subscription_id ?? "")) return null;
  if (["essential","plus"].includes(row.subscription_tier)) {
    const {rows:paid}=await db.query(`select 1 from vyva_package_checkouts c join vyva_package_periods b
      on b.subscription_id=c.subscription_id and b.profile_id=c.profile_id
      where c.account_id=$1 and c.profile_id=$2 and c.status='paid' and c.subscription_id=$3
      and b.plan_id=$4 and b.period_start<=now() and b.period_end>now() limit 1`,
      [actor,profile,row.stripe_subscription_id,row.subscription_tier]);
    if (!paid.length) return null;
  }
  const binding=createHmac("sha256",subject(phone))
    .update(JSON.stringify([actor,profile,row.stripe_subscription_id])).digest("hex");
  return { subscriber: { actor, profile, binding } };
}

async function stillPaid(db, subscriber, phone, initial=false) {
  const match=await accountBooking(db,subscriber.actor,subscriber.profile,phone,initial);
  return !!match?.subscriber && match.subscriber.binding === subscriber.binding;
}

const branches = new Map([["agent_1701mac6v9ezew4anvyf6ftya8pd","agtbrch_1701maymy4v1epwv41tcc9nqfmv8"],["agent_1801mac6p95fexzszqv43jd2qza9","agtbrch_9301maymy6q0ecktstngmvgm8psf"]]);
export function trialBranch(plan, agent) {
  return plan.trial ? branches.get(agent) : undefined;
}

// Keep legacy Med hashes only for usage, receipts and the pre-upgrade deadline.
// There is no reversible phone mapping to backfill. Reconcile under the same
// unique key on first use, regardless of which service is confirmed first.
export function medUsageId(phone) {
  subject(phone);
  return createHmac("sha256",process.env.B2C_TRIAL_KEY).update("med-trial-v1:"+phone).digest("hex");
}

export async function sharedWindow(db,phone,due) {
  if (!Number.isSafeInteger(due) || due >= Date.now()+604800000) return null;
  const trial=subject(phone);
  const {rows}=await db.query(`insert into vyva_private.consumer_trial as c(subject,ends_at)
    values ($1,least(clock_timestamp()+interval '168 hours',
      (select ends_at from vyva_private.med_trial where subject=$2)))
    on conflict(subject) do update set ends_at=least(c.ends_at,excluded.ends_at)
    returning floor(extract(epoch from ends_at)*1000)::bigint as deadline,
      ends_at > greatest(clock_timestamp(),to_timestamp($3::float8/1000)) as available`,
    [trial,medUsageId(phone),due]);
  return rows[0]?.available ? {trial,trialEndsAt:Number(rows[0].deadline)} : null;
}

export async function activateTrial(db, phone, due, subscriber = null) {
  if (subscriber) return await stillPaid(db,subscriber,phone,true) ? { subscriber } : null;
  if (process.env.B2C_PUBLIC_TRIAL !== "true") return {};
  return sharedWindow(db,phone,due);
}

// A conditional UPDATE serializes competing schedulers on the same number.
// Uncertain deliveries remain charged. Confirmation and STOP never call this.
export async function reserve(db, plan, phone, event, seconds = 0) {
  if (plan.subscriber) return !plan.trial && stillPaid(db,plan.subscriber,phone);
  if (!plan.trial) return true;
  if (plan.trial !== subject(phone) || !event || !Number.isInteger(seconds) ||
      seconds < 0 || seconds > 300) return false;
  const { rows } = await db.query(
    `update vyva_private.consumer_trial
     set messages=messages+$3, seconds=seconds+$4,
         claims=claims || jsonb_build_object($2::text,$4::integer)
     where subject=$1 and not (claims ? $2)
       and clock_timestamp() + $4 * interval '1 second' < ends_at
       and messages+$3<=50 and seconds+$4<=600 returning subject`,
    [plan.trial, event, seconds ? 0 : 1, seconds],
  );
  return rows.length === 1;
}

// Reserve the provider-enforced maximum. Do not rely on a prompt or a
// post-call callback to disconnect live calls.
// Callers can reject a calculated limit before reserving any trial minutes.
export async function trialVoice(db, plan, phone, call, agent, info, clientData, acceptLimit) {
  if (plan.subscriber) return !plan.trial && stillPaid(db,plan.subscriber,phone);
  if (!plan.trial) return true;
  if (!call || !agent || plan.trial !== subject(phone)) return false;
  const branchId = trialBranch(plan,agent) ?? plan.branchId;
  if (clientData && !branchId && agent.startsWith('agent_')) return false;
  if (branchId && clientData?.branch_id && clientData.branch_id !== branchId) return false;
  if (!info) {
    const response = await fetch("https://api.elevenlabs.io/v1/convai/agents/" +
      encodeURIComponent(agent) + (branchId ? "?branch_id=" + encodeURIComponent(branchId) : ""), {
        headers: { "xi-api-key": process.env.ELEVENLABS_API_KEY },
        redirect: "error", signal: AbortSignal.timeout(6000),
      });
    if (!response.ok) return false;
    info = await response.json();
  }
  const cap = info.conversation_config?.conversation?.max_duration_seconds;
  if ((branchId && info.branch_id !== branchId) || info.agent_id !== agent || !Number.isInteger(cap) || cap <= 0)
    return false;
  if (branchId && clientData) clientData.branch_id = branchId;
  const allowed = info.platform_settings?.overrides?.conversation_config_override
    ?.conversation?.max_duration_seconds === true;
  if (!clientData || !allowed)
    return cap <= 300 && (!acceptLimit || acceptLimit(cap)) &&
      reserve(db, plan, phone, "call:" + call, cap);
  if ((clientData.branch_id ?? null) !== (branchId ?? null)) return false;

  // This read only sizes the request. reserve() enforces both limits atomically.
  const { rows } = await db.query(
    `select least(300,600-seconds,floor(extract(epoch from (ends_at-clock_timestamp())))-1)::int as available
       from vyva_private.consumer_trial where subject=$1`,
    [plan.trial],
  );
  const limit = Math.min(cap, rows[0]?.available);
  if (!Number.isInteger(limit) || limit < 60 || (acceptLimit && !acceptLimit(limit)) ||
      !await reserve(db, plan, phone, "call:" + call, limit)) return false;
  const overrides = clientData.conversation_config_override ?? {};
  clientData.conversation_config_override = {
    ...overrides,
    conversation: { ...overrides.conversation, max_duration_seconds: limit },
  };
  return true;
}

// Only after the existing authenticated event and appointment checks.
export async function settle(db, plan, duration) {
  if (!plan.trial || !plan.call || !Number.isFinite(duration) || duration < 0) return;
  await db.query(
    `update vyva_private.consumer_trial
     set seconds=seconds-(claims->>$2)::int+$3,
         claims=jsonb_set(claims,array[$2::text],'0'::jsonb)
     where subject=$1 and (claims->>$2)::int >= $3`,
    [plan.trial, "call:" + plan.call, Math.ceil(duration)],
  );
}
