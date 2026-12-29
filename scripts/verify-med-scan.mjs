import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import { scanGate, scanMedicine } from "../server/routes/medScan.mjs";

import {randomUUID} from "node:crypto";
const ledger=new Set();
let unavailable=false;
const pool={async connect(){
 if(unavailable)throw Error('unavailable');
 return {release(){},async query(sql,params){
  if(sql.startsWith("UPDATE"))return {rowCount:1,rows:[{reserve_micro_usd:1}]};
  if(sql.startsWith("INSERT")){
    if(ledger.has(params[0]))throw Object.assign(Error(),{code:"23505"});
    ledger.add(params[0]);return {rowCount:1};
  }
 }};
}};
const h={origin:"https://start.vyva.life","x-med-source":"box","x-med-language":"en","x-med-consent":"cloud-v2","x-med-request":randomUUID(),"content-type":"image/jpeg"};
const req={get:k=>h[k]};
const res=Object.assign(new EventEmitter(),{set(k,v){assert.equal(v,"private, no-store")},sendStatus:s=>s,json:v=>v});
const gate=()=>scanGate(req,res,()=>200);
process.env.MED_SCAN_ENABLED="false";
assert.equal(gate(),503);
Object.assign(process.env,{MED_SCAN_ENABLED:"true",MED_SCAN_PRIVACY_REVIEWED:"true",MED_SCAN_OPENAI_KEY:"mock"});
for(const k of Object.keys(h)){
  const previous=h[k];h[k]="invalid";assert.notEqual(gate(),200);h[k]=previous;
}
for(const key of ['MED_SCAN_ENABLED','MED_SCAN_PRIVACY_REVIEWED','MED_SCAN_OPENAI_KEY']){
  const saved=process.env[key];delete process.env[key];assert.equal(gate(),503);process.env[key]=saved;
}
const row={name:"Sample",strength:"5 mg/ml",dose:"",freq:"",instructions:""};
let output, calls=0;
globalThis.fetch=async (url,opts)=>{
  calls++;
  assert.equal(url,"https://api.openai.com/v1/chat/completions");
  const body=JSON.parse(opts.body);
  assert.equal(body.model,"gpt-5.4-mini-2026-03-17");
  assert.equal(body.max_completion_tokens,2400);
  assert.equal(body.store,false);
  assert.equal(body.response_format.json_schema.strict,true);
  assert.equal(body.messages[1].content.length,2);
  assert(!body.tools);
  return {ok:true,json:async()=>({choices:[{finish_reason:"stop",message:{content:JSON.stringify(output)}}]})};
};
async function scan(medicines,source=h["x-med-source"],id=randomUUID()){
  h["x-med-request"]=id;
  output={source,medicines};
  req.body=Buffer.from("ffd8ffc0000b080100010001011100ffda0008010100003f0001ffd9","hex");
  const v=await scanMedicine(req,res,pool);
  assert(req.body.every(x=>x===0));return v;
}
req.body=Buffer.from("bad");assert.equal(await scanMedicine(req,res,pool),400);assert.equal(calls,0);
for(const language of ["en","fr","es","de","pt"]){
  h["x-med-language"]=language;
  h["x-med-source"]="box";assert.equal(gate(),200);
  assert.deepEqual(await scan([row]),{medicines:[row]});
  for(const field of ["dose","freq","instructions"])assert.equal(await scan([{...row,[field]:"unsafe"}]),422);
  for(const strength of ["50","50 ???","5 mg/","10 m?","unknown","5 mg or 10 mg"]){
    assert.equal((await scan([{...row,strength}])).medicines[0].strength,"");
  }
  for(const name of ["unknown","?Example","illegible","de","Example 20 mg"])assert.equal(await scan([{...row,name}]),422);
  assert.equal(await scan([row,row]),422);
  assert.equal(await scan([{...row,name:"de"}]),422);
  assert.equal((await scan([{...row,strength:"0,2 ml de colirio"}])).medicines[0].strength,"");
  assert.equal(await scan([row],"prescription"),422);
  h["x-med-source"]="prescription";assert.equal(gate(),200);
  const two=[row,{...row,name:"Example B",dose:"printed dose"}];
  assert.deepEqual(await scan(two),{medicines:two});
  assert.equal(await scan([{...row,patient:"private"}]),422);
  assert.equal(await scan([]),422);
}
const id=randomUUID();
assert.deepEqual(await scan([row],"prescription",id),{medicines:[row]});
const before=calls;
assert.equal(await scan([row],"prescription",id),409);
unavailable=true;assert.equal(await scan([row]),503);
assert.equal(calls,before);unavailable=false;
globalThis.fetch=async()=>{throw Error("unavailable")};
const failed=randomUUID();
assert.equal(await scan([row],"prescription",failed),503);
assert.equal(await scan([row],"prescription",failed),409);
console.log("Med scan mock checks passed");
