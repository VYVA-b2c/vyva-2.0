// One shared, finite allocation. Renewal requires both database and server opt-in.
// Reprice and reapprove whenever model, input bounds or output ceiling change.
export const profile = "gpt-5.4-mini-2026-03-17:high:1800:2400:v1";
export function validRequest(id) {
  return typeof id==="string" && /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i.test(id);
}
export async function reserveScan(pool,id) {
  if(!validRequest(id))return 400;
  const db=await pool.connect();
  let discard=false;
  try {
    await db.query("BEGIN");
    if(process.env.MED_SCAN_MONTHLY_ENABLED==="true"){
      await db.query("SELECT med_scan_private.roll_month($1)",[profile]);
    }
    // Concurrent writers serialize on this row. The unique insert below
    // rolls back this debit on replay. Commit BEFORE the external request.
    const result=await db.query(`UPDATE med_scan_private.budget
      SET used_requests=used_requests+1,
          used_micro_usd=used_micro_usd+reserve_micro_usd
      WHERE singleton=1 AND approved AND profile=$1
        AND valid_until>CURRENT_TIMESTAMP
        AND request_cap<=500 AND cap_micro_usd<=10000000
        AND request_cap>used_requests AND reserve_micro_usd=20000
        AND cap_micro_usd-used_micro_usd>=reserve_micro_usd
      RETURNING reserve_micro_usd`,[profile]);
    if(result.rowCount!==1){
      await db.query("ROLLBACK");
      return 429;
    }
    const entry=await db.query(`INSERT INTO med_scan_private.reservations
      (request_id,reserved_micro_usd) VALUES ($1,$2)`,[id,result.rows[0].reserve_micro_usd]);
    if(entry.rowCount!==1)throw Error("Reservation unavailable");
    await db.query("COMMIT");
    return 200;
  } catch(error) {
    try { await db.query("ROLLBACK"); } catch { discard=true; }
    return error?.code==="23505"?409:503;
  } finally {
    db.release(discard);
  }
}
