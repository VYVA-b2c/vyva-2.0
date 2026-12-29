import test from 'node:test';
import assert from 'node:assert/strict';
import {generate,voiceKeys,locales} from './brainCoach/replenish.mjs';
import {voiceFeedback,pinnedVoicePractice} from './brainWhatsAppSchedule.mjs';

for(const locale of locales)for(const activity of voiceKeys)for(let level=1;level<=5;level++){
  test(activity+' '+locale+' '+level,async()=>{
    const language=locale.slice(0,2);
    const item={...generate(activity,level,locale,0),activity,id:'example'};
    const practice=pinnedVoicePractice({language,voiceLevel:level},[item]);
    const key=item.key;
    const score=(answer,questionIndex=0,grounded=false)=>voiceFeedback(practice,{itemId:item.id,questionIndex,answer,grounded},
      (n,s)=>Number(String(n)===s));
    const answers=key.details?.map(d=>d.variants[0])??[key.primary??key.sequence?.join(' ')??String(key.count??key.number??'participation')];
    for(const [index,answer] of answers.entries()){
      assert.equal((await score(answer,index)).feedback,key.participation?'participation':'correct');
      assert.equal((await score('',index)).feedback,'unclear');
      if(!key.participation&&!key.sequence&&key.number===undefined&&key.count===undefined){
        assert.equal((await score('xylophone',index,true)).feedback,'incorrect');
        assert.equal((await score('xylophone',index)).feedback,'unclear');
      }
      if(key.details){
        const intro={en:'It was',fr:'C’était',es:'Era',pt:'Foi',de:'Es war'}[language];
        assert.equal((await score(intro+' '+answer,index)).feedback,'correct');
        assert.equal((await score(intro+' '+answer+' or something else',index)).feedback,'unclear');
      }
    }
    if(key.reject?.length)assert.notEqual((await score(key.reject[0])).feedback,'correct');
  });
}

import { createHmac } from 'node:crypto';
import { bookingMemorySubject } from './brainWhatsAppSchedule.mjs';
test('only the configured booking can request the separate consent check',()=>{
  const key='1'.repeat(64),recipient='a'.repeat(64);
  const subject=createHmac('sha256',key).update('brain-whatsapp-booking-v1:'+recipient+':123').digest('hex');
  const env={SCHEDULED_MEMORY_ENABLED:'true',SCHEDULED_MEMORY_PILOT_SUBJECT:subject,B2C_CHECKIN_SCHEDULE_KEY:key};
  assert.deepEqual(bookingMemorySubject(env,recipient,123),{memorySubject:subject});
  for(const [who,when] of [[recipient,124],['b'.repeat(64),123],[recipient,undefined]])
    assert.deepEqual(bookingMemorySubject(env,who,when),{});
  assert.deepEqual(bookingMemorySubject({...env,SCHEDULED_MEMORY_ENABLED:'false'},recipient,123),{});
});

test('story recall distinguishes explicit wrong answers from uncertain replies', async () => {
  const practice = {
    language: 'en',
    items: [{
      id: 'story',
      activity: 'immediate_story_recall',
      questions: ['What did she draw?'],
      key: { details: [{ variants: ['trees'], reject: ['cars'] }] },
    }],
  };
  const submit = answer => voiceFeedback(practice, { itemId: 'story', questionIndex: 0, answer });
  assert.deepEqual(await submit('It was the cars.'), { feedback: 'incorrect', reviewAnswer: 'trees' });
  assert.deepEqual(await submit('It was the trees.'), { feedback: 'correct' });
  assert.deepEqual(await submit('Cars or trees'), { feedback: 'unclear' });
  assert.deepEqual(await submit(''), { feedback: 'unclear' });
});


test('captured story replies are graded without a list of wrong answers', async () => {
  const practice = { language: 'en', items: [{ id: 'story', activity: 'immediate_story_recall',
    questions: ['What did she see?'], key: { details: [{ variants: ['trees'] }] } }] };
  const score = (answer, grounded = true) => voiceFeedback(practice, { itemId: 'story', questionIndex: 0, answer, grounded });
  for (const answer of ['tree', 'trees', 'the trees', 'a tree', 'she saw a tree']) {
    assert.equal((await score(answer)).feedback, 'correct');
  }
  for (const answer of ['a few red cars', 'the street']) {
    assert.equal((await score(answer)).feedback, 'incorrect');
    assert.equal((await score(answer, false)).feedback, 'unclear');
  }
  assert.equal((await score('')).feedback, 'unclear');
  assert.equal((await score("I don't know")).feedback, 'unclear');
});
