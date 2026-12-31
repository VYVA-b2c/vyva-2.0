import test from 'node:test';
import assert from 'node:assert/strict';
import { build } from 'esbuild';
import * as report from '../server/lib/brainCoach/scheduledReport.mjs';
import * as contract from '../shared/brain-reporting.mjs';

test('scheduled reader checks current ownership and opt-out before exposing only exercise fields', async () => {
  const binding = {scheduleId:'one',session:'session',confirmed:1000,sender:'sender'};
  const dual = {scheduleId:'one',session:'session'};
  const metadata = {language:'en',date:'2026-12-01T10:00:00.000Z',rows:[],binding,dual,
    touchStatus:'pending',touchUntil:Date.now()+60000};
  const voice = {activity:'reverse_digits',level:2,correct:1,possible:2};
  let active = {...binding}, stopped = false, ownerId = 'one', voiceReads = 0;
  const mocks = {
    pool:{query: async (sql, args) => {
      assert.match(sql,/expires/);
      if (sql.includes("metadata->'rows'")) {
        voiceReads++;
        assert.deepEqual(args.slice(0,2),['session','one']);
        return {rows:[{rows:[{...voice,privateValue:'never return'}]}]};
      }
      return {rows:[{metadata}]};
    }},
    read:async () => ({active}), owner:() => ({id:ownerId}),
    reveal:()=>'+34000000000', hash:()=> 'digest', scheduledReportToken:/^fixture$/,
    marketSender:()=>({tokenEnv:'mock',appSecretEnv:'mock'}), registeredSenders:()=>[],
    routeFor:()=>({phoneId:'sender'}),liveScheduledRelayKey:()=> 'fixture',
    scheduledContactOptedOut:async () => stopped
  };
  const bundle = await build({entryPoints:['server/routes/publicBrain.mjs'],bundle:true,
    platform:'node',format:'cjs',write:false,plugins:[{name:'fixture',setup(builder) {
      builder.onResolve({filter:/.*/}, args => args.kind === 'entry-point' ? undefined : {path:args.path,external:true});
    }}]});
  const mod = {exports:{}};
  const stub = name => name.endsWith('/scheduledReport.mjs') ? report :
    name.endsWith('/brain-reporting.mjs') ? contract : mocks;
  new Function('module','exports','require','process','fetch',bundle.outputFiles[0].text)(
    mod,mod.exports,stub,{env:{VERCEL_ENV:'production',B2C_CHECKIN_SCHEDULE_KEY:'a'.repeat(64),mock:'fixture'}},
    () => {throw Error('Network disabled');});
  const read = () => mod.exports.readBrainReport({body:{token:'fixture'}},{
    set:()=>{},json:data=>data,sendStatus:code=>code
  });
  assert.deepEqual(await read(),{language:'en',date:metadata.date,rows:[],touchStatus:'pending',
    voice:{status:'scored',rows:[voice]}});
  stopped=true; assert.equal(await read(),404);
  stopped=false; ownerId='other'; assert.equal(await read(),404);
  ownerId='one'; active.confirmed++; assert.equal(await read(),404);
  active={...binding}; dual.session='other'; assert.equal(await read(),404);
  dual.session='session'; delete metadata.binding; assert.equal(await read(),404);
  assert.equal(voiceReads,1);
});
