// Offline surrogate only. No PostgreSQL migration or external connection.
import {DatabaseSync} from 'node:sqlite'
import {Worker,isMainThread,workerData,parentPort} from 'node:worker_threads'
import {randomUUID} from 'node:crypto'
import {mkdtempSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import assert from 'node:assert/strict'
import {profile,reserveScan} from '../server/lib/medScanBudget.mjs'
if(!isMainThread){
  const db=new DatabaseSync(':memory:')
  db.prepare('ATTACH ? AS med_scan_private').run(workerData.file)
  db.exec('PRAGMA busy_timeout=10000')
  const pool={async connect(){return {release(){},async query(sql,params=[]){
    try{
      const stmt=db.prepare(sql.replace(/\$\d/g,'?'))
      if(sql.startsWith('UPDATE')){
        const rows=stmt.all(...params);return {rows,rowCount:rows.length}
      }
      return {rowCount:stmt.run(...params).changes}
    }catch(e){if(e.errcode===1555)e.code='23505';throw e}
  }}}}
  const status=await reserveScan(pool,workerData.id)
  db.close()
  parentPort.postMessage(status)
}else{
  const dir=mkdtempSync(join(tmpdir(),'scan-budget-'))
  const file=join(dir,'offline.db')
  const db=new DatabaseSync(file)
  const attempt=id=>new Promise((ok,no)=>new Worker(new URL(import.meta.url),{workerData:{file,id}}).once('message',ok).once('error',no))
  const race=ids=>Promise.all(ids.map(attempt))
  try{
    assert.equal(await attempt(randomUUID()),503)
    db.exec(`CREATE TABLE budget(singleton INTEGER PRIMARY KEY,approved INTEGER,profile TEXT,valid_until TEXT,request_cap INTEGER,cap_micro_usd INTEGER,reserve_micro_usd INTEGER,used_requests INTEGER,used_micro_usd INTEGER);
      CREATE TABLE reservations(request_id TEXT PRIMARY KEY,reserved_micro_usd INTEGER);`)
    assert.equal(await attempt(randomUUID()),429)
    db.prepare("INSERT INTO budget VALUES(1,0,?,'2999-01-01',8,11,3,0,0)").run(profile)
    assert.equal(await attempt(randomUUID()),429)
    db.exec("UPDATE budget SET approved=1")
    const repeat=randomUUID()
    const same=await race(Array(8).fill(repeat))
    assert.equal(same.filter(s=>s===200).length,1)
    assert.equal(same.filter(s=>s===409).length,7)
    const results=await race(Array.from({length:12},()=>randomUUID()))
    assert.equal(results.filter(s=>s===200).length,2)
    assert.equal(results.filter(s=>s===429).length,10)
    assert.equal(db.prepare('SELECT used_micro_usd FROM budget').get().used_micro_usd,9)
    db.exec('UPDATE budget SET cap_micro_usd=100,request_cap=4')
    assert.equal(await attempt(repeat),409)
    const last=await race(Array.from({length:6},()=>randomUUID()))
    assert.equal(last.filter(s=>s===200).length,1)
    assert.equal(last.filter(s=>s===429).length,5)
    assert.equal(db.prepare('SELECT count(*) AS n FROM reservations').get().n,4)
    console.log('PASS: missing schema, empty/disabled allocation, replay, spend and request ceilings, 26 concurrent attempts across 3 rounds')
  }finally{db.close();rmSync(dir,{recursive:true,force:true})}
}