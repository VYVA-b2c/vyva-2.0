import { createHmac, timingSafeEqual } from "node:crypto";
type StudioIntent = 'programme' | 'result';
type StudioOutput = 'text' | 'audio';
export type CoachFacts = Record<string, string | number | null>;
const studioOrigin = 'https://website-git-feature-vyva-living-interface-karim-assads-projects.vercel.app';

export function developmentCoachEnabled(env: NodeJS.ProcessEnv, scope: string) {
  const rawUrl=env.DATABASE_URL ?? env.POSTGRES_URL ?? env.POSTGRES_PRISMA_URL ?? env.POSTGRES_URL_NON_POOLING;
  if (!rawUrl) return false;
  let database: URL;
  try { database=new URL(rawUrl); } catch { return false; }
  const local=['localhost','127.0.0.1','[::1]'].includes(database.hostname) && env.NODE_ENV==='development' && !env.VERCEL_ENV;
  const devDb=database.hostname==='db.atrcywgzhbylcwxzgskt.supabase.co'
    || (database.hostname.endsWith('.pooler.supabase.com') && database.username.endsWith('.atrcywgzhbylcwxzgskt'));
  if (!local && !devDb) return false;
  const development = env.VERCEL_ENV === 'preview' || (!env.VERCEL_ENV && env.NODE_ENV === 'development');
  return development && !!env.BC_STUDIO_PRODUCT_TOKEN && (env.BC_STUDIO_TEST_SCOPES || '').split(',').some(id => id.trim() === scope && !!scope);
}

async function callStudio(env: NodeJS.ProcessEnv, body: object, runtimeIdentity?: string | null) {
  const headers: Record<string,string> = {
    Authorization: 'Bearer ' + env.BC_STUDIO_PRODUCT_TOKEN, 'Content-Type': 'application/json', 'Cache-Control': 'no-store', 'X-Vyva-Product': 'b2c',
  };
  // Vercel supplies its short-lived identity on the incoming function request.
  const identity = (env.VERCEL_ENV === 'preview' ? runtimeIdentity : undefined) || env.VERCEL_OIDC_TOKEN;
  if (identity) headers['x-vercel-trusted-oidc-idp-token'] = identity;
  const response = await fetch(studioOrigin + '/api/vyva-product-coach', {
    method:'POST', headers, body:JSON.stringify(body), redirect:'error', signal:AbortSignal.timeout(45000),
  });
  if (!response.ok) throw new Error('Shared Brain Coach unavailable');
  const data: unknown = await response.json();
  if (!data || typeof data !== 'object' || Array.isArray(data) || !('agent' in data) || data.agent !== 'vyva-brain-coach')
    throw new Error('Shared Brain Coach returned an incomplete reply');
  return data as Record<string, unknown>;
}

export async function askStudioCoach(env: NodeJS.ProcessEnv, intent: StudioIntent, facts: CoachFacts, output: StudioOutput, runtimeIdentity?: string | null) {
  const reply=await callStudio(env,{intent,facts,output},runtimeIdentity);
  if (typeof reply.message !== 'string' || (output === 'audio' && typeof reply.audio !== 'string')) throw new Error('Coach reply unavailable');
  return reply;
}
export async function openStudioVoice(env: NodeJS.ProcessEnv, sdp:string, runtimeIdentity?: string | null) {
  if (!sdp.startsWith('v=0') || sdp.length>30000) throw new Error('Invalid offer');
  const reply=await callStudio(env,{intent:'voice',sdp},runtimeIdentity);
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
