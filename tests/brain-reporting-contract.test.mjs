import test from 'node:test';
import assert from 'node:assert/strict';
import {reportFact, resultMode} from '../shared/brain-reporting.mjs';

test('mode, privacy, status and measurement invariants', () => {
  const row = {activity:'word_recall', mode:'screen', status:'scored', level:2,
    correct:0, possible:100, answer:'fixture', personId:'local'};
  assert.deepEqual(reportFact(row), {version:'brain-report/1', activity:'word_recall',
    mode:'touch', status:'scored', kind:'scored', correct:0, possible:100, level:2});
  assert.equal(resultMode('audio'), 'voice');
  assert.equal(resultMode('dual'), null);
  for (const activity of ['curious_minds','scent_memory']) {
    const fact = reportFact({...row, activity});
    assert.deepEqual([fact.kind, fact.correct, fact.possible, fact.level], ['participation',null,null,null]);
  }
  for (const change of [{mode:'dual'}, {possible:0}, {correct:101}, {correct:null},
    {status:'skipped'}, {status:'pending'}, {status:'technical_failure'}])
    assert.equal(reportFact({...row, ...change}).correct, null);
  assert.equal(reportFact({...row, metadata:{syntheticFixture:true}}), null);
});
