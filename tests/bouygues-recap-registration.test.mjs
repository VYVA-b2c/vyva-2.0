import test from 'node:test'
import assert from 'node:assert/strict'
import {template,submit} from '../server/lib/bouyguesRecap.mjs'
const env={META_VYVA_HEALTH_ACCESS_TOKEN:'mock',META_VYVA_HEALTH_SEND_ENABLED:'true'}
const data={firstName:'Rose',phone:'+33639980001',invite:'a'.repeat(64),consent:true,items:[[0,'12345',['10:30']],[1,'67',['11:00']],[2,'1234567',['09:45']],[3,null,null],[4,['courses'],'appel']]}
test('one verified registration, all five activities, no repeat',async()=>{
 let submitted=0,used=false,proof=''
 const allow=async (code,phone)=>{assert.equal(phone,data.phone);proof ||= code;return code===proof?Date.now()+60000:0}
 const claim=async()=>!used&&(used=true)
 const request=async(url,o)=>({ok:true,json:async()=>{
  if(o.method==='POST'){
   submitted++
   const msg=JSON.parse(o.body)
   const [first,summary,end]=msg.template.components[0].parameters.map(p=>p.text)
   assert.equal(first,'Rose');assert.equal(end,first)
   for(const s of ['📞','🧠','💊','❤️','🛎️','09h45','10h30','11h00'])assert(summary.includes(s))
   return {messages:[{id:'wamid.test'}]}
  }
  return url.includes('templates')?{data:[{...template,status:'APPROVED'}]}:{id:'1415540394986232',display_phone_number:'+34856634176'}
 }})
 const send=d=>submit(d,env,allow,claim,request)
 assert.equal(await send({...data,consent:false}),400)
 assert.equal(await send({...data,address:'test'}),400)
 assert.equal(await submit(data,env,async()=>0,claim,request),428)
 assert.equal(submitted,0)
 assert.deepEqual((await Promise.all([send(data),send(data)])).sort(),[202,409])
 assert.equal(await send({...data,items:[[3,null,null]]}),428)
 assert.equal(submitted,1)
})