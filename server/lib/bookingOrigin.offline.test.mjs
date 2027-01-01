import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { randomUUID, createHmac } from 'node:crypto';
import assert from 'node:assert/strict';
import { acceptsBooking, bookingCors, bookingPaths } from './bookingOrigin.mjs';

// Exercise source handlers without importing modules with database/provider initialization.
const read = file => readFileSync(new URL(file, import.meta.url),'utf8');
const between = (src,a,b) => {
  const i=src.indexOf(a), j=src.indexOf(b,i+1);
  assert(i>=0 && j>i, a);
  return src.slice(i,j).replaceAll('export ','').replace(/:(Request|Response|object)\b/g,'');
};
const fn=(src,name)=>between(src,'function '+name+'(','\n}')+'\n}';
const brain=read('./brainSchedule.mjs'), check=read('./publicCheckin.mjs');
const wellness=read('./wellnessSchedule.mjs'), med=read('./medReminder.mjs');
const route=name=>read('../routes/public'+name);
const routes=route('Brain.mjs'), checkRoutes=route('Checkin.ts');
const run=(code,ctx)=>vm.runInNewContext(code,ctx,{timeout:1000});
const ctx={localDay:()=> '2030-01-01',validZone:()=>true,valid:()=>true,next:()=>1,
  nextMed:()=>Date.now()+60000,day:86400000,greetingName:()=>null,
  voiceKeys:[],touchKeys:['calm-breathing'],languages:{en:true},copy:{en:true},
  checkinMarket:()=> 'ES',trustedContact:()=>null};
const plans=run([
  fn(brain,'plan'),fn(check,'schedule'),fn(med,'singlePlan'),fn(med,'medPlan'),
  between(wellness,'const standing =','import { localDay'),fn(wellness,'wellnessPlan'),
  '({plan,schedule,medPlan,wellnessPlan})'
].join('\n'),ctx);
const common={consent:true,language:'en',phone:'+34600000000',timeZone:'Europe/Madrid'};
const weekly={...common,channel:'whatsapp',days:[2],time:'10:00',retries:0,delay:0};
const samples={
  brain:{...weekly,mode:'touch',games:['calm-breathing'],start:'2030-01-01',end:null,voiceLevel:null,touchLevel:2},
  checkin:weekly,
  med:{...common,times:['10:00'],days:'2'},
  wellness:{...common,canal:'whatsapp',jours:'2',mode:'ecran',position:'assis',rythme:'doux',
    heure:'10:00',debut:'2030-01-01',fin:'sans_fin',jeux:['calm-breathing']}
};
const start='https://start.vyva.life', legacy='https://vyva-demo.mokadigital.chatgpt.site';
const v2='https://v2.vyva.life';
const app=read('../index.ts');
assert(app.indexOf('app.all(bookingPaths, bookingCors)')>=0);
assert(app.indexOf('app.all(bookingPaths, bookingCors)')<app.indexOf('const defaultCors'));
assert(app.includes('authMiddleware, requireUser'));
assert(app.includes('req.get("origin") !== "https://v2.vyva.life"'));
const calls=[];
function harness(service) {
  const state=new Map();
  const db={query:async(sql,params)=>{
    const [id]=params;
    if(sql.includes('insert into communications_log')){
      if(state.has(id))return {rows:[]};
      state.set(id,JSON.parse(params[3]));
    } else if(sql.includes('select metadata'))return {rows:[{metadata:state.get(id)}]};
    else if(sql.includes('update communications_log')){
      const x=state.get(id);
      if(x.pending)x.pending.parent=params[2];
      else Object.assign(x,{phase:'pending',parent:params[3]});
    } else throw Error('unexpected query');
    return {rows:[{id}]};
  }};
  const transport=async()=>{calls.push(service);return 'wamid.synthetic'};
  const route={phoneId:'fake',accountId:'fake'};
  const c={key:'a'.repeat(64),route};
  const deps={guestReceipt:()=>({}),...plans,db,pool:db,acceptsBooking,randomUUID,createHmac,enabled:()=>true,
    purpose:service,invitePurpose:'invite',protect:()=> 'sealed',allowed:(phone,r)=>phone===common.phone&&r===route,invitation:phone=>({to:phone.slice(1)}),inviteBody:()=>({}),
    invitationId:()=> 'invite',matchesRoute:()=>true,inviteFor:()=>'',readyInvite:()=>true,
    checkinMarket:()=> 'ES',active:()=>c,forPhone:()=>c,nextDue:()=>1,eligible:async()=>true,
    eligibility:()=>async()=>true,send:transport,
    graph:async(c,url,body)=>body?{messages:[{id:await transport()}]}:{data:[{}]}};
  const request=run([
    fn(check,'identity'),between(brain,'function owner(','  function invitation('),'async '+between(brain,'function request(','  async function receive('),'async '+fn(check,'invite'),
    '({request,invite})'
  ].join('\n'),deps);
  Object.assign(deps,request,{store:request});
  const handlers=run([
    'async '+fn(routes,'confirmSchedule'),'async '+fn(routes,'confirmBrain'),
    fn(routeFile('Med'),'confirmMed'),fn(routeFile('Wellness'),'confirmWellness'),
    'async '+fn(checkRoutes,'requestWeeklyCheckin'),
    '({brain:confirmBrain,med:confirmMed,wellness:confirmWellness,checkin:requestWeeklyCheckin})'
  ].join('\n'),deps);
  function routeFile(name){return read('../routes/public'+name+'.mjs')}
  return async (origin,{method='POST',json=true,account,body=samples[service],headers={}}={})=>{
    const req={method,body,path:'/api/public/'+service+'/confirm',is:()=>json,
      get:k=>({origin,'access-control-request-method':'POST','access-control-request-headers':'content-type',...headers})[k]};
    const res={locals:{accountBooking:account},headers:{},vary(){},set(k,v){this.headers[k]=v},
      sendStatus(code){this.code=code},status(code){this.code=code;return this},end(){},json(data){this.data=data}};
    let ok=!!account;
    if(!account)bookingCors(req,res,()=>{ok=true});
    if(ok)await handlers[service](req,res);
    return {code:res.code,data:res.data,headers:res.headers,stored:[...state.values()]};
  };
}
for(const path of bookingPaths){
  assert(app.includes('app.post("'+path+'"'));
  const service=path.split('/')[3];
  for(const origin of [start,legacy]){
    const invoke=harness(service);
    const pre=await invoke(origin,{method:'OPTIONS'});
    assert.equal(pre.code,204);
    assert.equal(pre.headers['Access-Control-Allow-Origin'],origin);
    assert.equal(pre.headers['Access-Control-Allow-Headers'],'Content-Type');
    assert.equal(pre.headers['Access-Control-Allow-Credentials'],undefined);
    for(const headers of [{'access-control-request-headers':'authorization'},{'access-control-request-method':'PATCH'}])
      assert.equal((await invoke(origin,{method:'OPTIONS',headers})).code,403);
    assert.equal((await invoke(origin,{json:false})).code,403);
    assert.equal((await invoke(origin,{body:{...samples[service],consent:false}})).code,400);
    const count=calls.length;
    const r=await invoke(origin);
    assert.equal(r.code,202,service);
    assert.equal(r.data.status,'pending');
    assert.equal(r.stored.length,1);
    assert.equal(r.stored[0].active,undefined);
    assert.equal((await invoke(origin)).code,service==='checkin'?202:429);
    assert.equal(calls.length,count+1);
  }
  for(const origin of [undefined,'null',start+'.invalid',v2,'http://start.vyva.life']) {
    for(const method of ['POST','OPTIONS']){
      const r=await harness(service)(origin,{method});
      assert.equal(r.code,403);
      assert.equal(r.headers['Access-Control-Allow-Origin'],undefined);
    }
  }
  if(service!=='med'){
    assert.equal((await harness(service)(v2,{account:{}})).code,202);
    assert.equal((await harness(service)('https://invalid.example',{account:{}})).code,403);
  }
  console.log(service,'OK');
}
assert.equal(calls.length,11);
console.log('Synthetic sends',calls.length);
