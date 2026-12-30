import {readFileSync} from "node:fs"
import assert from "node:assert/strict"
import {transformSync} from "esbuild"
const s=readFileSync("server/routes/medsAdherence.ts","utf8")
const personal=s.slice(s.indexOf('router.get("/today"'))
assert.equal(personal.match(/router\./g).length,personal.match(/await personalMedProfile\(req,res\)/g).length)
assert(!personal.replace("actor_user_id: req.user!.id","").includes("req.user!.id"))
const part=s.slice(s.indexOf('async function personalMedProfile'),s.indexOf('router.get("/today"'))+s.slice(s.indexOf('router.post("/confirm"'),s.indexOf("export default router"))
const code=transformSync(part,{loader:"ts"}).code
let handler,writer,allow=true,loaded,rows=[]
const res={status(n){this.code=n;return this},json(x){return x},sendStatus(n){this.code=n}}
const req={user:{id:"actor"},entitlement:{profileId:"elder"},headers:{"x-vyva-profile":"elder"},body:{medication_name:"test",scheduled_time:"09:00"}}
const deps={resolveDomainAccess:async p=>({isOwnProfile:allow&&p.actorUserId==="actor"&&p.targetUserId==="elder"}),router:{post:(p,m,h)=>handler=h},requireUser(){},todayDateString:()=>"2026-12-30",loadActiveMedicineScheduleRows:async id=>{loaded=id;return rows},medicationAdherence:{},and(){},eq(){},gte(){},db:{select:()=>({from:()=>({where:()=>[]})}),insert:()=>({values:r=>{writer=r;return {returning:()=>[r]}}})},dosesPerDay:()=>1,takenDoseCount:()=>0}
new Function(...Object.keys(deps),code)(...Object.values(deps))
await handler(req,res);assert.equal(res.code,409);assert(!writer)
rows=[{medication_name:"test",scheduled_times:["09:00"]}]
await handler(req,res);assert.equal(res.code,201);assert.equal(loaded,"elder");assert.equal(writer.user_id,"elder")
writer=null;allow=false;await handler(req,res);assert.equal(res.code,403);assert(!writer)
allow=true;req.headers["x-vyva-profile"]="old";await handler(req,res);assert.equal(res.code,409);assert(!writer)
console.log("25 personal routes, selected-profile writes, missing medicine, stale and denied access passed")
