import { scoreStep } from './core/scoring/index.js';

export function verifyTouch(activityKey, rows, assets, language) {
  const byId = new Map(assets.map(a=>[a.id,a]));
  for (const {b:p} of rows) {
    let raw;
    switch(activityKey) {
      case 'memory_match':
        raw={reveals:p.pair_items.flatMap(x=>[x.id,x.id])}; break;
      case 'sequence_memory':
        raw={taps:p.reverse?[...p.sequence].reverse():p.sequence}; break;
      case 'word_recall':
        raw={selected_words:p.words}; break;
      case 'number_trails':
        raw={taps:p.nodes.map((_,i)=>i)}; break;
      case 'dual_task_walk':
        raw={serial_answers:p.expected_answers,match_taps:p.match_indices}; break;
      case 'face_name_match':
        raw={picks:p.persona_ids.map(id=>{
          const labels=byId.get(id).labels;
          return {chosen_persona_id:id,prompt_name:labels['name_'+language]??labels.name_en};
        })}; break;
      case 'category_sort': {
        const rules=p.rules.flatMap(v=>Array(v.switch_after).fill(v.rule));
        raw={choices:p.card_ids.map((id,i)=>({card_id:id,chosen_category:byId.get(id).attributes[rules[i]]}))}; break;
      }
      case 'listen_closely':
        raw={taps_ms:p.target_event_times};break;
      case 'remember_later':
        raw={ongoing_taps:p.filler_stream.flatMap((v,i)=>v.matches_rule?[i]:[]),
          intention_fires:p.intentions.map((v,i)=>({intention_index:i,at_filler_index:v.cue_position_index}))};
        if(p.intentions.some(v=>v.type!=='event'||!p.filler_stream[v.cue_position_index].cue))throw Error('Invisible cue');
        break;
      default: throw Error('Unsupported scorer');
    }
    const result=scoreStep({activityKey,payload:p,assets,params:{response_window_ms:850},language,raw});
    if(result.accuracyPct!==100)throw Error('Failed reference play for '+activityKey);
  }
}
