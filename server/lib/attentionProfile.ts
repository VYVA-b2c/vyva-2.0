import type { Pool, PoolClient } from "pg";
export async function directProfile(db: Pool | PoolClient, owner:string, lock=false){
  const r=await db.query(`select u.id from users u join profiles p on p.id=u.active_profile_id
    where u.id=$1 and p.id=u.id and not exists(select 1 from profile_memberships m
    where m.user_id=u.id and m.profile_id=p.id and m.status='active' and m.role<>'elder')
    ${lock?'for update of u':''}`,[owner]);
  return r.rows.length===1;
}
