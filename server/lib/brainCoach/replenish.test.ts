import {exercisePrompt} from './voiceSessions.js';
import {scoreStep} from './core/scoring/index.js';
import {it,expect} from 'vitest';
import {freshBatch,signature,demandSize,build,locales,voiceKeys,touchKeys,sqlFor} from './replenish.mjs';
import {verifyTouch} from './verifyTouch.mjs';
const ids=Array.from({length:60},(_,i)=>'id'+i);
const assets=ids.map(id=>({id,labels:{name_en:id},attributes:{color:'red',shape:'circle',size:'small'}}));
const pools={category_sort:ids,face_name_match:ids};
for(const locale of locales)for(const k of [...voiceKeys,...touchKeys]){
  it('validates '+k+' '+locale,()=>{
    const rows=build(k,locale,pools,350);
    expect(build(k,locale,pools,140)).toEqual(rows.slice(0,700));
    for(let level=1;level<=5;level++){
      const group=rows.filter(r=>r.l===level);
      if(touchKeys.includes(k)){
        const raw={taps:[],match_taps:[],serial_answers:[],picks:[],choices:[],selected_words:[],reveals:[],taps_ms:[],intention_fires:[],ongoing_taps:[],score:100};
        const result=scoreStep({activityKey:k,language:locale.slice(0,2),assets:[],payload:group[0].b,params:{response_window_ms:850},raw});
        expect(result.accuracyPct??0).toBe(0);
      }else if(k==='remaining_items'){
        for(const row of group){
          const spoken=exercisePrompt(k,row.p,'00000003-aaaa',locale);
          const [total,sold,more=0]=spoken.match(/\d+/g)!.map(Number);
          if(total-sold-more!==row.b.number)throw Error('Incorrect arithmetic prompt');
        }
      }
      expect(new Set(group.map(r=>r.p??JSON.stringify(r.b))).size).toBe(350);
    }
    expect(rows.every(r=>r.b.number===undefined||(r.b.number>=0&&r.b.number<=1000))).toBe(true);
    if(touchKeys.includes(k))verifyTouch(k,rows,assets,locale.slice(0,2));
    else expect(rows.every(r=>r.p&&!r.p.includes('undefined')&&r.b)).toBe(true);
    const next=freshBatch(k,locale,pools,1,rows,100,1234567891011);
    const signatures=new Set(rows.map(r=>signature(k,r.p,r.b)));
    expect(next.length).toBeGreaterThan(0);
    expect(next.every(r=>!signatures.has(signature(k,r.p,r.b)))).toBe(true);
    if(touchKeys.includes(k))verifyTouch(k,next,assets,locale.slice(0,2));
    expect(sqlFor(k,locale,rows.slice(0,1))).toMatch(/rollback;$/);
  },30000);
}

it('excludes compound answers that also match a rejected Portuguese word',()=>{
  const rows=build('word_order','pt-PT',pools,140);
  expect(rows.some(({b})=>b.primary==='chave-de-fendas'&&b.reject.includes('chave'))).toBe(false);
  expect(sqlFor('word_order','pt-PT',rows.slice(0,1))).toContain('from targets i');
});

it('refills only current low stock, never a stale or shared fulfilled request',()=>{
 expect(demandSize(100,300,300)).toBe(0);
 expect(demandSize(99,300,300)).toBe(100);
 expect(demandSize(0,1001,1001)).toBe(100);
 expect(demandSize(98,300,400)).toBe(0);
 expect(demandSize(-1,300,300)).toBe(0);
});

it('adds meaning to ambiguous opposites without changing the choices',()=>{
 expect(exercisePrompt('opposites','Which word means the opposite of hard? easy, soft?', 'id','en')).toMatch(/cushion.*easy, soft/);
 expect(exercisePrompt('opposites','Welches Wort ist das Gegenteil von leicht? schwierig, schwer?', 'id','de')).toMatch(/Gewicht.*schwierig, schwer/);
});
