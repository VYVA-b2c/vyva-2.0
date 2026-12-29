const retryChoices={'1':'Ne pas rappeler','2':'Réessayer 1 fois','3':'2 fois','4':'3 fois','5':'4 fois'}
const retryWait={'10':'10 minutes','15':'15 minutes','30':'30 minutes'}
const retryAsk='Si vous ne répondez pas, combien de fois souhaitez-vous que je réessaie, de zéro à quatre ?'
const waitAsk='Combien de temps entre deux appels ?'
function retryLabel(n){return n==='1'?'Ne pas rappeler':'Réessayer '+(n-1)+' fois'}
function updateRetries(x,p){
 if(p.tentatives!=null&&p.tentatives!==''){
  if(!Object.hasOwn(retryChoices,p.tentatives))return 'Choisissez de zéro à quatre relances.'
  x.tentatives=String(p.tentatives)
 }
 if(x.tentatives==='1')delete x.delai
 else if(p.delai!=null&&p.delai!==''){
  if(!Object.hasOwn(retryWait,p.delai))return 'Choisissez 10, 15 ou 30 minutes.'
  if(x.tentatives)x.delai=String(p.delai)
 }
}
const med=(()=>{
 const reminderOnly=()=>location.hash!=='#account-activities'||window.accountProfile?.paidMed
 const box=document.createElement('div')
 box.id='med';box.hidden=true
 $('main').append(box)
 const days=['Lundi','Mardi','Mercredi','Jeudi','Vendredi','Samedi','Dimanche']
 const doses=['1 comprimé','2 comprimés','1 gélule','2 gélules','1 dose','2 doses','1 demi-comprimé']
 const names=['A','B','C']
 const freqs={quotidien:'Tous les jours',semaine:'Certains jours',intervalle:'Tous les X jours'}
 const others=['discussion','memoire','medicaments','sante','concierge','bien_etre']
 let data={},done=false,notify=()=>{},voice=false,visible=false
 const options=(list,value)=>'<option value="">Choisir…</option>'+list.map(x=>'<option '+(value===x?'selected':'')+'>'+x+'</option>').join('')
 const today=()=>tomorrow(0)
 const validDate=d=>/^\d{4}-\d\d-\d\d$/.test(d)&&d>=today()&&isFinite(Date.parse(d))&&new Date(d).toISOString().slice(0,10)===d
 const validTime=t=>/^([01]\d|2[0-3]):[0-5]\d$/.test(t)
 function next(){
  if(!reminderOnly()&&!data.medicament)return ['medicament','Quelle boîte fictive voulez-vous essayer, A, B ou C ?']
  if(!reminderOnly()&&!data.dose)return ['dose','Quelle quantité figure sur cette boîte imaginaire ?']
  if(!data.frequence)return ['frequence','Souhaitez-vous un rappel chaque jour, certains jours ou à intervalle régulier ?']
  if(data.frequence==='semaine'&&!data.jours?.length)return ['jours','Quels jours de la semaine ?']
  if(data.frequence==='intervalle'){
   if(!Number.isInteger(data.intervalle)||data.intervalle<2||data.intervalle>90)return ['intervalle','Tous les combien de jours, entre 2 et 90 ?']
   if(!validDate(data.debut))return ['debut','À partir de quelle date ?']
  }
  if(!data.heures?.length||reminderOnly()&&data.heures.length>4||!data.heures.every(validTime)||new Set(data.heures).size!==data.heures.length)return ['heures','À quelle heure souhaitez-vous un rappel ? Vous pouvez indiquer plusieurs horaires distincts.']
  if(!reminderOnly()&&!data.tentatives)return ['tentatives',retryAsk]
  if(!reminderOnly()&&data.tentatives>1&&!data.delai)return ['delai',waitAsk]
  return ['confirmation','Est-ce bien le rappel que vous imaginiez ?']
 }
 function recap(short=false){
  const f=data.frequence
  return [!short&&data.medicament&&'Boîte '+data.medicament,!short&&data.dose,f==='semaine'?data.jours?.map(n=>days[n-1]).join(', '):f==='intervalle'?'Tous les '+(data.intervalle||'…')+' jours'+(validDate(data.debut)?' dès le '+nice(data.debut):''):freqs[f],data.heures?.filter(Boolean).sort().map(t=>t+' ('+(window.vyvaZone?.id||'Europe/Paris')+')').join(' et '),!short&&data.tentatives&&retryLabel(data.tentatives),!short&&data.delai&&'Délai de '+retryWait[data.delai]].filter(Boolean).join(' · ')
 }
 function info(){return rawInfo()}
 function draw(scroll=false){
  const [key,q]=next(),f=data.frequence
  const row=(id,label,html)=>'<div id="med-'+id+'" class="medrow '+(!done&&key===id?'current':'')+'"><b>'+label+'</b>'+html+'</div>'
  box.hidden=false;visible=true
  box.innerHTML='<div class="medtop"><img src="pill.svg" alt=""> Mes médicaments</div><h2>Mes rappels de médicaments</h2><p>Une boîte fictive. Aucun rappel réel.</p>'+
   '<div class="medsummary" role="status">'+(done?'Choix confirmés':q)+'<small></small></div>'+
   (done?'':(reminderOnly()?'':row('medicament','Ma boîte fictive',names.map(x=>chip('medicament',x,'Boîte '+x,data.medicament===x)).join(''))+
   row('dose','Quantité fictive','<select aria-label="Quantité fictive" data-field="dose">'+options(doses,data.dose)+'</select>'))+
   row('frequence','Fréquence',Object.keys(freqs).map(x=>chip('frequence',x,freqs[x],x===f)).join(''))+
   (f==='semaine'?row('jours','Jours de rappel',days.map((x,i)=>chip('jours',i+1,x,data.jours?.includes(i+1))).join('')):'')+
   (f==='intervalle'?row('intervalle','Intervalle en jours (2 à 90)','<input aria-label="Intervalle en jours" type="number" min="2" max="90" data-field="intervalle">')+row('debut','Premier jour','<input aria-label="Premier jour" type="date" min="'+today()+'" data-field="debut">'):'')+
   row('heures','Heures de rappel',(data.heures||['']).map((_,i)=>'<div class="mh"><input type="time" aria-label="Heure '+(i+1)+'" data-time="'+i+'">'+(data.heures?.length>1?'<button data-remove="'+i+'" aria-label="Retirer l’horaire '+(i+1)+'">Retirer</button>':'')+'</div>').join('')+'<button data-add>＋ Ajouter une heure</button>')+
   (reminderOnly()?'':row('tentatives','Si je ne réponds pas',Object.entries(retryChoices).map(([v,t])=>chip('tentatives',v,t,data.tentatives===v)).join('')))+
   (data.tentatives>1?row('delai','Délai entre deux essais',Object.entries(retryWait).map(([v,t])=>chip('delai',v,t,data.delai===v)).join('')):''))+
   '<div class="medactions">'+(done?'<button data-edit>Modifier</button>':'<button class="medok" data-ok '+(key==='confirmation'?'':'disabled')+'>Confirmer mes choix</button>')+(voice?'':(done&&topicsChosen.has(0)?'<button data-calls>'+(checkin.done?'Revoir mes appels':'Configurer mes appels')+'</button>':'')+'<button data-return>Retour aux activités</button>')+'</div>'
  // Restore form values as data, outside the HTML parser.
  if(reminderOnly()){
   box.querySelector('p').textContent=({en:'WhatsApp reminders only. No medicine names or doses needed.',fr:'Rappels WhatsApp uniquement. Aucun nom de médicament ni dosage nécessaire.',de:'Nur WhatsApp-Erinnerungen. Keine Medikamentennamen oder Dosierungen erforderlich.',es:'Solo recordatorios por WhatsApp. No se necesitan nombres ni dosis.',pt:'Apenas lembretes por WhatsApp. Não é necessário indicar nomes ou doses.'})[window.onboardingLanguage]||'WhatsApp'
   if(data.heures?.length>=4)box.querySelector('[data-add]')?.remove()
  }
  box.querySelectorAll('input[data-field]').forEach(input=>{input.value=data[input.dataset.field]??''})
  box.querySelectorAll('input[data-time]').forEach(input=>{input.value=data.heures?.[input.dataset.time]??''})
  box.querySelector('small').textContent=recap()
  journey.decorate(box,next()[0]==='confirmation')
  wizard.rows(box,key,scroll)
 }
 function chip(k,v,label,on){return '<button data-key="'+k+'" data-value="'+v+'" aria-pressed="'+Boolean(on)+'">'+label+'</button>'}
 function rawInfo(){return (done?'Choix confirmés. Ne programmez rien.':next()[1])+' '+recap()+' | '+JSON.stringify(data)}
 function manualChange(focus){
  draw()
  if(focus)box.querySelector(focus)?.focus({preventScroll:true})
  if(voice)notify('Modification manuelle du formulaire. Respectez ces valeurs. '+info())
 }
 box.oninput=box.onchange=e=>{
  const t=e.target,k=t.dataset.field
  if(k)data[k]=k==='intervalle'?Number(t.value):t.value
  else if(t.dataset.time!==undefined){data.heures??=[''];data.heures[+t.dataset.time]=t.value}
  else return
  const [field,q]=next()
  box.querySelector('.medsummary').firstChild.textContent=q
  box.querySelector('small').textContent=recap()
  box.querySelector('[data-ok]').disabled=field!=='confirmation'
  journey.decorate(box,next()[0]==='confirmation')
  wizard.rows(box,next()[0],false)
  box.querySelectorAll('.medrow').forEach(el=>el.classList.toggle('current',el.id==='med-'+field))
  if(voice)notify('Modification manuelle. '+info())
 }
 box.onclick=e=>{
  const t=e.target.closest('button');if(!t)return
  const {key,value,remove}=t.dataset
  if(key==='jours'){
   const set=new Set(data.jours);if(set.has(+value))set.delete(+value);else set.add(+value);data.jours=[...set].sort()
  }else if(key==='tentatives'||key==='delai')updateRetries(data,{[key]:value})
  else if(key)data[key]=value
  else if(t.hasAttribute('data-add')){data.heures??=[''];data.heures.push('')}
  else if(remove!==undefined)data.heures.splice(+remove,1)
  else if(t.hasAttribute('data-edit'))done=false
  else if(t.hasAttribute('data-ok')&&next()[0]==='confirmation')done=true
  else if(t.hasAttribute('data-calls')){checkin.open(false);return}
  else if(t.hasAttribute('data-return')){hide();page=0;editing=false;show();return}
  manualChange(key?'[data-key="'+key+'"][data-value="'+value+'"]':t.hasAttribute('data-add')?'[data-time="'+(data.heures.length-1)+'"]':null)
 }
 function hide(){box.hidden=true;visible=false;voice=false;$('main').classList.remove('medonly','medvoice')}
 function open(spoken){
  if(concierge.visible)concierge.hide()
  if(health.visible)health.hide()
  if(brain.visible)brain.hide()
  if(checkin.visible)checkin.hide()
  if(wellness.visible)wellness.hide()
  topicsChosen.delete(topics.length);topicsChosen.add(2)
  voice=spoken
  $('main').classList.toggle('medonly',!voice);$('main').classList.toggle('medvoice',voice)
  if(!voice){$('#step').textContent='Mes médicaments';$('progress').hidden=true}
  draw(!box.dataset.screen);wizard.top(box)
 }
 function update(p){
  if(p.action==='fermer'){delete box.dataset.customDays;delete box.dataset.screen;topicsChosen.delete(2);hide();data={};done=false;return 'Formulaire fermé.'}
  if(!visible)open(true)
  if(p.activites)for(const k of p.activites.split(',')){let n=others.indexOf(k.trim());if(n>=0)topicsChosen.add(n)}
  const tmp={...data}
  for(const [k,val] of Object.entries(p)){
   if(!val||k==='action'||k==='activites')continue
   if(reminderOnly()&&['medicament','dose','tentatives','delai'].includes(k))continue
   let v=String(val).trim()
   if(k==='medicament'){v=v.toUpperCase();if(!names.includes(v))return 'Boîte fictive A, B ou C uniquement.'}
   else if(k==='dose'){if(!doses.includes(v))return 'Quantité fictive à choisir parmi '+doses.join(', ')}
   else if(k==='frequence'){if(!Object.hasOwn(freqs,v))return 'Précisez la fréquence.'}
   else if(k==='jours'){if(!/^[1-7]( *, *[1-7])*$/.test(v))return 'Précisez les jours.';v=[...new Set(v.split(',').map(Number))].sort()}
   else if(k==='intervalle'){v=Number(v);if(!Number.isInteger(v)||v<2||v>90)return 'Intervalle entre 2 et 90 jours.'}
   else if(k==='debut'){v=({'demain':tomorrow(),'après-demain':tomorrow(2),'aujourd’hui':today()})[v]||v;if(typeof v!=='string'||!validDate(v))return 'Date invalide. Précisez le début.'}
   else if(k==='heures'){v=v.split(',').map(x=>x.trim());if(reminderOnly()&&v.length>4||!v.every(validTime)||new Set(v).size!==v.length)return 'Indiquez les horaires distincts au format HH:MM.'}
   else continue
   tmp[k]=v
  }
  const err=!reminderOnly()&&updateRetries(tmp,p);if(err)return err
  const changed=JSON.stringify(tmp)!==JSON.stringify(data)
  data=tmp
  if(changed)done=false
  if(p.action==='confirmer'&&!changed&&next()[0]==='confirmation')done=true
  draw(true);return info()
 }
 return {schedule:()=>({
   times:data.heures.filter(Boolean).sort(),...(reminderOnly()?{}:{attempts:Number(data.tentatives),delay:Number(data.tentatives)>1?Number(data.delai):30}),
   ...(data.frequence==='intervalle'?{interval:Number(data.intervalle),start:data.debut}:{days:data.frequence==='semaine'?data.jours.join(''):'1234567'})
  }),recapItem:()=>[2,data.frequence==='intervalle'?Number(data.intervalle):data.frequence==='semaine'?data.jours.join(''):'1234567',data.heures.filter(Boolean)],revise(){done=false;delete box.dataset.screen},open,hide,update,recap,get visible(){return visible},get done(){return done},info,connect:fn=>notify=fn,reset(){delete box.dataset.customDays;delete box.dataset.screen;data={};done=false;hide()}}
})()
