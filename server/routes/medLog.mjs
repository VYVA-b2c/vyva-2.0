// User-confirmed medicine events. No transcription, schedule activation or external dispatch.
import { validRequest } from "../lib/medScanBudget.mjs";
const time = /^(?:[01]\d|2[0-3]):[0-5]\d$/;
export async function medLog(req,res,pool,canCount) {
  res.set("Cache-Control","private, no-store");
  if (process.env.ACCOUNT_ACTIVITIES_ENABLED!=="true") return res.sendStatus(404);
  const user=req.user?.id, profile=req.get("X-VYVA-Profile");
  if (!user || !req.user.authProvider || !profile || req.entitlement?.profileId!==profile) return res.sendStatus(403);
  const b=req.body;
  if(req.method!=="GET" && (req.method!=="POST"||!req.is("application/json")||
    !validRequest(b?.requestId)||b.confirmed!==true||typeof b.id!=="string"||
    !["taken","missed","stock","symptom"].includes(b.kind))) return res.sendStatus(400);
  let db,discard=false;
  try {
    if(b?.kind==="stock" && !await canCount())return res.sendStatus(403);
    db=await pool.connect();
    await db.query("BEGIN");
    const reject=async code=>{await db.query("ROLLBACK");return res.sendStatus(code)};
    const access=await db.query(`SELECT p.id FROM users u
      JOIN profiles p ON p.id=u.active_profile_id
      JOIN profile_memberships m ON m.profile_id=p.id AND m.user_id=u.id
      WHERE u.id=$1 AND p.id=$2 AND p.disabled_at IS NULL AND p.account_status='enabled'
      AND m.status='active' AND m.role='elder' FOR UPDATE OF u,p,m`,[user,profile]);
    if(access.rowCount!==1)return await reject(403);
    const {rows}=await db.query(`SELECT id,display_name AS name,dose_text AS dosage,
      coalesce(nullif(trim(common_name),''),display_name) AS label,
      schedule_times AS times,updated_at::text AS revision,created_at,
      CASE WHEN inventory_tracking_enabled THEN coalesce(inventory_unit,dose_unit) END AS unit
      FROM my_medicines WHERE user_id=$1 AND status='active' ORDER BY id FOR UPDATE`,[profile]);
    if(req.method==="GET"){
      await db.query("COMMIT");
      return res.json({items:rows.map(({id,name,dosage,revision,times,unit})=>({id,name,dosage,revision,times,unit}))});
    }
    const row=rows.find(x=>x.id===b.id);
    if(!row||row.revision!==b.revision)return await reject(409);
    const at=b.at?new Date(b.at):null;
    if(at && (typeof b.at!=="string"||!Number.isFinite(+at)||at.toISOString()!==b.at||+at>Date.now()))return await reject(400);
    if(b.kind==="stock"){
      if(!row.unit||!Number.isInteger(b.quantity)||b.quantity<0||b.quantity>99999)return await reject(400);
      await db.query(`INSERT INTO medication_inventory_events
        (id,user_id,medicine_id,event_type,quantity,unit,occurred_on,source,actor_user_id,actor_role,metadata)
        VALUES($1,$2,$3,'stock_count',$4,$5,(now() at time zone 'UTC')::date,'manual',$2,'user','{"confirmed":true}')`,
        [b.requestId,profile,row.id,b.quantity,row.unit]);
      await db.query("UPDATE my_medicines SET updated_at=clock_timestamp() WHERE id=$1 AND user_id=$2",[row.id,profile]);
    }else if(b.kind==="symptom"){
      if(typeof b.note!=="string"||!b.note.trim()||b.note.length>320||/[\u0000-\u001f]/.test(b.note))return await reject(400);
      await db.query(`INSERT INTO medication_safety_cases
        (id,user_id,status,signal_type,suspected_medication,reaction,reaction_started_at,export_ready)
        VALUES ($1,$2,'draft','possible_side_effect',$3,$4,$5,false)`,[b.requestId,profile,row.name,b.note.trim(),at]);
    }else{
      if(!at||+at<+new Date(row.created_at)||!time.test(b.slot)||!row.times?.includes(b.slot)||
        rows.filter(x=>x.label===row.label).length!==1)return await reject(409);
      const date=at.toISOString().slice(0,10);
      const exists=await db.query(`SELECT 1 FROM medication_adherence WHERE user_id=$1 AND medication_name=$2
        AND scheduled_time=$3 AND (created_at AT TIME ZONE 'UTC')::date=$4::date LIMIT 1`,[profile,row.label,b.slot,date]);
      if(exists.rowCount)return await reject(409);
      await db.query(`INSERT INTO medication_adherence
        (id,user_id,medication_name,scheduled_time,status,confirmed_by,confirmed_taken_at,created_at)
        VALUES ($1,$2,$3,$4,$5,'user',$6,$7)`,[b.requestId,profile,row.label,b.slot,b.kind,b.kind==="taken"?at:null,at]);
    }
    await db.query("COMMIT");
    return res.status(201).json({saved:true});
  }catch(error){
    if(db)try{await db.query("ROLLBACK")}catch{discard=true}
    return res.sendStatus(error?.code==="23505"?409:503);
  }finally{db?.release(discard)}
}
