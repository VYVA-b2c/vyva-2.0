import { createHmac } from "node:crypto";
import { protect, reveal } from "./publicCheckin.mjs";

// Match packageBilling's reconciled checkout and current paid period. The
// active profile selector is relevant only at booking, not on every cron tick.
export async function paidProfile(db, actor, profile, booking = true) {
  if (!actor || !profile) return null;
  const { rows } = await db.query(`
    select p.stripe_subscription_id as subscription,
      coalesce(nullif(trim(p.whatsapp_number),''),p.phone_number) as phone
    from users u
    join profile_memberships m on m.user_id=u.id and m.status='active' and m.role='elder'
    join profiles p on p.id=m.profile_id and p.account_status='enabled' and p.disabled_at is null
    join vyva_package_checkouts c on c.account_id=u.id and c.profile_id=p.id
      and c.subscription_id=p.stripe_subscription_id and c.status='paid'
    join vyva_package_periods b on b.profile_id=p.id and b.subscription_id=p.stripe_subscription_id
      and b.plan_id=p.subscription_tier and b.period_start<=now() and b.period_end>now()
    where u.id=$1 and p.id=$2 and (not $3::boolean or u.active_profile_id=p.id)
      and p.subscription_status='active' and p.subscription_tier in ('essential','plus','premium')
    limit 1`, [actor,profile,booking]);
  const phone=rows[0]?.phone?.replace(/[\s().-]/g,"").replace(/^00/,"+");
  if (!rows[0]?.subscription) return null;
  if (!/^\+(?:33[67]|34[67])\d{8}$/.test(phone)) return {actor,profile,subscription:rows[0].subscription,phone:null};
  return {actor,profile,subscription:rows[0].subscription,phone};
}

export async function paidOwner(db,actor,profile,booking=true) {
  const owner=await paidProfile(db,actor,profile,booking);
  return owner?.phone ? owner : null;
}

export function paidRevision(key, owner) {
  return createHmac("sha256",key).update("med-paid:"+JSON.stringify(owner)).digest("hex");
}

export function bindPaid(key, owner, plan) {
  return {...plan,paid:protect(key,JSON.stringify(owner))};
}

export function sameOwner(key, old, next) {
  if (!next.paid) return false;
  const a=old.paid ? JSON.parse(reveal(key,old.paid)) : old.subscriber;
  if (!a) return false;
  const b=JSON.parse(reveal(key,next.paid));
  return a.actor===b.actor && a.profile===b.profile;
}

export async function stillPaid(db,key,phone,p) {
  if (!p.paid || p.trial) return false;
  const bound=JSON.parse(reveal(key,p.paid));
  if (phone!==bound.phone) return false;
  const current=await paidOwner(db,bound.actor,bound.profile,false);
  return current?.phone===phone && current.subscription===bound.subscription;
}
