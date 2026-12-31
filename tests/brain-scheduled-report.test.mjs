import test from 'node:test';
import assert from 'node:assert/strict';
import { currentPermission, finishTouch, occurrenceId, reportBinding, saveReport, touchState } from '../server/lib/brainCoach/scheduledReport.mjs';

const binding = {scheduleId:'fixture', session:'occurrence', sender:'sender',confirmed:1000};
const active = {...binding,timeZone:'UTC'};
test('missing permission, a changed schedule, expiry and synthetic records fail closed', () => {
  assert.equal(currentPermission(active,binding),true);
  for (const record of [null,{...active,confirmed:2000},{...active,sender:'other'},
    {...active,synthetic:true},{...active,end:'2020-01-01'},{...active,trialEndsAt:500}])
    assert.equal(currentPermission(record,binding),false);
  assert.equal(currentPermission(active,undefined),false);
  assert.equal(reportBinding({...binding,session:null}),null);
  assert.notEqual(occurrenceId(binding), occurrenceId({...binding,session:'other'}));
});
test('one claim for either arrival order, late Touch and expiry preserve the Voice link', async () => {
  const touch = {binding,rows:[{activity:'sequence_memory',correct:75,possible:100}],touchStatus:'scored'};
  const voice = {binding,rows:[],touchStatus:'pending',touchUntil:10000};
  assert.equal(touchState(voice,5000),'pending');
  assert.equal(touchState(voice,10001),'unscored');
  for (const order of [[touch,voice],[voice,touch]]) {
    const saved = new Map();
    const db = {async query(sql,[id,recipient,purpose,body]) {
      if (sql.startsWith('insert') && !saved.has(id)) {
        saved.set(id,{...JSON.parse(body),recipient});
        return {rows:[{id}]};
      }
      if (sql.startsWith('update') && saved.get(id).touchStatus === 'pending')
        Object.assign(saved.get(id),JSON.parse(purpose));
      return {rows:[]};
    }};
    assert.equal(await saveReport(db,'report','first',order[0]),true);
    assert.equal(await saveReport(db,'report','second',order[1]),false);
    assert.equal(await saveReport(db,'report','retry',order[1]),false);
    assert.deepEqual([...saved.values()].map(row=>[row.recipient,row.rows]),[['first',touch.rows]]);
    await finishTouch(db,'report',binding,[]);
    assert.equal(touchState(saved.get(occurrenceId(binding))),'scored');
  }
});
