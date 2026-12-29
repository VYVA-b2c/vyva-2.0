import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import { scanGate, scanMedicine } from "../server/routes/medScan.mjs";

const h={origin:"https://start.vyva.life","x-med-source":"box","x-med-language":"en","x-med-consent":"cloud-v1","content-type":"image/jpeg"};
const req={get:k=>h[k]};
const res=Object.assign(new EventEmitter(),{set(k,v){assert.equal(v,"private, no-store")},sendStatus:s=>s,json:v=>v});
const gate=()=>scanGate(req,res,()=>200);
process.env.MED_SCAN_ENABLED="false";
assert.equal(gate(),503);
Object.assign(process.env,{MED_SCAN_ENABLED:"true",MED_SCAN_PRIVACY_REVIEWED:"true",MED_SCAN_OPENAI_KEY:"mock"});
for(const k of Object.keys(h)){
  const previous=h[k];h[k]="invalid";assert.notEqual(gate(),200);h[k]=previous;
}
const row={name:"Sample",strength:"5 mg/ml",dose:"",freq:"",instructions:""};
let output, calls=0;
globalThis.fetch=async (url,opts)=>{
  calls++;
  assert.equal(url,"https://api.openai.com/v1/chat/completions");
  const body=JSON.parse(opts.body);
  assert.equal(body.store,false);
  assert.equal(body.response_format.json_schema.strict,true);
  assert.equal(body.messages[1].content.length,2);
  assert(!body.tools);
  return {ok:true,json:async()=>({choices:[{finish_reason:"stop",message:{content:JSON.stringify(output)}}]})};
};
async function scan(medicines,source=h["x-med-source"]){
  output={source,medicines};
  req.body=Buffer.from("ffd8ffc0000b080100010001011100ffda0008010100003f0001ffd9","hex");
  const v=await scanMedicine(req,res);
  assert(req.body.every(x=>x===0));return v;
}
req.body=Buffer.from("bad");assert.equal(await scanMedicine(req,res),400);assert.equal(calls,0);
for(const language of ["en","fr","es","de","pt"]){
  h["x-med-language"]=language;
  h["x-med-source"]="box";assert.equal(gate(),200);
  assert.deepEqual(await scan([row]),{medicines:[row]});
  for(const field of ["dose","freq","instructions"])assert.equal(await scan([{...row,[field]:"unsafe"}]),422);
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
globalThis.fetch=async()=>{throw Error("unavailable")};
assert.equal(await scan([row]),503);
console.log("Med scan mock checks passed");
