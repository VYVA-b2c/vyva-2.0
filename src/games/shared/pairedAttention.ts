import { apiFetch } from "@/lib/queryClient";

const flags = {
  sequence_memory: import.meta.env.VITE_ATTENTION_SEQUENCE_REVIEW === "true",
  dual_task_walk: import.meta.env.VITE_ATTENTION_DUAL_REVIEW === "true",
  number_trails: import.meta.env.VITE_ATTENTION_TRAILS_REVIEW === "true",
};
type Activity = keyof typeof flags;
const aliases = {
  sequence_memory: "/attention-boosters/rhythm-tap",
  dual_task_walk: "/dual-task-walk",
  number_trails: "/executive-function/number-trails",
};
export type Pair = { ticket:string; challenge:Record<string,unknown> };

export async function prepareAttention(activity:Activity, localId:string, level:number, locale:string,
  challenge:Record<string,unknown>):Promise<Pair|null> {
  if (!flags[activity] || !localId || typeof window==="undefined") return null;
  const path=window.location.pathname;
  if (path!==aliases[activity] && path!=="/brain-coach/activity/"+activity) return null;
  const controller=new AbortController();
  const timer=setTimeout(()=>controller.abort(),1500);
  try {
    const response=await apiFetch("/api/games/direct/attention/prepare",{
      method:"POST", signal:controller.signal,
      body:JSON.stringify({activity,mode:"touch",localId,level,locale,challenge}),
    });
    if (response.status!==200) return null;
    const pair=await response.json();
    // The legacy item remains available if an older endpoint responds or anything drifts.
    if (typeof pair?.ticket!=="string" || !pair.ticket || !pair.challenge ||
      JSON.stringify(pair.challenge)!==JSON.stringify(challenge)) return null;
    return pair;
  } catch { return null; }
  finally { clearTimeout(timer); }
}

type LocalRound = { id:string; language:string; difficulty_tier:number };
type Dual = LocalRound & {
  symbol_stream:string[]; symbol_count:number; match_count:number; match_indices:number[];
  expected_answers:number[]; start_number:number; round_duration_ms:number;
};
type Trails = LocalRound & {
  nodes:{label:string;x:number;y:number}[]; node_count:number; is_local_practice?:boolean;
  trail_type:string; par_time_seconds:number;
};
export async function pairDual(row:Dual, language:string) {
  if (!flags.dual_task_walk || !row?.id || row.language!==language || language!=="en") return row;
  const symbols:string[]=row.symbol_stream;
  const matches=symbols.flatMap((x,i)=>i>0 && symbols[i-1]===x?[i]:[]);
  if (symbols.length!==row.symbol_count || matches.length!==row.match_count ||
    JSON.stringify(matches)!==JSON.stringify(row.match_indices) ||
    !row.expected_answers.every((n:number,i:number)=>n===row.start_number-7*(i+1))) return row;
  const pair=await prepareAttention("dual_task_walk",row.id,row.difficulty_tier,language,{
    start_number:row.start_number,symbol_stream:symbols,answer_count:row.expected_answers.length,
    round_duration_ms:row.round_duration_ms,
  });
  if (!pair) return row;
  const served=pair.challenge;
  return {...row, symbol_stream:served.symbol_stream as string[], start_number:served.start_number as number,
    round_duration_ms:served.round_duration_ms as number, attentionTicket:pair.ticket};
}

export async function pairTrails(row:Trails, language:string) {
  if (!flags.number_trails || !row?.id || row.is_local_practice || row.language!==language ||
    language!=="en" || row.node_count!==row.nodes.length) return row;
  const pair=await prepareAttention("number_trails",row.id,row.difficulty_tier,language,{
    nodes:row.nodes.map(({label,x,y}:{label:string;x:number;y:number})=>({label,x,y})),
    trail_type:row.trail_type,par_time_seconds:row.par_time_seconds,
  });
  return pair ? {...row,...pair.challenge,attentionTicket:pair.ticket} : row;
}

export async function pairSequence(id:string, level:number, locale:string, payload:Record<string,unknown>) {
  if (!flags.sequence_memory || !Array.isArray(payload.tiles) || payload.tiles.length!==4) return null;
  return prepareAttention("sequence_memory",id,level,locale,{
    tiles:payload.tiles.map(({id,emoji,color})=>({id,emoji,color})),
    sequence:payload.sequence,reverse:payload.reverse,tempoMs:payload.tempoMs,
  });
}
