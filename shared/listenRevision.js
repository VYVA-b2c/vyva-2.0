// Deterministic mobile revision. Shared engine steps must play their served payload unchanged.
export const revision="listen.mobile.v2";
const alternatives=["chime","chirp","tap","whoosh","drip","hum","click","ring"];
export function revise(row) {
  const count=row.mode==="count_compare";
  const first=row.target_sound_character,second=row.second_target_sound_character;
  const end=row.duration_seconds*1000;
  const primary=[...row.target_event_times];
  const other=[...(row.second_target_event_times??[])];
  if (!primary.length || !alternatives.includes(first) ||
      (count && (!other.length || first===second || !alternatives.includes(second)))) throw Error("Invalid listening cues");
  // Preserve the original winning side on the three tied practice boards.
  if(count && primary.length===other.length)other.pop();
  if(count&&!other.length)throw Error("Invalid comparison");
  if(!count)primary[primary.length-1]=Math.min(primary.at(-1),end-row.response_window_ms);
  const used=[...primary];
  const place=time=>{
    for(let delta=0;delta<end;delta+=25){
      for(const x of [time+delta,time-delta]){
        if(x>=900 && x<=end-800 && used.every(t=>Math.abs(t-x)>=800)){
          used.push(x);
          return x;
        }
      }
    }
    throw Error("No clear cue slot");
  };
  const distractors=(row.distractor_events??[]).map((d,i)=>{
    const choices=alternatives.filter(x=>x!==first && x!==second && x!=="hum");
    const sound=([first,second].includes(d.sound_character))?choices[i%choices.length]:d.sound_character;
    return {sound_character:sound,time_ms:place(d.time_ms)};
  }).sort((a,b)=>a.time_ms-b.time_ms);
  return {...row,content_revision:revision,target_event_times:primary,
    second_target_event_times:other.map(place).sort((a,b)=>a-b),distractor_events:distractors,
    ambient_layer:[first,second].includes("hum")?{}:row.ambient_layer};
}

export function signature(row){
 return JSON.stringify([revision,row.mode,row.duration_seconds,row.response_window_ms,row.target_sound_character,
   row.target_event_times,row.second_target_sound_character??null,row.second_target_event_times??[],
   row.distractor_events.map(d=>[d.sound_character,d.time_ms]),row.ambient_layer?.type??null]);
}
