import {expect, it, vi} from 'vitest'
import {createHmac, randomUUID} from 'node:crypto'
import {scheduledMemory} from './scheduled.mjs'
import {scheduledFact, preferenceCode} from './core/scheduled-facts.mjs'

it('projects only reviewed nonclinical preferences',()=>{
  expect(scheduledFact('music')?.category).toBe('interests_and_hobbies')
  expect(preferenceCode({category:'personal_identity',text:'I enjoy music'})).toBeUndefined()
  expect(preferenceCode({category:'interests_and_hobbies',text:'I enjoy music and more'})).toBeUndefined()
})
it('authenticates the subject before resolving a memory service',async()=>{
  const subject='a'.repeat(64),key='s'.repeat(64)
  const env={SCHEDULED_MEMORY_ENABLED:'true',SCHEDULED_MEMORY_SIGNER:key,SCHEDULED_MEMORY_PILOT_SUBJECT:subject}
  const engine=vi.fn(async()=>({scheduled:async()=>({revision:1})}))
  const payload={subject,nonce:randomUUID(),issued:Date.now(),cue:null,revision:null}
  const call=(body:object)=>scheduledMemory(body,createHmac('sha256',key).update('scheduled-memory-v1:'+JSON.stringify(body)).digest('hex'),env,engine)
  await call({...payload,subject:'b'.repeat(64)})
  await call({...payload,extra:'unexpected'})
  await call({...payload,issued:0})
  expect(engine).not.toHaveBeenCalled()
  expect(await call(payload)).toEqual({revision:1})
})
