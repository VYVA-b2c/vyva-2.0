import {test} from 'node:test'
import assert from 'node:assert/strict'
import {message,responses,runDue,tpl} from '../server/lib/bouyguesMedication.mjs'
const job={id:'12345678-1234-1234-1234-123456789abc',phone:'+33639980001',firstName:'Marie',time:'10:00'}
const meta={name:tpl,language:'fr',status:'APPROVED',category:'UTILITY',components:[{type:'BODY',text:"Bonjour {{1}} 👋\n\n💊 C’est l’heure de votre rappel de {{2}}.\n\nAvez-vous pensé à prendre vos médicaments ?\n\nVotre VYVA 💜"},{type:'BUTTONS',buttons:['C’est fait','Me rappeler dans 15 min','Appelez-moi'].map(text=>({type:"QUICK_REPLY",text}))}]}
test('reply routing and verified sender scope',()=>{
 const btn=message(job).template.components.slice(1)
 const value={metadata:{phone_number_id:"1415540394986232"},messages:btn.map((b,i)=>({type:"button",id:String(i),from:job.phone.slice(1),context:{id:'wamid.test'},button:b.parameters[0]}))}
 const payload={entry:[{id:"1154439700568227",changes:[{field:"messages",value}]}]}
 assert.deepEqual(responses(payload).map(i=>i.data.action),['taken','snooze','callback'])
 value.messages=[{type:"text",text:{body:"STOP"},from:job.phone.slice(1)}]
 assert.equal(responses(payload)[0].op,'stop')
 value.metadata.phone_number_id='other'
 assert.deepEqual(responses(payload),[])
})
test("no sends before approval, no retry after uncertain provider response",async()=>{
 process.env.META_VYVA_HEALTH_ACCESS_TOKEN="mock"
 process.env.META_VYVA_HEALTH_SEND_ENABLED="true"
 let posts=0, finish=0, pending=true, claimed=false
 const rpc=async op=>{if(op==='due')return [{id:'test'}];if(op==='reserve'){if(claimed)return {};claimed=true;return job}if(op==='finish')finish++}
 const http=async (url,opts)=>{
  if(opts.method==='POST'){posts++;throw Error('timeout')}
  return Response.json(url.includes('templates')?{data:[{...meta,status:pending?'PENDING':'APPROVED'}]}:{id:'1415540394986232',display_phone_number:'+34856634176'})
 }
 const run=()=>runDue(async()=>false,rpc,http)
 assert.equal(await run(),0);assert(!claimed);pending=false
 await assert.rejects(run,/timeout/);await run()
 assert.equal(posts,1);assert.equal(finish,1)
})