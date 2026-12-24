const checkin=(()=>{
 const box=document.createElement('div')
 box.id='check';box.hidden=true;$('main').append(box)
 const days=['Lundi','Mardi','Mercredi','Jeudi','Vendredi','Samedi','Dimanche']
 const presets={quotidien:'1,2,3,4,5,6,7',semaine:'1,2,3,4,5',weekend:'6,7'}
 const labels={quotidien:'Tous les jours',semaine:'Du lundi au vendredi',weekend:'Le week-end'}
 const callTimes={'09:00':'9 h','11:00':'11 h','14:00':'14 h','17:00':'17 h'}
 const validTime=v=>/^([01]\d|2[0-3]):[0-5]\d$/.test(v)
 let data={},done=false,voice=false,notify=()=>{}
 const message=()=>data.canal==='whatsapp'
 const channel={appel:'Par téléphone',whatsapp:'Par WhatsApp'}
 function choose(value){
  if(value==='whatsapp'){
   delete data.tentatives;delete data.delai
   if(data.canal!==value)personal.reset(false)
  }
  data.canal=value;done=false
 }
 function next(){
  if(!data.canal)return ['canal','Comment souhaitez-vous que VYVA prenne de vos nouvelles ? Par téléphone ou par message WhatsApp ?']
  if(!data.jours)return ['jours','Quels jours aimeriez-vous que je prenne de vos nouvelles ?']
  if(!validTime(data.heure))return ['heure','À quelle heure seriez-vous disponible pour discuter ?']
  if(!message()&&!data.tentatives)return ['tentatives','Si vous ne répondez pas, combien de fois dois-je vous rappeler ?']
  if(data.tentatives>1&&!data.delai)return ['delai','Combien de minutes souhaitez-vous laisser entre les appels ?']
  return ['confirmation','Est-ce le rythme qui vous convient ?']
 }
 function recap(){
  const preset=Object.keys(presets).find(k=>presets[k]===data.jours)
  return [channel[data.canal],labels[preset]||data.jours?.split(',').map(d=>days[d-1]).join(', '),data.heure&&'à '+data.heure.replace(':',' h ')+' (Paris)',data.tentatives===1?'Sans nouvel essai':data.tentatives? (data.tentatives-1)+(data.tentatives>2?' nouveaux essais':' nouvel essai'):'',data.delai&&'à '+data.delai+' minutes d’intervalle'].filter(Boolean).join(' · ')
 }
 const rawInfo=()=> (done?'Horaire choisi. Activation uniquement après confirmation par WhatsApp.':next()[1])+' '+recap()+' | '+JSON.stringify(data)
 function info(){return rawInfo()}
 function draw(scroll=false){
  const [key,q]=next()
  const row=(id,label,html)=>'<div id="ci-'+id+'" class="medrow '+(key===id?'current':'')+'"><b>'+label+'</b>'+html+'</div>'
  const chip=(k,v,text,selected=String(data[k])===String(v))=>'<button data-key="'+k+'" data-value="'+v+'" aria-pressed="'+selected+'">'+text+'</button>'
  const chips=(k,list)=>Object.entries(list).map(([v,t])=>chip(k,v,t)).join('')
  box.innerHTML='<div class="medtop"><img src="phone-call.svg" alt=""> Mes rendez-vous</div><h2>Un moment pour discuter</h2><p>Choisissez votre rythme.</p>'+
   '<div class="medsummary" role="status">'+(done?'Mes rendez-vous · Choix confirmés':q)+'<small></small></div>'+
   (done?'':row('canal','Comment prendre de vos nouvelles ?',chips('canal',channel)+'<small>Sur WhatsApp, le bouton « Appelez-moi » vous permet de demander un appel à tout moment.</small>')+
    row('jours','Mes jours préférés',Object.keys(presets).map(k=>chip('jours',presets[k],labels[k])).join('')+'<small>Ou choisissez vos jours</small>'+days.map((d,i)=>chip('day',i+1,d,!!data.jours?.split(',').includes(String(i+1)))).join(''))+
    row('heure',message()?'Heure du message · Paris':'Heure de l’appel · Paris','<div class="callTimes" role="group" aria-label="Horaires proposés">'+chips('heure',callTimes)+'</div><input type="time" aria-label="Horaire à Paris">')+
    (message()?'':row('tentatives','En cas d’appel manqué, combien de fois vous rappeler ?',chips('tentatives',{1:'Ne pas rappeler',2:'1 fois',3:'2 fois',4:'3 fois',5:'4 fois'})))+
    (data.tentatives>1?row('delai','Délai entre deux essais',chips('delai',{10:'10 minutes',15:'15 minutes',30:'30 minutes'})):''))+
    '<div class="medactions">'+(done?'<button data-edit>Modifier mon rendez-vous</button>':'<button class="medok" data-ok '+(key==='confirmation'?'':'disabled')+'>Confirmer mes choix</button>')+
    (voice?'':(done&&topicsChosen.has(2)?'<button data-med>'+(med.done?'Revoir mes rappels':'Configurer mes rappels')+'</button>':'')+'<button data-return>Retour aux activités</button>')+'</div>'
  // Restore form values as data, outside the HTML parser.
  box.querySelectorAll('input[type="time"]').forEach(input=>{input.value=data.heure??''})
  box.querySelector('small').textContent=recap()
  journey.decorate(box,next()[0]==='confirmation')
  wizard.rows(box,key,scroll,journey.beforeCheckReview)
 }
 function hide(){box.hidden=true;voice=false;$('main').classList.remove('medonly','medvoice')}
 function open(spoken){
  if(concierge.visible)concierge.hide()
  if(health.visible)health.hide()
  if(brain.visible)brain.hide()
  if(med.visible)med.hide()
  if(wellness.visible)wellness.hide()
  topicsChosen.delete(topics.length);topicsChosen.add(0)
  voice=spoken;box.hidden=false
  $('main').classList.toggle('medonly',!voice);$('main').classList.toggle('medvoice',voice)
  if(!voice){$('#step').textContent='Mes rendez-vous';$('progress').hidden=true}
  draw(!box.dataset.screen);wizard.top(box)
 }
 function update(p){
  if(p.action==='fermer'){delete box.dataset.customDays;delete box.dataset.screen;topicsChosen.delete(0);reset();return 'Appels retirés.'}
  if(box.hidden)open(true)
  if(p.activites)for(const k of p.activites.split(',')){let n=['discussion','memoire','medicaments','sante','concierge','bien_etre','conseil'].indexOf(k.trim());if(n>=0)topicsChosen.add(n)}
  if(p.canal&&Object.hasOwn(channel,p.canal)&&p.canal!==data.canal)choose(p.canal)
  if(!data.canal){draw(true);return info()}
  const tmp={...data}
  for(const key of ['jours','heure','tentatives','delai']){
   if(!p[key]||message()&&['tentatives','delai'].includes(key))continue
   let v=String(p[key]).trim().toLowerCase()
   if(key==='jours'){
    if(Object.hasOwn(presets,v))v=presets[v]
    if(!/^[1-7]( *, *[1-7])*$/.test(v))return 'Quels jours de la semaine ?'
    v=[...new Set(v.split(',').map(Number))].sort().join(',')
   }
   if(key==='heure'&&!validTime(v))return 'Indiquez une heure au format HH:MM.'
   if(key==='tentatives'||key==='delai'){
    v=Number(v)
    if(!(key==='tentatives'?[1,2,3,4,5]:[10,15,30]).includes(v))return key==='delai'?'Choisissez 10, 15 ou 30 minutes.':'De zéro à quatre nouveaux essais.'
   }
   tmp[key]=v
  }
  if(tmp.tentatives===1)delete tmp.delai
  const changed=JSON.stringify(tmp)!==JSON.stringify(data)
  data=tmp
  if(changed)done=false
  if(p.action==='confirmer'&&(message()||personal.hasContact)&&!changed&&next()[0]==='confirmation')done=true
  draw(true);return info()
 }
 function sync(){if(voice)notify('Choix du rendez-vous mis à jour. '+info())}
 box.oninput=box.onchange=e=>{
  if(e.target.type!=='time')return
  data.heure=e.target.value;done=false
  const [key,q]=next()
  box.querySelector('.medsummary').firstChild.textContent=q
  box.querySelector('small').textContent=recap()
  box.querySelector('[data-ok]').disabled=key!=='confirmation'
  journey.decorate(box,next()[0]==='confirmation')
  wizard.rows(box,next()[0],false)
  box.querySelectorAll('.callTimes button').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.value===data.heure)))
  sync()
 }
 box.onclick=e=>{
  const b=e.target.closest('button');if(!b)return
  const {key,value}=b.dataset
  if(b.hasAttribute('data-return')){hide();page=0;editing=false;show();return}
  if(b.hasAttribute('data-med')){hide();med.open(false);return}
  if(b.hasAttribute('data-ok'))done=next()[0]==='confirmation'
  else{
   done=false
   if(key==='canal')choose(value)
   else if(key==='day'){
    const set=new Set(data.jours?data.jours.split(','):[])
    if(set.has(value))set.delete(value);else set.add(value)
    data.jours=[...set].sort().join(',')
   }else if(key)data[key]=['tentatives','delai'].includes(key)?Number(value):value
   if(data.tentatives===1)delete data.delai
  }
  draw(!key);sync()
  if(key)box.querySelector('[data-key="'+key+'"][data-value="'+value+'"]')?.focus({preventScroll:true})
 }
 function reset(){delete box.dataset.customDays;delete box.dataset.screen;data={};done=false;if(!box.hidden)hide()}
 function heard(text){
  if(box.hidden||box.dataset.screen!=='canal')return
  const words=text.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().trim().replace(/[.!]+$/,'')
  if(/^(?:je prefere |plutot )?(?:par |un |sur )?(?:message )?(?:whats ?app|telephone|appel)(?: s.il vous plait)?$/.test(words)){
   update({canal:words.includes('what')?'whatsapp':'appel'});sync()
  }
 }
 return {heard,message,get readyForReview(){return next()[0]==='confirmation'},showReview(){box.dataset.screen='confirmation'},settings:()=>({...data,secours:'aucun'}),recapItem:()=>[0,data.jours.replaceAll(',',''),[data.heure]],revise(){done=false;delete box.dataset.screen},open,hide,reset,update,info,recap,connect:fn=>notify=fn,get visible(){return !box.hidden},get done(){return done}}
})()
