import {test} from 'node:test'
import assert from 'node:assert/strict'
import {submit,template} from '../server/lib/bouyguesRecap.mjs'
import {createHash} from 'node:crypto'
test('short session requires the same sender and tab, with independent one-use claims',async()=>{
 const data={verification:'session-v1',invite:'a'.repeat(64),phone:'+33639980001',consent:true,firstName:'Marie',items:[[0,'1',['10:30']]]}
 const env={META_VYVA_HEALTH_ACCESS_TOKEN:'mock',META_VYVA_HEALTH_SEND_ENABLED:'true'}
 const key=createHash('sha256').update(JSON.stringify(['bouygues-session-v1',data.invite,data.phone])).digest('hex')
 const proof='Je souhaite recevoir mon récapitulatif VYVA sur WhatsApp. Code '+key.slice(0,20)
 let expiry=0,sent=0
 const claims=new Set()
 const send=change=>submit({...data,...change},env,async(code,phone)=>code===proof&&phone===data.phone?expiry:0,
 async(code,phone,id)=>{if(!id||claims.has(id))return false;claims.add(id);return true},
 async(url,o)=>({ok:true,json:async()=>o.method==='POST'?{messages:[{id:String(++sent)}]}:url.includes('templates')?{data:[{...template,status:'APPROVED'}]}:{id:'1415540394986232',display_phone_number:'+34856634176'}}))
 assert.equal(await send({}),428)
 expiry=Date.now()+60000
 assert.equal(await send({consent:false}),400)
 assert.equal(await send({phone:'+33639980002'}),428)
 assert.equal(await send({invite:'b'.repeat(64)}),428)
 assert.equal(await send({}),202)
 assert.equal(await send({}),409)
 assert.equal(await send({items:[[0,'1',['12:30']]]}),202)
 expiry=Date.now()-1
 assert.equal(await send({items:[[0,'1',['14:30']]]}),428)
 assert.equal(sent,2)
})
