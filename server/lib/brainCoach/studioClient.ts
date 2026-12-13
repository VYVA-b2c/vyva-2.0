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

export async function openStudioVoice(env: NodeJS.ProcessEnv, sdp:string) {
  if (!sdp.startsWith('v=0') || sdp.length>30000) throw new Error('Invalid offer');
  const reply=await callStudio(env,{intent:'voice',sdp});
  if (typeof reply.sdp!=='string' || !reply.sdp.startsWith('v=0')) throw new Error('Voice session unavailable');
  return reply;
}


export async function testCoachText(env: NodeJS.ProcessEnv, intent: "programme" | "result", facts: object) {
  if (!productionCoachEnabled(env)) throw new Error("Published coach unavailable");
  const reply = await callStudio(env, { intent, output: "text", facts });
  if (typeof reply.message !== "string" || !reply.message.trim()) throw new Error("Empty coach response");
  return reply.message;
}
