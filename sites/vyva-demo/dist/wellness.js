// Enable only after the backend, webhook and all Utility templates are ready.
const wellnessScheduling=true
const wellnessCatalog=[
  ['garden','Respiration guidée','voix','Une voix donne le rythme du souffle.','assis'],
  ['relax','Relaxation','voix','Une pause pour relâcher les tensions.','assis'],
  ['ground','Méditation guidée','voix','L’attention sur le moment présent.','assis'],
  ['seated-tai-chi','Tai-chi assis','voix','Des gestes lents des bras.','assis'],
  ['seated-yoga','Yoga sur chaise','voix','Des mouvements doux, en position assise.','assis'],
  ['morning','Réveil en douceur','voix','Quelques gestes simples pour commencer.','assis'],
  ['evening','Détente du soir','voix','Une pause calme pour finir la journée.','assis'],
  ['tai-chi','Tai-chi','ecran','Des gestes lents, debout avec appui.','appui'],
  ['chair-yoga','Yoga sur chaise','ecran','Une série de mouvements assis.','assis'],
  ['seated-strength','Renforcement assis','ecran','Pour les jambes, sur une chaise.','assis'],
  ['calm-breathing','Respiration calme','ecran','Des repères visuels pour respirer.'],
  ['shoulder-release','Détente des épaules','ecran','Une courte séquence pour les épaules.'],
  ['ankle-mobility','Mobilité des chevilles','ecran','Des mouvements à suivre pas à pas.'],
  ['sit-to-stand','Se lever et se rasseoir','ecran','Avec une chaise bien stable.','appui'],
  ['heel-raises','Élévation des talons','ecran','Debout, avec un appui solide.','appui'],
  ['wall-push-ups','Pompes au mur','ecran','Les bras en appui contre un mur.','appui'],
  ['chest-opener','Ouverture de la poitrine','ecran','Un mouvement du haut du corps.'],
  ['side-steps','Pas latéraux','ecran','De petits pas, avec un appui.','appui'],
  ['hand-breathing','Respiration avec les mains','ecran','Le souffle suit les doigts.']
 ]
const wellnessEmptyPeriod='Aucune séance sur ces dates. Prolongez un peu la période.'
const wellness=practiceWizard({
 emptyPeriodMessage:wellnessEmptyPeriod,
 grouped:groupedWellness,
 modes:{voix:'Guidé par la voix',ecran:'Sur écran',duo:'Les deux'},
 labels:{mode:'Format',position:'Position',jeux:'Exercices'},
 questions:{mode:'Comment souhaitez-vous pratiquer ?',position:'Dans quelle position ?',jeux:'Quels exercices vous tentent ?',rythme:'À quel rythme ?',jours:'Quels jours vous conviennent ?',canal:'Comment préférez-vous être prévenu ?'},
 choices:{
  position:{assis:'En position assise',appui:'Debout avec appui',mixte:'Les deux'},
  rythme:{doux:'Très doux',modere:'Doux',tonique:'Dynamique'},
 },
 exercises:wellnessCatalog
})

const wellnessGroups=[
 ['mode','Comment souhaitez-vous pratiquer\u00a0?',['mode']],
 ['position','Dans quelle position\u00a0?',['position']],
 ['jeux','Quels exercices vous tentent\u00a0?',['jeux']],
 ['horaire','Quels jours, et à quelle heure\u00a0?',['jours','heure']],
 ['dates','Quand commençons-nous\u00a0?',['debut','fin']],
 ['contact','Comment vous prévenir\u00a0?',['canal','tentatives','delai']],
 ['ok','Tout vous convient\u00a0?',[]]
]
const wellnessModeDescriptions={
 voix:'VYVA vous guide au téléphone.',
 ecran:'Vous suivez de courtes vidéos, reçues sur WhatsApp.',
 duo:'D’abord la voix, puis les vidéos.'
}
const wellnessPositions={
 assis:['En position assise','Sur une chaise stable, sans roulettes.'],
 appui:['Debout avec appui','Près d’un plan de travail solide, avec une chaise derrière vous.'],
 mixte:['Les deux','Vous choisissez parmi toutes les vidéos.']
}
const wellnessContact={
 voix:{appel:'VYVA vous appelle et vous guide.',whatsapp:'VYVA vous écrit. Vous touchez «\u00a0Appelez-moi\u00a0» au moment qui vous convient.'},
 ecran:{appel:'VYVA vous appelle, puis vous envoie les vidéos sur WhatsApp.',whatsapp:'VYVA vous envoie le lien des vidéos.'},
 duo:{appel:'VYVA vous appelle et vous guide, puis vous envoie les vidéos sur WhatsApp.',whatsapp:'VYVA vous écrit, avec un bouton «\u00a0Appelez-moi\u00a0» et le lien des vidéos.'}
}
const wellnessQuestions={
 mode:'Comment souhaitez-vous pratiquer\u00a0?', position:'Dans quelle position\u00a0?', jeux:'Quels exercices vous tentent\u00a0?',
 jours:'Vos jours', heure:'Votre heure locale',
 debut:'Date de début', fin:'Pendant combien de temps\u00a0?', canal:'Comment vous prévenir\u00a0?', tentatives:'Rappels',
 delai:'Entre deux appels'
}
const wellnessNote='Ces préférences ne déclenchent pas encore de séance automatique.'
const wellnessWarning='Une chute récente, des vertiges ou une opération\u00a0? Choisissez la position assise, ou demandez d’abord à votre médecin.'
const wellnessSafety='Arrêtez-vous si vous avez mal ou si vous ne vous sentez pas bien. VYVA ne prévient personne à votre place. En cas d’urgence, contactez les services d’urgence locaux.'
const wellnessTimes={'10:00':'10 h','15:00':'15 h','18:00':'18 h'}
const wellnessLocale=()=>document.documentElement.lang||'fr-FR'
const wellnessDate=iso=>new Date(iso+'T12:00:00Z').toLocaleDateString(wellnessLocale(),{weekday:'long',day:'numeric',month:'long',year:'numeric',timeZone:'UTC'})
const wellnessList=new Intl.ListFormat('fr-FR',{type:'conjunction'})
const wellnessText=(source,...values)=>(window.formatWellnessCopy?.(source)||source).replace(/\{(\d+)\}/g,(_,n)=>values[n]??'')
const wellnessHour=time=>wellnessLocale().startsWith('fr')
 ?Number(time.slice(0,2))+' h'+(time.endsWith(':00')?'':' '+time.slice(3))
 :new Date('2024-01-01T'+time+':00Z').toLocaleTimeString(wellnessLocale(),{hour:'numeric',minute:'2-digit',timeZone:'UTC'})

function groupedWellness(core){
 const {box, games, modes, channels, week, days, groups, durations, ongoing, ongoingLabel,
  apply, available, selected, enabled, value, recap, recapRows, plus, earliestStart, firstSession,
  settings, clearDate, clear, setDone, isDone}=core
 let screen='mode',editing=false,voice=false,notify=()=>{},gameMode='voix'
 let custom=new Set(), inputError='', invalidKey=''
 let lastEarliest='',lastToday=''
 const data=()=>settings()
 const steps=()=>wellnessGroups.filter(([id])=>
  (id!=='contact'||screen==='contact')&&(id!=='position'||['ecran','duo'].includes(data().mode)))
 const exerciseCount=(mode,x=data())=>selected(x).filter(g=>g[2]===mode).length

 function keys(id,x){
  return wellnessGroups.find(group=>group[0]===id)[2].filter(key=>
   (key!=='tentatives'||x.canal==='appel')&&(key!=='delai'||x.canal==='appel'&&Number(x.tentatives)>1))
 }
 function valid(key,x){
  if(key==='jeux')return ['voix','ecran'].every(mode=>!enabled(mode,x)||exerciseCount(mode,x)>0)
  if(key==='debut')return !!x.debut&&x.debut>=earliestStart(x)
  if(key==='fin')return x.fin===ongoing||!!(x.fin&&x.debut&&firstSession(x.debut,x.jours)<=x.fin)
  return Boolean(x[key])
 }
 const missing=(id,x=data())=>keys(id,x).find(key=>!valid(key,x))
 const firstIncomplete=()=>steps().find(([id])=>missing(id))?.[0]||'ok'
 function canAdvance(x){
  if(invalidKey)return false
  if(screen==='jeux'&&x.mode==='duo'&&gameMode==='voix'&&exerciseCount('voix',x)>0)return true
  return !missing(screen,x)
 }

 function chip(key,v,label,on,description='',type=''){
  return '<button type="button" class="wellChoice '+type+'" data-key="'+key+'" data-v="'+v+'" aria-pressed="'+Boolean(on)+'">'+
   '<span class="wellMark" aria-hidden="true"></span><span class="wellChoiceText"><strong>'+label+'</strong>'+
   (description?'<small>'+description+'</small>':'')+'</span></button>'
 }
 const group=(title,body)=>'<fieldset><legend>'+title+'</legend>'+body+'</fieldset>'
 const grid=(body,extra='')=>'<div class="wellGrid '+extra+'">'+body+'</div>'
 const action=(key,label)=>'<button type="button" data-custom="'+key+'" aria-expanded="'+custom.has(key)+'">'+label+'</button>'
 function field(key,label,type,v,min,open){
  return open?'<label class="wellInput">'+label+'<input data-key="'+key+'" type="'+type+'" value="'+(v||'')+'"'+(min?' min="'+min+'"':'')+'></label>':''
 }
 function exercises(x){
  if(x.mode!=='duo')gameMode=x.mode
  const types=['voix','ecran']
  const tabs=x.mode==='duo'?'<div class="wellTabs" role="group" aria-label="Format des exercices">'+types.map(m=>
   '<button type="button" data-mode="'+m+'" aria-pressed="'+(m===gameMode)+'">'+modes[m]+' ('+exerciseCount(m,x)+')</button>').join('')+'</div>':''
  const choices=games.filter(g=>g[2]===gameMode&&available(g,x)).map(([id,name,,description])=>
   chip('jeux',id,name,x.jeux.includes(id),description,'wellCard wellMulti')).join('')
  const count=x.jeux.length
  const status=count===1?'1 exercice choisi':count>1?count+' exercices choisis':
   x.mode==='duo'?'Choisissez au moins un exercice par format.':'Choisissez au moins un exercice.'
  return tabs+grid(choices,'wellExercises')+'<p class="wellCount" role="status">'+status+'</p>'
 }
 function firstSessionText(date,selectedDays){
  const session=firstSession(date,selectedDays)
  return session?wellnessText('Première séance : {0}',wellnessDate(session)):''
 }
 function startDateDetails(date,selectedDays){
  const startDate=wellnessDate(date)
  const session=firstSession(date,selectedDays)
  if(session===date)
   return '<span data-shared-date>'+wellnessText('Date de début et première séance : {0}',startDate)+'</span>'
  return '<span data-start-date>'+wellnessText('Date de début : {0}',startDate)+'</span>'+
   (session?'<br><span data-first-session>'+wellnessText('Première séance : {0}',wellnessDate(session))+'</span>':'')
 }
 function dates(x){
  const first=earliestStart(x),today=tomorrow(0)
  const presets=[[1,'Demain'],[2,'Après-demain'],[7,'Dans une semaine']]
  if(first===today)presets.unshift([0,'Aujourd’hui'])
  const startPresets=presets.map(([n,label])=>{
   const date=tomorrow(n)
   return chip('debut',date,label,x.debut===date)
  }).join('')
  const customStart=custom.has('debut')||Boolean(x.debut&&!presets.some(([n])=>tomorrow(n)===x.debut))
  const preview=x.debut?startDateDetails(x.debut,x.jours):''
  const start=group('Date de début',grid(startPresets+action('debut','Autre date'))+
   field('debut','Autre date de début','date',x.debut,first,customStart)+
   (preview?'<p data-start-preview role="status">'+preview+'</p>':''))
  if(!x.debut)return start
  const endPresets=Object.entries(durations).map(([n,label])=>chip('fin',n,label,x.fin===plus(x.debut,Number(n)-1))).join('')
  const customEnd=x.fin&&x.fin!==ongoing&&!Object.keys(durations).some(n=>x.fin===plus(x.debut,Number(n)-1))
  return start+group('Pendant combien de temps\u00a0?',grid(chip('fin',ongoing,ongoingLabel,x.fin===ongoing)+endPresets+action('fin','Autre date'))+
   field('fin','Autre date de fin','date',x.fin===ongoing?'':x.fin,x.debut,custom.has('fin')||customEnd))
 }
 function contact(x){
  const choices=Object.entries(channels).map(([v,label])=>chip('canal',v,label,x.canal===v,wellnessContact[x.mode][v],'wellCard')).join('')
  if(x.canal!=='appel')return grid(choices,'wellFull')
  const retries=Object.keys(retryChoices).map(v=>chip('tentatives',v,v==='1'?'Ne pas rappeler':'Réessayer '+(Number(v)-1)+' fois',x.tentatives===v)).join('')
  const waits=Object.entries(retryWait).map(([v,label])=>chip('delai',v,label,x.delai===v)).join('')
  return grid(choices,'wellFull')+group('Si vous ne répondez pas',group('Rappels',grid(retries))+
   (x.tentatives==='1'?'':group('Entre deux appels',grid(waits))))
 }
 function review(x){
  const edit=(screen,label,group)=>'<button type="button" data-edit="'+screen+'" aria-label="'+
   wellnessText('{0}\u00a0: {1}',wellnessText(label),wellnessText(group))+'">'+label+'</button>'
  const row=(title,main,detail,links)=>'<article><h3>'+title+'</h3><p><strong>'+main+'</strong></p>'+
   (detail?'<p>'+detail+'</p>':'')+'<div class="wellLinks">'+links.map(([screen,label])=>edit(screen,label,title)).join('')+'</div></article>'
  const schedule=Object.keys(days).find(id=>days[id]===x.jours)
  const locale=wellnessLocale(),french=locale.startsWith('fr')
  const daysText=schedule?wellnessText(groups[schedule]):french
   ?'Le '+wellnessList.format([...x.jours].map((n,i)=>(i?'le ':'')+week[n-1].toLowerCase()))
   :new Intl.ListFormat(locale).format([...x.jours].map(n=>wellnessText(week[n-1])))
  const dateText=(x.fin===ongoing
   ?wellnessText('À partir du {0}, jusqu’à ce que vous arrêtiez',wellnessDate(x.debut))
   :wellnessText('À partir du {0}, jusqu’au {1}',wellnessDate(x.debut),wellnessDate(x.fin)))+
   '. '+(window.vyvaZone?.label()||wellnessText('Heure de Paris'))+'.'
  const firstSessionLine=firstSessionText(x.debut,x.jours)
  const positionText=wellnessText(x.position==='mixte'?'assises ou debout avec appui':wellnessPositions[x.position][0])
  const sessionDetail=(x.mode==='voix'?wellnessText('En position assise.'):wellnessText('Vidéos\u00a0: {0}.',
   locale.startsWith('de')?positionText:positionText.toLocaleLowerCase(locale)))
  const format=wellnessText(x.mode==='duo'?'Voix et écran':modes[x.mode])
  const activityNames=mode=>selected(x).filter(g=>g[2]===mode).map(g=>wellnessText(g[1])).join(', ')
  const activities=x.mode==='duo'?wellnessText('{0} (voix). {1} (écran)',activityNames('voix'),activityNames('ecran')):activityNames(x.mode)
  const deliveryDetails=wellnessText(wellnessContact[x.mode][x.canal])+retryDetails(x)
  return '<div class="wellRecap">'+
   row('Quand',wellnessText('{0}, à {1}',daysText,wellnessHour(x.heure)),
    dateText+(firstSessionLine?'<br><span data-first-session>'+firstSessionLine+'</span>':''),[['horaire','Modifier'],['dates','Dates']])+
   row('Votre séance',wellnessText(format),sessionDetail,[['mode','Modifier'],...(x.mode==='voix'?[]:[['position','Position']])])+
   row('Vos exercices',activities,'',[['jeux','Modifier']])+
   row('Pour vous prévenir',channels[x.canal],deliveryDetails,[['contact','Modifier']])+
   '</div><p class="wellSafety">'+wellnessSafety+'</p>'
 }
 function body(x){
  switch(screen){
   case 'mode':return grid(Object.entries(modes).map(([v,name])=>chip('mode',v,name,x.mode===v,wellnessModeDescriptions[v],'wellCard')).join(''),'wellFull')
   case 'position':return grid(Object.entries(wellnessPositions).map(([v,[name,description]])=>chip('position',v,name,x.position===v,description,'wellCard')).join(''),'wellFull')+
    (x.position&&x.position!=='assis'?'<p class="wellSafety">'+wellnessWarning+'</p>':'')
   case 'jeux':return exercises(x)
   case 'horaire':{
    const customDays=custom.has('jours')||Boolean(x.jours&&!Object.values(days).includes(x.jours))
    const presets=Object.entries(groups).map(([v,label])=>chip('jours',v,label,x.jours===days[v]&&!customDays)).join('')
    const individual=customDays?grid(week.map((label,i)=>chip('jours',i+1,label,x.jours?.includes(String(i+1)),'','wellMulti')).join('')):''
    const times=Object.entries(wellnessTimes).map(([v,label])=>chip('heure',v,label,x.heure===v)).join('')
    return group('Vos jours',grid(presets+action('jours','Choisir mes jours'))+individual)+
     group('Votre heure locale',grid(times+action('heure','Autre heure'),'wellTimes')+
      field('heure','Autre heure locale','time',x.heure,'',custom.has('heure')||Boolean(x.heure&&!wellnessTimes[x.heure])))
   }
   case 'dates':return dates(x)
   case 'contact':return contact(x)
   case 'ok':return review(x)
  }
 }
 function render(focusHeading=false,focusSelector=''){
  const list=steps()
  if(screen==='ok'||!list.some(([id])=>id===screen)){
   const next=firstIncomplete()
   if(next!==screen){
    if(screen==='ok')editing=true
    setScreen(next)
    focusHeading=true
   }
  }
  const x=data()
  const index=list.findIndex(([id])=>id===screen)
  const heading=list[index][1]
  box.dataset.screen=screen
  const note=!wellnessScheduling&&(screen==='mode'||screen==='ok')?'<p class="wellnessNote">'+wellnessNote+'</p>':''
  const back=index?'<button type="button" class="wizback" data-back>← Retour</button>':'<button type="button" class="wizback" data-exit>← Activités</button>'
  const next=screen==='ok'?'Valider mon programme':editing?'Enregistrer':'Continuer'
  box.innerHTML='<div class="medtop"><img src="wellness.svg" alt="">Bien-être</div><h2 tabindex="-1">'+heading+'</h2>'+note+
   '<div class="wellBody">'+body(x)+'</div><div role="alert" id="wellnessError"></div>'+
   '<div class="stepActions">'+back+'<button type="button" class="medok" data-next'+(canAdvance(x)?'':' disabled')+'>'+next+'</button></div>'
  box.querySelector('[role=alert]').textContent=inputError
  const timeChoices=box.querySelector('.wellTimes')
  if(timeChoices)window.vyvaZone?.picker(timeChoices,refreshStart)
  journey.decorate(box,false)
  wizard.progress(box,index,list.length)
  lastEarliest=earliestStart(x);lastToday=tomorrow(0)
  if(focusHeading)wizard.top(box)
  else if(focusSelector)box.querySelector(focusSelector)?.focus({preventScroll:true})
  box.dataset.question=missing(screen,x)||keys(screen,x)[0]||''
 }
 function info(){
  if(isDone())return 'Préférences bien-être prêtes.'
  if(screen==='ok')return 'Vérifiez votre programme avant de le valider.'
  const question=box.dataset.question
  if(question==='jeux'&&data().mode==='duo'&&exerciseCount('voix')&&!exerciseCount('ecran'))
   return 'Choisissez au moins un exercice sur écran.'
  return (wellnessQuestions[question]||wellnessGroups.find(([id])=>id===screen)[1])+' '+
   [...box.querySelectorAll('button[data-key]')].filter(b=>b.dataset.key===question).map(b=>b.querySelector('strong').textContent).join(', ')
 }
 function setScreen(id){
  screen=id;inputError='';invalidKey=''
  if(id==='jeux'){
   const needsScreenExercise=editing&&data().mode==='duo'&&exerciseCount('voix')&&!exerciseCount('ecran')
   gameMode=!enabled('voix')||needsScreenExercise?'ecran':'voix'
  }
 }
 function move(id){
  setScreen(id)
  render(true)
 }
 function advance(){
  if(!canAdvance(data()))return
  if(screen==='ok'){
   if(firstIncomplete()==='ok')setDone(true)
   else render(true)
   return
  }
  if(screen==='jeux'&&data().mode==='duo'&&gameMode==='voix'&&!exerciseCount('ecran')){
   gameMode='ecran';render(false,'[data-mode="ecran"]');return
  }
  if(editing){
   const next=firstIncomplete()
   if(next==='ok')editing=false
   move(next)
   return
  }
  const list=steps()
  move(list[list.findIndex(([id])=>id===screen)+1][0])
 }
 function hide(){box.hidden=true;voice=false;$('main').classList.remove('medonly','medvoice')}
 function reset(){hide();clear();screen='mode';editing=false;custom.clear();invalidKey='';inputError='';gameMode='voix'}
 function open(spoken,deliveryEdit=false){
  for(const other of [checkin,brain,med,health,concierge])if(other.visible)other.hide()
  topicsChosen.delete(topics.length);topicsChosen.add(5)
  voice=spoken
  if(deliveryEdit){screen='contact';editing=true}
  else if(box.hidden){screen=firstIncomplete();if(screen==='jeux')gameMode=enabled('voix')?'voix':'ecran'}
  box.hidden=false
  $('main').classList.toggle('medonly',!voice);$('main').classList.toggle('medvoice',voice)
  if(!voice){$('#step').textContent='Bien-être';$('progress').hidden=true}
  render(true)
 }
 function sync(){if(voice)notify('Bien-être. Modification manuelle. '+info())}
 function submit(p,key,focusSelector=''){
  const previous=data()
  // The scheduling API still requires a pace. Keep an existing preference or use Gentle.
  const changes={...p}
  if(p.mode){
   if(!previous.rythme&&p.rythme==null)changes.rythme='modere'
   // Match Brain Coach. Retain the review choice until the format changes.
   if(!p.canal&&(p.mode!==previous.mode||!previous.canal))
    changes.canal=p.mode==='ecran'?'whatsapp':'appel'
  }
  const error=apply(changes)
  if(error){
   invalidKey=key;inputError=error
   if(key==='debut')box.querySelector('[data-start-preview]')?.remove()
   box.querySelector('[role=alert]').textContent=error
   box.querySelector('[data-next]').disabled=true
   return false
  }
  invalidKey='';inputError=''
  if(previous.debut&&!data().debut)inputError='Ce créneau est passé. Choisissez une autre date.'
  else if(previous.fin&&!data().fin&&data().debut)inputError=wellnessEmptyPeriod
  render(false,focusSelector)
  return true
 }
 function update(p){
  if(p.action==='fermer'){topicsChosen.delete(5);reset();return 'Bien-être fermé.'}
  if(box.hidden)open(true)
  if(p.activites)for(const v of p.activites.split(',')){
   const i=['discussion','memoire','medicaments','sante','concierge','bien_etre'].indexOf(v.trim())
   if(i>=0)topicsChosen.add(i)
  }
  if(p.action==='confirmer'){
   if(screen==='ok')advance()
   return info()
  }
  const fields={...p}
  delete fields.action
  if(!submit(fields,box.dataset.question||Object.keys(fields)[0]||''))return inputError+' '+info()
  return info()
 }
 box.addEventListener('focusin',event=>{
  const key=event.target.dataset.key
  if(key)box.dataset.question=key
 })
 box.onchange=event=>{
  const {key}=event.target.dataset
  if(!key)return
  const fieldValue=event.target.value
  if(!fieldValue){
   if(key==='debut'||key==='fin')clearDate(key)
   invalidKey=key;inputError=wellnessQuestions[key]
   if(key==='debut'){
    custom.add(key)
    render(false,'input[data-key="debut"]')
    return
   }
   box.querySelector('[role=alert]').textContent=inputError
   box.querySelector('[data-next]').disabled=true
   return
  }
  custom.add(key)
  if(submit({[key]:fieldValue},key,'input[data-key="'+key+'"]'))sync()
 }
 box.onclick=event=>{
  const button=event.target.closest('button')
  if(!button)return
  if(button.hasAttribute('data-exit')){hide();page=0;show();return}
  if(button.hasAttribute('data-back')){
   if(screen==='contact'){advance();sync();return}
   const list=steps()
   move(list[list.findIndex(([id])=>id===screen)-1][0]);sync();return
  }
  if(button.hasAttribute('data-next')){advance();if(!isDone())sync();return}
  if(button.dataset.edit){editing=true;setDone(false);move(button.dataset.edit);sync();return}
  if(button.dataset.mode){gameMode=button.dataset.mode;render(false,'[data-mode="'+gameMode+'"]');return}
  if(button.dataset.custom){
   const key=button.dataset.custom
   custom.add(key)
   render(false,key==='jours'?'[data-custom="jours"]':'input[data-key="'+key+'"]')
   box.dataset.question=key;return
  }
  const {key,v}=button.dataset
  if(!key||!v)return
  let chosen=v
  if(key==='jeux'||key==='jours'&&/^\d$/.test(v)){
   const answers=new Set(data()[key]||[])
   if(answers.has(v))answers.delete(v);else answers.add(v)
   chosen=key==='jours'?[...answers].join(''):[...answers]
  }else if(['jours','heure','debut','fin'].includes(key))custom.delete(key)
  if(submit({[key]:chosen},key,'button[data-key="'+key+'"][data-v="'+v+'"]'))sync()
 }
 function refreshStart(){
  if(box.hidden||isDone())return
  const x=data(),earliest=earliestStart(x)
  if(!x.heure)return
  if(x.debut&&x.debut<earliest){
   clearDate('debut')
   if(steps().findIndex(([id])=>id===screen)>=steps().findIndex(([id])=>id==='dates'))screen='dates'
   invalidKey='';inputError='Ce créneau est passé. Choisissez une autre date.'
   render(true)
  }else if(box.dataset.screen==='dates'&&(earliest!==lastEarliest||tomorrow(0)!==lastToday))render()
 }
 window.setInterval(refreshStart,10000)
 document.addEventListener('visibilitychange',refreshStart)
 function retryDetails(x){
  if(x.canal!=='appel')return ''
  return ' '+(x.tentatives==='1'?wellnessText('Un seul appel.'):
   wellnessText('Réessayer {0} fois si vous ne répondez pas, après {1} minutes.',Number(x.tentatives)-1,x.delai))
 }
 function journeyRows(){
  const rows=recapRows()
  if(!wellnessScheduling)return rows
  return rows.filter(({key})=>key!=='tentatives'&&key!=='delai').map(row=>
   row.key==='canal'?{...row,detail:retryDetails(data()).trim()}:row)
 }
 return {recapRows:journeyRows,settings,recapItem:()=>[5,data().jours,[data().heure]],revise(){setDone(false);screen=firstIncomplete();editing=false},
  open,hide,reset,update,info,recap,connect:fn=>notify=fn,get visible(){return !box.hidden},get done(){return isDone()}}
}

function wellnessHeard(sentence){
 const simplify=s=>s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g,'').replace(/[^a-z0-9]+/g,' ').trim()
 const msg=simplify(sentence)
 if(!wellness.visible){
  if(!journey.visible&&page===0&&/^(?:je (?:choisis|veux|voudrais) (?:le )?)?(?:bien etre|wellness|tai chi|yoga sur chaise)$/.test(msg)){
   topicsChosen.delete(topics.length);topicsChosen.add(5)
   return journey.start(true)
  }
  return ''
 }
 const holder=$('#wellness'),key=holder.dataset.question
 const click=b=>{b?.click();return wellness.visible?wellness.info():'Suivez le récapitulatif.'}
 if(/^(continuer|suivant|suivante|c est tout|je confirme|terminer|enregistrer|valider mon programme)$/.test(msg))
  return click(holder.querySelector('[data-next]'))
 if(/^(retour|en arriere)$/.test(msg))return click(holder.querySelector('[data-back]'))
 if(holder.dataset.screen==='ok'){
  if(/^(modifier le mode de reception|modifier le contact|modifier le rappel)$/.test(msg))
   return click(holder.querySelector('[data-edit="contact"]'))
  return wellness.info()
 }
 const options=[...holder.querySelectorAll('button[data-key="'+key+'"]')].filter(b=>!b.disabled)
 const aliases={mode:{voix:['a voix haute','par la voix','voix','audio'],ecran:['ecran','video'],duo:['duo','voix et ecran']},
  position:{assis:['assis','assise','sur une chaise'],appui:['debout','avec appui'],mixte:['mixte']},
  canal:{appel:['telephone','appel','par telephone'],whatsapp:['par whatsapp']}}
 const phrase=msg.replace(/^(je prefere |je voudrais |je choisis |je veux |plutot )/,'')
 const numeric=phrase.replace(/\b(un|une|deux|trois|quatre|cinq|dix|quinze|vingt|trente)\b/g,n=>({un:1,une:1,deux:2,trois:3,quatre:4,cinq:5,dix:10,quinze:15,vingt:20,trente:30})[n])
 const answer=['tentatives','delai','heure','fin'].includes(key)?numeric:phrase
 if(key==='fin'&&['sans fin','sans date de fin','jusqu a ce que j arrete'].includes(answer))return journey.voiceUpdate(5,{fin:'sans_fin'})
 if(key==='jours'){
  if(answer==='choisir mes jours')return click(holder.querySelector('[data-custom="jours"]'))
  const weekdays=['lundi','mardi','mercredi','jeudi','vendredi','samedi','dimanche']
  const names=answer.replace(/\ble[s]?\b/g,'').trim().split(/\s+(?:et\s+)?/)
  if(names.length&&names.every(day=>weekdays.includes(day))){
   if(!holder.querySelector('[data-key="jours"][data-v="1"]'))holder.querySelector('[data-custom="jours"]')?.click()
   return journey.voiceUpdate(5,{jours:names.map(day=>weekdays.indexOf(day)+1).join('')})
  }
 }
 if(key==='jeux'&&/^(sur ecran|a voix haute|voix|guide par la voix)$/.test(answer))
  return click(holder.querySelector('[data-mode="'+(answer==='sur ecran'?'ecran':'voix')+'"]'))
 if(key==='heure'){
  const time=answer.match(/^(?:a )?(\d{1,2})(?:\s*(?:h(?:eures?)?)?\s+(\d{1,2})|\s*h(?:eures?)?)?$/)
  if(time)return journey.voiceUpdate(5,{heure:time[1].padStart(2,'0')+':'+(time[2]||'00').padStart(2,'0')})
 }
 if((key==='debut'||key==='fin')&&/^\d{4}-\d\d-\d\d$/.test(sentence.trim()))return journey.voiceUpdate(5,{[key]:sentence.trim()})
 const label=b=>simplify(b.querySelector('strong').textContent)
 const matches=options.find(b=>label(b)===answer||aliases[key]?.[b.dataset.v]?.includes(answer)||
  key==='delai'&&b.dataset.v===answer)
 // A distinct label may identify another field. Bare numbers always use the active question.
 const alternatives=/^\d+$/.test(numeric)?[]:[...holder.querySelectorAll('button[data-key]')].filter(b=>
  !b.disabled&&b.dataset.key!==key&&[phrase,numeric].includes(label(b)))
 const match=matches||(alternatives.length===1?alternatives[0]:null)
 if(!match)return wellness.info()
 if(match.dataset.key==='jeux'&&match.getAttribute('aria-pressed')==='true')return wellness.info()
 return click(match)
}
