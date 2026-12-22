import {createHmac,timingSafeEqual} from 'node:crypto'

import {scheduledFact} from './core/scheduled-facts.mjs'
// Only a fixed preference code crosses the service boundary.
export async function scheduledMemory(body, signature, env, engine) {
  const key = env.SCHEDULED_MEMORY_SIGNER
  if (env.SCHEDULED_MEMORY_ENABLED !== 'true' || !key || key.length < 48 ||
      !/^[a-f0-9]{64}$/.test(signature ?? '') || !body ||
      Object.keys(body).join() !== 'subject,nonce,issued,cue,revision') return
  const {subject,nonce,issued,cue,revision} = body
  if (subject !== env.SCHEDULED_MEMORY_PILOT_SUBJECT || !/^[a-f0-9]{64}$/.test(subject) || typeof subject !== 'string' ||
      typeof nonce !== 'string' || !/^[a-f0-9-]{36}$/.test(nonce) ||
      !Number.isSafeInteger(issued) || Math.abs(Date.now()-issued)>5000 ||
      !(cue === null && revision === null ||
        scheduledFact(cue) && Number.isSafeInteger(revision))) return
  const mac=createHmac('sha256',key).update('scheduled-memory-v1:'+JSON.stringify(body)).digest()
  if (!timingSafeEqual(mac,Buffer.from(signature,'hex'))) return
  const service=await engine()
  return service.scheduled(subject,nonce,issued+6000,cue,revision)
}
