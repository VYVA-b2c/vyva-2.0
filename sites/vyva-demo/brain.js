function practiceWizard(w){
 const idx=w?5:1,title=w?'Bien-être':'Brain Coach',prefix=w?'wellness':'brain'
 const available=(g,x=d)=>!w||g[2]==='voix'||!g[4]||x.position==='mixte'||x.position===g[4]
 const games=w?.exercises||[["face_name_match","Visages et prénoms","ecran",4],["remember_later","À retenir pour plus tard","ecran",4],["memory_match","Paires à retrouver","ecran",3],["word_recall","Mots à retenir","ecran",3],["sequence_memory","Rythmes à reproduire","ecran",3],["dual_task_walk","Double tâche","ecran",3],["listen_closely","Écoute attentive","ecran",2],["number_trails","Parcours de chiffres","ecran",3],["category_sort","Tri par catégorie","ecran",4],["reverse_digits","Chiffres à l’envers","voix",3],["immediate_story_recall","Souvenirs d’une histoire","voix",4],["word_order","Position des mots","voix",2],["target_count","Compter les cibles","voix",2],["opposites","Les contraires","voix",2],["instruction_follow","Suivre les consignes","voix",3],["odd_one_out","Trouver l’intrus","voix",2],["number_sequence","Suites de nombres","voix",3],["remaining_items","Calcul mental","voix",3],["spoken_riddles","Devinettes","voix",3],["curious_minds","Esprits curieux","voix",3]]
 const box=document.createElement('div')
 box.id=prefix;box.hidden=true;$('main').append(box)
 const modes=w?.modes||{voix:'À voix haute',ecran:'Sur écran',duo:'Les deux'}
 const channels={appel:'Appel téléphonique',whatsapp:'WhatsApp'}
 const week=['Lundi','Mardi','Mercredi','Jeudi','Vendredi','Samedi','Dimanche']
 const days={quotidien:'1234567',semaine:'12345',weekend:'67'}
 const groups={quotidien:'Tous les jours',semaine:'Du lundi au vendredi',weekend:'Le week-end'}
 const ongoing='sans_fin'
 const ongoingLabel='Jusqu’à ce que j’arrête'
 const durations={7:'1 semaine',14:'2 semaines',28:'4 semaines'}
 const labels={mode:'Mode',jeux:'Jeux',niveau_voix:'Niveau oral',niveau_ecran:'Niveau tactile',jours:'Jours',heure:'Heure locale',debut:'Début',fin:'Fin',canal:'Rappel',tentatives:'Si je ne réponds pas',delai:'Délai entre deux essais'}
 const questions={mode:'Comment aimeriez-vous jouer ?',jeux:'Quels jeux vous tentent ?',niveau_voix:'Quel niveau pour les jeux à voix haute ?',niveau_ecran:'Quel niveau pour les jeux sur écran ?',jours:'Quels jours aimeriez-vous jouer ?',heure:'À quelle heure ?',debut:'Quand souhaitez-vous commencer ?',fin:'Pendant combien de temps ?',canal:'Comment vous rappeler la séance ?',tentatives:'Si je ne réponds pas',delai:waitAsk,ok:'Tout vous convient ?'}
 if(w){
  const {jours,heure,debut,fin,canal,tentatives,delai}=labels
  for(const k of Object.keys(labels))delete labels[k]
  Object.assign(labels,w.labels,{jours,heure,debut,fin,canal,tentatives,delai})
  Object.assign(questions,w.questions)
 }
 labels.canal='Accès à la séance'
 questions.canal='Comment souhaitez-vous recevoir votre séance ?'
 function delivery(channel){
  const link=w?'Lien vidéo sur WhatsApp':'Lien de jeu sur WhatsApp'
  if(channel==='appel')return d.mode==='voix'?channels.appel:channels.appel+' + '+link
  if(d.mode==='ecran')return link
  const voice=w?'Demande de rappel sur WhatsApp':'Appel à lancer sur WhatsApp'
  return d.mode==='duo'?voice+' + '+link:voice
 }
 let d={},done=false,edit='',voice=false,notify=()=>{}
 const enabled=(m,x=d)=>x.mode===m||x.mode==='duo'
 const selected=(x=d)=>games.filter(g=>x.jeux?.includes(g[0]))
 const plus=(date,n)=>new Date(Date.parse(date)+86400000*n).toISOString().slice(0,10)
 const valid=v=>/^\d{4}-\d\d-\d\d$/.test(v)&&isFinite(Date.parse(v))&&plus(v,0)===v
 const active=x=>Object.keys(labels).filter(k=>k==='tentatives'?x.canal==='appel':k==='delai'?x.canal==='appel'&&x.tentatives>1:!k.startsWith('niveau_')||enabled(k.slice(7),x))
 const parisTime=new Intl.DateTimeFormat('fr-FR',{timeZone:'Europe/Paris',hour:'2-digit',minute:'2-digit',hourCycle:'h23'})
 function earliestStart(x,now=new Date()){
  const today=paris.format(now)
  return x.heure>(window.vyvaZone?.time(now)??parisTime.format(now))?today:plus(today,1)
 }
 function firstSession(start,days){
  for(let i=0;i<7;i++){
   const day=plus(start,i)
   if(days?.includes(String(new Date(day).getUTCDay()||7)))return day
  }
 }
 function next(x=d){
  for(const k of active(x)){
   if(!x[k])return k
   if(k==='jeux'&&['voix','ecran'].some(m=>enabled(m,x)&&!selected(x).some(g=>g[2]===m)))return k
   if(k==='debut'&&x.debut<earliestStart(x))return k
   if(k==='fin'&&x.fin!==ongoing&&!Array.from({length:7},(_,i)=>plus(x.debut,i)).some(y=>y<=x.fin&&x.jours.includes(String(new Date(y).getUTCDay()||7))))return k
  }
  return 'ok'
 }
 function value(k){
  if(w?.choices[k])return w.choices[k][d[k]]||''
  if(k==='jeux')return selected().map(g=>g[1]+(w&&d.mode==='duo'?' ('+modes[g[2]].toLowerCase()+')':'')).join(', ')
  if(!d[k])return ''
  if(k==='heure'&&window.vyvaZone)return d[k]+' ('+vyvaZone.id+')'
  if(k==='jours')return groups[Object.keys(days).find(v=>days[v]===d.jours)]||[...d.jours].map(n=>week[n-1]).join(', ')
  if(k==='fin'&&d.fin===ongoing)return ongoingLabel
  if(k==='debut'||k==='fin')return nice(d[k])
  if(k==='tentatives')return retryLabel(d[k])
  if(k==='delai')return retryWait[d[k]]
  return k==='mode'?modes[d.mode]:k==='canal'?delivery(d.canal):d[k]
 }
 const minutes=()=>w?0:selected().reduce((n,g)=>n+g[3],0)
 const recapRows=()=>active(d).filter(value).map(k=>({key:k,text:labels[k]+' · '+value(k)+(k==='jeux'&&minutes()?' · ≈ '+minutes()+' min':'')}))
 const recap=()=>recapRows().map(row=>row.text).join(' — ')
 function rawInfo(){
  const k=next()
  return (done?'Brain Coach prêt. Confirmez sur WhatsApp après le récapitulatif.':k==='tentatives'?retryAsk:questions[k])+(k==='debut'?' Première date possible : '+nice(earliestStart(d))+'.':'')+(k==='fin'?' Pour une durée sans date de fin, utilisez fin = sans_fin.':'')+' '+recap()+' '+JSON.stringify(d)+(k==='jeux'?' Choisir au moins un exercice par mode. Jeux disponibles : '+games.filter(g=>enabled(g[2])).map(g=>g[2]+' '+g[0]+' '+g[1]).join(', '):'')
 }
 function apply(p){
  const x={...d}
  if(w)for(const k of Object.keys(w.choices))if(p[k]!=null&&!(w.grouped&&k==='position')){
   if(!Object.hasOwn(w.choices[k],p[k]))return questions[k]
   x[k]=String(p[k])
   if(k==='position')x.jeux=selected(x).filter(g=>available(g,x)).map(g=>g[0])
  }
  if(p.mode){
   if(!Object.hasOwn(modes,p.mode))return 'Précisez le mode.'
   // Keep an explicit review choice until the user actually changes format.
   if(!w?.grouped&&(x.mode!==p.mode||!x.canal))x.canal=p.mode==='ecran'?'whatsapp':'appel'
   x.mode=p.mode
   for(const m of ['voix','ecran'])if(!enabled(m,x))delete x['niveau_'+m]
   if(!w?.grouped)x.jeux=selected(x).filter(g=>enabled(g[2],x)).map(g=>g[0])
  }
  if(w?.grouped){
   if(p.position!=null&&!Object.hasOwn(w.choices.position,p.position))return questions.position
   if(x.mode==='voix')x.position='assis'
   else if(p.position!=null)x.position=String(p.position)
   else if(d.mode==='voix'&&p.mode)delete x.position
   if(p.mode||p.position!=null){
    const allowed=new Set(games.filter(g=>enabled(g[2],x)&&available(g,x)).map(g=>g[0]))
    x.jeux=(x.jeux||[]).filter(id=>allowed.has(id))
   }
  }
  if(p.jeux!==undefined&&p.jeux!==''){
   const ids=Array.isArray(p.jeux)?p.jeux:p.jeux.split(',').map(i=>i.trim())
   if(ids.some(id=>!games.some(g=>g[0]===id&&enabled(g[2],x)&&available(g,x))))return 'Choisissez des jeux du mode sélectionné.'
   x.jeux=[...new Set(ids)]
  }
  for(const k of ['niveau_voix','niveau_ecran'])if(p[k]){
   if(!enabled(k.slice(7),x)||!/^[1-5]$/.test(p[k]))return 'Choisissez un niveau de 1 à 5 par mode actif.'
   x[k]=String(p[k])
  }
  if(p.jours!==undefined){
   const v=Object.hasOwn(days,p.jours)?days[p.jours]:String(p.jours).replace(/[, ]/g,'')
   if(!/^[1-7]*$/.test(v))return 'Précisez les jours.'
   x.jours=[...new Set(v)].sort().join('')
  }
  if(p.heure){if(!/^([01]\d|2[0-3]):[0-5]\d$/.test(p.heure))return 'Heure invalide.';x.heure=p.heure}
  if(p.debut){
   const v=/^aujourd['’]hui$/i.test(p.debut)?tomorrow(0):p.debut==='demain'?tomorrow():p.debut==='après-demain'?tomorrow(2):p.debut==='dans une semaine'?tomorrow(7):p.debut==='dans deux semaines'?tomorrow(14):p.debut
   if(!valid(v)||v<earliestStart(x))return (w?.grouped?'La première date possible est le ':'Choisissez une date à partir du ')+nice(earliestStart(x))+'.'
   x.debut=v
   if(x.fin!==ongoing&&x.fin<v)delete x.fin
  }
  if(x.debut&&x.debut<earliestStart(x))delete x.debut
  if(p.fin){
   if(!x.debut)return 'Précisez le début.'
   if(/^(sans_fin|sans fin|sans date de fin|jusqu’à ce que j’arrête|illimité)$/i.test(String(p.fin).trim().replaceAll("'",'’')))x.fin=ongoing
   else{
   const v=/^[1-9]\d{0,2}$/.test(p.fin)?plus(x.debut,+p.fin-1):p.fin
   if(!valid(v)||v<x.debut)return w?.emptyPeriodMessage??'La fin doit suivre le début.'
   x.fin=v
   }
  }
  if(p.canal){if(!Object.hasOwn(channels,p.canal))return 'Choisissez appel ou WhatsApp.';x.canal=p.canal}
  if(x.canal==='appel'){
   if(w?.grouped){x.tentatives??='3';if(p.tentatives!=='1'&&(p.tentatives??x.tentatives)!=='1')x.delai??='10'}
   const error=updateRetries(x,p);if(error)return error
  }
  else {delete x.tentatives;delete x.delai}
  if((w?.grouped?x.debut&&x.fin!==ongoing&&firstSession(x.debut,x.jours)>x.fin:next(x)==='fin')&&x.fin){if(p.fin)return w?.emptyPeriodMessage??'Aucune séance sur ces dates. Prolongez la période.';delete x.fin}
  const changed=JSON.stringify(x)!==JSON.stringify(d)
  if(changed)done=false
  d=x
  if(p.action==='confirmer'&&!changed&&next()==='ok')done=true
  return ''
 }
 if(w?.grouped)return w.grouped({
  box, games, modes, channels, week, days, groups, durations, ongoing, ongoingLabel,
  apply, available, selected, enabled, value, recap, recapRows, plus, earliestStart, firstSession,
  settings:()=>({...d,jeux:[...(d.jeux||[])]}),
  clearDate:key=>{delete d[key]},
  clear:()=>{d={};done=false},
  setDone:value=>{done=value},
  isDone:()=>done
 })
 function info(){return w?(done?'Préférences bien-être prêtes.':questions[edit||next()]+' '+[...box.querySelectorAll('[data-v]:not([hidden])')].map(b=>b.textContent).join(', ')):rawInfo()}
 const tips={
  face_name_match:['Observez les visages, puis retrouvez le prénom de chacun.','Vous entraînez votre mémoire des noms et des visages.'],
  remember_later:['Gardez une information en tête pour la retrouver un peu plus tard.','Vous exercez votre mémoire après une pause.'],
  memory_match:['Retournez les cartes deux par deux pour retrouver les paires.','Vous entraînez votre mémoire visuelle et votre sens du repérage.'],
  word_recall:['Découvrez quelques mots, puis retrouvez-les de mémoire.','Vous exercez votre mémoire des mots.'],
  sequence_memory:['Observez une suite de signaux, puis reproduisez le rythme.','Vous travaillez votre attention et la mémoire des séquences.'],
  dual_task_walk:['Suivez deux consignes en même temps à l’écran.','Vous apprenez à partager votre attention entre deux tâches.'],
  listen_closely:['Écoutez les sons et repérez celui que le jeu vous demande de reconnaître.','Vous entraînez votre oreille à distinguer les sons.'],
  number_trails:['Repérez les chiffres à l’écran et touchez-les dans l’ordre demandé.','Vous travaillez votre attention visuelle et votre sens de l’ordre.'],
  category_sort:['Regroupez les éléments qui vont ensemble, comme les fruits ou les animaux.','Vous exercez votre logique et votre capacité à classer.'],
  reverse_digits:['Répétez les chiffres en sens inverse. Par exemple, « 2, 5, 8 » devient « 8, 5, 2 ».','Vous exercez votre mémoire de travail.'],
  immediate_story_recall:['Écoutez une courte histoire, puis rappelez-vous les détails demandés.','Vous travaillez votre écoute et votre mémoire du récit.'],
  word_order:['Écoutez une liste et retrouvez le mot qui occupait la place demandée.','Vous entraînez votre mémoire de l’ordre des mots.'],
  target_count:['Comptez combien de fois vous entendez l’élément demandé.','Vous exercez votre concentration au fil de l’écoute.'],
  opposites:['Donnez le contraire du mot proposé. Pour « chaud », répondez « froid ».','Vous mobilisez votre vocabulaire et votre souplesse d’esprit.'],
  instruction_follow:['Écoutez les consignes, puis suivez-les dans le bon ordre.','Vous travaillez votre compréhension et votre mémoire immédiate.'],
  odd_one_out:['Trouvez le mot qui ne va pas avec les autres. Entre « pomme, poire, chaise », c’est la chaise.','Vous exercez votre logique en repérant les points communs.'],
  number_sequence:['Écoutez une suite de nombres et trouvez celui qui vient après.','Vous entraînez votre raisonnement en repérant la règle.'],
  remaining_items:['Calculez ce qui reste. Vous avez cinq pommes et en donnez deux. Combien vous en reste-t-il ?','Vous pratiquez le calcul mental du quotidien.'],
  spoken_riddles:['Écoutez les indices et devinez ce qu’ils décrivent.','Vous faites des liens entre les idées et cherchez le mot juste.'],
  curious_minds:['Échangez avec VYVA autour d’un sujet et partagez vos impressions.','Vous explorez de nouvelles idées et vous vous exprimez librement.'],
  breath_garden:['Suivez le rythme du jardin pour inspirer et expirer tranquillement.','Une pause pour porter votre attention sur votre respiration.']
 }
 function gameRow(key,name,choice){
  const [how,benefit]=w?[games.find(g=>g[0]===key)[3],'']:tips[key],id=prefix+'-tip-'+key
  return '<div class="gameRow">'+choice+
   '<button type="button" class="gameInfo" aria-label="En savoir plus sur « '+name+' »" aria-expanded="false" aria-controls="'+id+'"><span aria-hidden="true">i</span></button>'+
   '<div class="gameTip" id="'+id+'" hidden><strong>'+name+'</strong>'+how+'<span>'+benefit+'</span></div></div>'
 }
 let shown=null,pinned=false
 function closeTip(){
  if(!shown)return
  shown.setAttribute('aria-expanded','false')
  shown.removeAttribute('aria-describedby')
  shown.nextElementSibling.hidden=true
  shown=null;pinned=false
 }
 function placeTip(){
  if(!shown)return
  if(!shown.isConnected||!shown.getClientRects().length)return closeTip()
  const t=shown.nextElementSibling,r=shown.getBoundingClientRect()
  if(r.bottom<0||r.top>innerHeight)return closeTip()
  const w=document.documentElement.clientWidth
  t.style.left=Math.max(8,Math.min(w-t.offsetWidth-8,r.right-t.offsetWidth+6))+'px'
  const above=r.top>innerHeight-r.bottom
  t.style.maxHeight=Math.max(68,(above?r.top:innerHeight-r.bottom)-8)+'px'
  t.style.top=(above?r.top-t.offsetHeight:r.bottom)+'px'
 }
 function openTip(b,keep){
  if(shown!==b)closeTip()
  shown=b;pinned=pinned||keep
  b.setAttribute('aria-expanded','true')
  b.setAttribute('aria-describedby',b.getAttribute('aria-controls'))
  b.nextElementSibling.hidden=false
  placeTip()
 }
 function bindTips(){
  for(const b of box.querySelectorAll('.gameInfo')){
   b.onpointerenter=e=>{if(e.pointerType==='mouse'&&!pinned)openTip(b,false)}
   b.parentNode.onpointerleave=e=>{if(e.pointerType==='mouse'&&shown===b&&!pinned)closeTip()}
   b.onclick=e=>{e.stopPropagation();if(shown===b&&pinned)closeTip();else openTip(b,true)}
   b.onblur=e=>{if(shown===b&&!b.parentNode.contains(e.relatedTarget)&&!pinned)closeTip()}
  }
 }
 document.addEventListener('pointerdown',e=>{if(shown&&!shown.parentNode.contains(e.target))closeTip()})
 document.addEventListener('focusin',e=>{if(shown&&!shown.parentNode.contains(e.target))closeTip()})
 document.addEventListener('keydown',e=>{if(e.key==='Escape')closeTip()})
 window.addEventListener('resize',placeTip)
 window.addEventListener('scroll',placeTip,{passive:true})
 let gameMode='voix'
 const expanded=new Set()
 const countGames=m=>selected().filter(g=>g[2]===m).length
 function gamePicker(chip){
  if(!enabled(gameMode))gameMode=d.mode
  const duo=d.mode==='duo'
  const group=games.filter(g=>g[2]===gameMode&&available(g))
  const more=expanded.has(gameMode)
  const visible=more?group:group.filter((g,i)=>i<6||d.jeux?.includes(g[0]))
  const remaining=group.length-visible.length
  const tabs=['voix','ecran'].map(m=>{
   const n=countGames(m)
   return '<button type="button" data-mode="'+m+'" aria-pressed="'+(gameMode===m)+'">'+modes[m]+
    (n?'<span aria-label="'+n+(n===1?' jeu sélectionné':' jeux sélectionnés')+'">'+n+'</span>':'')+'</button>'
  }).join('')
  const n=selected().length
  const status=w?(n?n+(n===1?' exercice choisi':' exercices choisis'):''):n?(n===1?'1 jeu choisi':n+' jeux choisis')+' · '+minutes()+' min environ':''
  return (duo?'<div class="gameModes" role="group" aria-label="Mode de jeu">'+tabs+'</div>':'')+
   '<div class="gameGroup" role="group" aria-label="'+modes[gameMode]+'" id="'+prefix+'List">'+
    visible.map(g=>gameRow(g[0],g[1],chip(g[0],g[1],d.jeux?.includes(g[0])))).join('')+
   '</div><div class="gameTools"><button type="button" '+(!more&&!remaining?'hidden ':'')+'data-more aria-expanded="'+more+'" aria-controls="'+prefix+'List">'+
    (more?'Voir moins de jeux ↑':remaining===1?'Voir le dernier jeu ↓':'Voir les '+remaining+' autres jeux ↓')+'</button>'+
    '<output aria-live="polite">'+status+'</output></div>'
 }
 function draw(scroll=false){
  closeTip()
  const k=edit||next()
  const chip=(v,t,on=d[k]===v)=>'<button data-v="'+v+'" aria-pressed="'+!!on+'">'+t+'</button>'
  const list=o=>Object.entries(o).map(([v,t])=>chip(v,t)).join('')
  let h=''
  if(w?.choices[k])h=list(w.choices[k])
  if(k==='mode')h=list(modes)
  if(k==='jeux')h=gamePicker(chip)
  if(k.startsWith('niveau_')){
   const levels=['Très facile','Facile','Moyen','Difficile','Très difficile']
   const choices=levels.map((label,i)=>{
    const n=i+1
    const bars=levels.map((_,j)=>'<i style="height:'+(6+3*j)+'px" class="'+(j<n?'filled':'')+'"></i>').join('')
    return '<button type="button" data-v="'+n+'" aria-pressed="'+(d[k]===String(n))+'" aria-label="Niveau '+n+' · '+label+'">'+
     '<span class="levelBars" aria-hidden="true">'+bars+'</span>'+n+'</button>'
   }).join('')
   h='<div class="levelScale" role="group" aria-label="'+labels[k]+'">'+choices+
    '<div class="levelEnds" aria-hidden="true"><span>Très facile</span><span>Très difficile</span></div></div>'
  }
  if(k==='jours')h=Object.keys(days).map(v=>chip(v,groups[v],d.jours===days[v])).join('')+'<hr>'+week.map((t,i)=>chip(i+1,t,d.jours?.includes(String(i+1)))).join('')
  if(k==='canal')h=Object.keys(channels).map(v=>chip(v,delivery(v))).join('')
  if(k==='tentatives')h=list(retryChoices)
  if(k==='delai')h=list(retryWait)
  if(k==='heure'||k==='debut'||k==='fin'){
   if(k==='fin'){
    const options=Object.entries(durations).map(([n,label])=>chip(n,label,d.fin===plus(d.debut,+n-1))).join('')
    h='<div class="durationOptions">'+chip(ongoing,ongoingLabel)+options+'</div><label for="'+prefix+'End">Ou choisir une date de fin</label>'
   }
   if(k==='debut'){
    const dateLabel=new Intl.DateTimeFormat(document.documentElement.lang,{weekday:'short',day:'numeric',month:'long',timeZone:'UTC'})
    const presets=[[1,'Demain'],[2,'Après-demain'],[7,'Dans une semaine'],[14,'Dans deux semaines']]
    if(earliestStart(d)===tomorrow(0))presets.unshift([0,'Aujourd’hui'])
    h='<div class="startDates">'+presets.map(([days,title])=>{
     const iso=tomorrow(days)
     const session=days===0&&firstSession(iso,d.jours)
     const detail=session&&session!==iso?'Première séance le '+dateLabel.format(new Date(session+'T12:00:00Z')):dateLabel.format(new Date(iso+'T12:00:00Z'))
     return chip(iso,'<span>'+title+'</span><span>'+detail+'</span>')
    }).join('')+'</div><label for="'+prefix+'Start">Choisir une autre date</label>'
   }
   h+='<input '+(k==='debut'?'id="'+prefix+'Start" ':k==='fin'?'id="'+prefix+'End" ':'')+'aria-label="'+labels[k]+'" '+(k==='heure'?'type="time"':'type="date" min="'+(k==='fin'?d.debut:earliestStart(d))+'"')+' value="'+(k==='fin'&&d.fin===ongoing?'':d[k]||'')+'">'
  }
  const ok=k==='ok'
  box.innerHTML='<div class="medtop"><img src="'+prefix+'.svg" alt="">'+title+'</div><h2>'+(done?'Mes séances':questions[k])+'</h2>'+
   (ok?'':'<div class="medrow current">'+h+'</div>')+
   '<div role="alert" id="'+prefix+'Error"></div>'+
   (minutes()&&(k==='jeux'||ok)?'<p>Environ '+minutes()+' min par séance</p>':'')+
   (done?(w?'':'<p>Confirmez ensuite sur WhatsApp.</p>'):'<button class="medok" data-next>'+ (ok?'Confirmer mes choix':'Continuer →')+'</button>')+
   '<div class="bcReview">'+active(d).filter(value).map(a=>'<button data-edit="'+a+'">'+labels[a]+' · '+value(a)+' <span>Modifier</span></button>').join('')+'</div>'+
   (voice?'':'<button data-exit>Retour aux activités</button>')
  if(k==='jeux'){
   bindTips()
   if(d.mode==='duo'&&countGames(gameMode)){
    const other=gameMode==='voix'?'ecran':'voix'
    if(!countGames(other))box.querySelector('[data-next]').textContent=(other==='voix'?'Jeux à voix haute':'Jeux sur écran')+' →'
   }
  }else if(k==='mode'){gameMode='voix';expanded.clear()}
  if(w){
   for(const node of box.querySelectorAll('[data-more],[data-mode],.gameModes,[data-next]')){
    const adapt=t=>t.replace('Mode de jeu','Format').replaceAll('jeux','exercices').replaceAll('Jeux','Exercices').replaceAll('jeu','exercice')
    if(node.hasAttribute('data-more')||node.hasAttribute('data-next'))node.textContent=adapt(node.textContent)
    if(node.ariaLabel)node.ariaLabel=adapt(node.ariaLabel)
    for(const span of node.querySelectorAll('span[aria-label]'))span.ariaLabel=adapt(span.ariaLabel)
   }
   if(!wellnessScheduling&&(k==='mode'||ok)){
    const note=document.createElement('p');note.className='wellnessNote'
    note.textContent='Ces préférences ne déclenchent pas encore de séance automatique.'
    box.querySelector('h2').after(note)
   }
  }
  journey.decorate(box,ok)
  wizard.single(box,k||'ok',active(d).filter(key=>key!=='canal'||k==='canal'))
  if(k==='debut')box.dataset.day=tomorrow(0)
 }
 function refreshStart(){
  if(box.hidden||done)return
  if(box.dataset.screen!=='debut'){
   if(!edit&&d.debut<earliestStart(d)&&next()==='debut'){
    delete d.debut;draw(true)
    box.querySelector('[role=alert]').textContent='Ce créneau est passé. Choisissez une autre date.'
   }
   return
  }
  const field=box.querySelector('#'+prefix+'Start')
  if(!field||field.min===earliestStart(d)&&box.dataset.day===tomorrow(0))return
  const expired=field.value&&field.value<earliestStart(d)
  if(d.debut<earliestStart(d))delete d.debut
  draw()
  if(expired)box.querySelector('[role=alert]').textContent='Ce créneau est passé. Choisissez une autre date.'
 }
 window.setInterval(refreshStart,10000)
 document.addEventListener('visibilitychange',refreshStart)
 function hide(){closeTip();box.hidden=true;voice=false;$('main').classList.remove('medonly','medvoice')}
 function reset(){gameMode='voix';expanded.clear();delete box.dataset.customDays;delete box.choicePage;if(!box.hidden)hide();d={};edit='';done=false}
 function open(spoken,deliveryEdit=false){
  if(concierge.visible)concierge.hide()
  if(health.visible)health.hide()
  if(checkin.visible)checkin.hide()
  if(med.visible)med.hide()
  if(w&&brain.visible)brain.hide()
  if(!w&&wellness.visible)wellness.hide()
  topicsChosen.delete(topics.length);topicsChosen.add(idx)
  voice=spoken;if(deliveryEdit)edit='canal';else if(box.hidden)edit='';box.hidden=false
  $('main').classList.toggle('medonly',!voice);$('main').classList.toggle('medvoice',voice)
  if(!voice){$('#step').textContent=title;$('progress').hidden=true}
  draw(true)
 }
 function update(p){
  if(p.action==='fermer'){topicsChosen.delete(idx);reset();return title+' fermé.'}
  if(box.hidden)open(true)
  if(p.activites)for(const v of p.activites.split(',')){let i=['discussion','memoire','medicaments','sante','concierge','bien_etre','conseil'].indexOf(v.trim());if(i>=0)topicsChosen.add(i)}
  const err=apply(p)
  if(err){box.querySelector('[role=alert]').textContent=err;return err+' '+info()}
  if(next()==='jeux'&&d.mode==='duo')gameMode=countGames('voix')?'ecran':'voix'
  edit='';draw(true);return info()
 }
 function sync(){if(voice)notify(title+'. Modification manuelle. '+info())}
 box.onchange=e=>{
  const k=edit||next()
  if(k==='debut'&&box.dataset.screen!=='debut'){refreshStart();return}
  if(k==='debut'){
   for(const b of box.querySelectorAll('.startDates button'))b.setAttribute('aria-pressed',String(b.dataset.v===e.target.value))
  }
  if(k==='fin'){
   for(const b of box.querySelectorAll('.durationOptions button')){
    const n=b.dataset.v
    b.setAttribute('aria-pressed',String(n!==ongoing&&plus(d.debut,+n-1)===e.target.value))
   }
   if(!e.target.value){delete d.fin;edit='fin';return}
  }
  if(!e.target.value)return
  const err=apply({[k]:e.target.value})
  box.querySelector('[role=alert]').textContent=err
  if(!err){edit=k;sync()}
 }
 box.onclick=e=>{
  const b=e.target.closest('button');if(!b)return
  const k=edit||next()
  if(k==='debut'&&box.dataset.screen!=='debut'){refreshStart();return}
  if(k==='jeux'&&(b.dataset.mode||b.hasAttribute('data-more'))){
   if(b.dataset.mode)gameMode=b.dataset.mode
   else if(expanded.has(gameMode))expanded.delete(gameMode)
   else expanded.add(gameMode)
   const reveal=!b.dataset.mode&&expanded.has(gameMode)
   draw()
   const target=b.dataset.mode?box.querySelector('[data-mode="'+gameMode+'"]'):reveal?box.querySelectorAll('.gameRow [data-v]')[6]:box.querySelector('[data-more]')
   if(!target||target.hidden){box.querySelector('[data-next]').focus();return}
   target.focus({preventScroll:true})
   target.scrollIntoView({block:'nearest'})
   return
  }
  if(b.hasAttribute('data-exit')){hide();page=0;editing=false;show();return}
  if(b.dataset.edit){done=false;edit=b.dataset.edit;draw(true);if(voice)notify('La personne corrige '+labels[edit]+'. '+questions[edit]);return}
  if(b.hasAttribute('data-next')){
   const input=box.querySelector('input:not([data-contact])')
   const err=k==='fin'&&d.fin===ongoing&&input?.validity.valid&&!input.value?'':input?(!input.value?'Choisissez une valeur.':apply({[k]:input.value})):''
   if(k==='jeux'){
    const missing=['voix','ecran'].find(m=>enabled(m)&&!selected().some(g=>g[2]===m))
    if(missing){
     if(missing!==gameMode&&countGames(gameMode)){
      gameMode=missing;draw();box.querySelector('[data-mode="'+gameMode+'"]').focus();return
     }
     const msg=box.querySelector('[role=alert]')
     msg.textContent=missing==='voix'?'Choisissez un exercice à voix haute.':'Choisissez un exercice sur écran.'
     msg.scrollIntoView({block:'nearest'})
     return
    }
   }
   if(err||next()===k&&k!=='ok'){box.querySelector('[role=alert]').textContent=err||(k==='jeux'?'Choisissez au moins un exercice par mode.':questions[k]);return}
   if(k==='ok')done=true
   edit='';draw(true);sync();return
  }
  let v=b.dataset.v
  if(k==='jeux'&&!v)return
  if(k==='jeux'||k==='jours'&&/^\d$/.test(v)){
   const set=new Set(d[k]||[]);if(set.has(v))set.delete(v);else set.add(v)
   v=k==='jours'?[...set].join(''):[...set]
  }
  const err=apply({[k]:v})
  if(err){box.querySelector('[role=alert]').textContent=err;return}
  edit=k;draw();sync()
  box.querySelector('[data-v="'+b.dataset.v+'"]')?.focus({preventScroll:true})
 }
 return {recapRows,settings:()=>({...d,jeux:[...(d.jeux||[])]}),recapItem:()=>[idx,d.jours,[d.heure]],revise(){done=false},open,hide,reset,update,info,recap,connect:fn=>notify=fn,get visible(){return !box.hidden},get done(){return done}}
}
const brain=practiceWizard()

