import { createHmac, timingSafeEqual } from "node:crypto";
type StudioIntent = 'programme' | 'result';
type StudioOutput = 'text' | 'audio';
export type CoachFacts = Record<string, string | number | null>;
export function productionCoachEnabled(env: NodeJS.ProcessEnv) {
  return env.VERCEL_ENV === 'production' && (env.VYVA_BRAIN_COACH_PRODUCT_TOKEN?.length ?? 0) >= 48;
}

async function callStudio(env: NodeJS.ProcessEnv, body: object) {
  const response = await fetch('https://www.vyva.life/api/brain-coach', {
    method: 'POST',
    headers: {
      Authorization: 'Bearer ' + env.VYVA_BRAIN_COACH_PRODUCT_TOKEN,
      'Content-Type': 'application/json',
      'X-Vyva-Product': 'b2c',
    },
    body: JSON.stringify(body),
    redirect: 'error',
    signal: AbortSignal.timeout(45000),
  });
  if (!response.ok) throw new Error('Shared Brain Coach unavailable');
  const data: unknown = await response.json();
  if (!data || typeof data !== 'object' || Array.isArray(data) || !('agent' in data) || data.agent !== 'vyva-brain-coach')
    throw new Error('Shared Brain Coach returned an incomplete reply');
  return data as Record<string, unknown>;
}

export async function askStudioCoach(env: NodeJS.ProcessEnv, intent: StudioIntent, facts: CoachFacts, output: StudioOutput) {
  const reply=await callStudio(env,{intent,facts,output});
  if (typeof reply.message !== 'string' || (output === 'audio' && typeof reply.audio !== 'string')) throw new Error('Coach reply unavailable');
  return reply;
}
export async function openStudioVoice(env: NodeJS.ProcessEnv, sdp:string) {
  if (!sdp.startsWith('v=0') || sdp.length>30000) throw new Error('Invalid offer');
  const reply=await callStudio(env,{intent:'voice',sdp});
  if (typeof reply.sdp!=='string' || !reply.sdp.startsWith('v=0')) throw new Error('Voice session unavailable');
  return reply;
}

// This binding cannot authorise a lookup. It detects a profile switch during a signed-in voice session.
export function voiceBinding(key: string, accountId: string, profileId: string, expires = Date.now()+300000) {
  const mac=createHmac('sha256',key).update(JSON.stringify(['voice-profile',accountId,profileId,expires])).digest('hex');
  return expires+'.'+mac;
}
export function matchesVoiceBinding(value: unknown,key:string,accountId:string,profileId:string) {
  if (typeof value !== 'string' || !/^\d{13}\.[a-f0-9]{64}$/.test(value)) return false;
  const expires=Number(value.split('.')[0]);
  return expires>=Date.now() && expires<=Date.now()+300000 &&
    timingSafeEqual(Buffer.from(value),Buffer.from(voiceBinding(key,accountId,profileId,expires)));
}
