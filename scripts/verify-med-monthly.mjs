import {PGlite} from '@electric-sql/pglite'
import {readFileSync} from 'node:fs'
import {randomUUID} from 'node:crypto'
import assert from 'node:assert/strict'
import {profile,reserveScan} from '../server/lib/medScanBudget.mjs'
const pg=new PGlite()
for(const path of ['med-scan-budget','med-scan-monthly'])await pg.exec(readFileSync(new URL('../drafts/'+path+'.sql',import.meta.url),'utf8'))
const pool={connect:async()=>({release(){},async query(sql,v=[]){
 const r=await pg.query(sql,v)
 return {rows:r.rows,rowCount:r.rows.length||r.affectedRows}
}})}
await pg.query("INSERT INTO med_scan_private.budget VALUES(1,false,$1,'2025-01-01 00:00:00+00',500,10000000,20000,500,10000000,true)",[profile])
const id=randomUUID()
process.env.MED_SCAN_MONTHLY_ENABLED='true'
assert.equal(await reserveScan(pool,id),429)
await pg.exec("update med_scan_private.budget set approved=true,monthly_enabled=false")
assert.equal(await reserveScan(pool,id),429)
await pg.exec("update med_scan_private.budget set monthly_enabled=true")
assert.equal(await reserveScan(pool,id),200)
assert.equal(await reserveScan(pool,id),409)
for(const setting of ['cap_micro_usd=10000001','request_cap=501','reserve_micro_usd=1']){
  await pg.exec('update med_scan_private.budget set '+setting)
  assert.equal(await reserveScan(pool,randomUUID()),429)
  await pg.exec('update med_scan_private.budget set cap_micro_usd=10000000,request_cap=500,reserve_micro_usd=20000')
}
await pg.exec('update med_scan_private.budget set used_requests=499,used_micro_usd=9980000')
assert.equal(await reserveScan(pool,randomUUID()),200)
assert.equal(await reserveScan(pool,randomUUID()),429)
await pg.close()
console.log('Renewal, approval, replay and cap passed')
