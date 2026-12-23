const checkinInvite=(()=>{
 const active=()=>topicsChosen.has(0)
 const names={es:'espagnol',fr:'français',de:'allemand',en:'anglais',pt:'portugais'}
 if(/^#checkin(-once)?=/.test(location.hash))history.replaceState(null,'',location.pathname+location.search)
 function render(box,enhanced=false){
  if(!active())return false
  const message=checkin.message(),p=checkin.settings(),phone=contacts.phone(),lang=contacts.language()
  const panel=document.createElement('section')
  panel.className='nextSteps publicSchedule'
  box.append(panel)
  function line(tag,copy){
   const el=document.createElement(tag);el.textContent=copy;panel.append(el);return el
  }
  if(!phone||contacts.availability()){
   line('h3','Rendez-vous indisponibles pour ce numéro')
   line('p','Les rendez-vous programmés sont disponibles pour les numéros espagnols (+34). Aucun appel n’a été activé.')
   return true
  }
  if(!checkin.done||!p.jours||!p.heure||!p.canal||!message&&!p.tentatives||!names[lang]){
   line('h3','Vérifiez votre horaire')
   line('p','Choisissez vos jours et votre heure (Paris).')
   return true
  }
  const copy={"es":["Confirmo llamadas automáticas semanales en español","lun mar mié jue vie sáb dom","Reintentos sin respuesta","Sin reintentos"],"fr":["Je confirme les appels automatiques hebdomadaires en français","lun mar mer jeu ven sam dim","Rappels sans réponse","Sans rappel"],"en":["I confirm weekly automated calls in English","Mon Tue Wed Thu Fri Sat Sun","Retries if unanswered","No retries"],"de":["Ich bestätige wöchentliche automatische Anrufe auf Deutsch","Mo Di Mi Do Fr Sa So","Wiederholungen bei Nichterreichen","Keine Wiederholungen"],"pt":["Confirmo chamadas automáticas semanais em português","seg ter qua qui sex sáb dom","Novas tentativas se não atender","Sem novas tentativas"]}
  const words=copy[lang],days=p.jours.split(',').map(d=>words[1].split(' ')[d-1]).join(', ')
  const wa={"fr":["Je confirme les messages WhatsApp hebdomadaires en français","Appel uniquement sur demande"],"es":["Confirmo mensajes semanales de WhatsApp en español","Llamada solo a petición"],"de":["Ich bestätige wöchentliche WhatsApp-Nachrichten auf Deutsch","Anruf nur auf Wunsch"],"en":["I confirm weekly WhatsApp messages in English","Call only on request"],"pt":["Confirmo mensagens semanais de WhatsApp em português","Chamada apenas a pedido"]}
  const base=message?['VYVA · '+wa[lang][0],days+' · '+p.heure+' · Paris',wa[lang][1]].join('\n'):['VYVA · '+words[0],days+' · '+p.heure+' · Paris',p.tentatives>1?words[2]+': '+(p.tentatives-1)+' x '+p.delai+' min':words[3]].join('\n')
  line('h3',(message?'Mes messages WhatsApp en ':'Mes appels en ')+names[lang])
  line('p',checkin.recap())
  line('p','Envoyez le message préparé depuis votre WhatsApp •••• '+phone.slice(-4)+' pour confirmer. Attendez la confirmation de VYVA.')
  if(!message&&!enhanced){
   fetch('https://v2.vyva.life/api/public/checkin/memory-enabled',{credentials:'omit',referrerPolicy:'no-referrer',cache:'no-store'})
    .then(r=>r.ok?r.json():null).then(flags=>{
     if(flags?.enabled===true&&panel.isConnected&&phone===contacts.phone()&&!checkin.message()){
      panel.remove()
      render(box,true)
     }
    }).catch(()=>{})
  }
  const profile=enhanced?personal.forCheckin().profil||{}:{}
  const controls={}
  if(enhanced){
   const input=(key,title,value='')=>{
    const label=line('label',title+' ')
    label.style.display='block'
    const el=document.createElement(key==='style'?'select':'input')
    el.maxLength=100
    if(key==='memory'){el.type='checkbox';el.checked=false}
    else if(key==='style'){
     for(const [v,t] of Object.entries({'':'Sans préférence',light:'Léger',calm:'Calme',stimulating:'Stimulant',varied:'Varié'}))
      el.add(new Option(t,v))
    }else el.value=value.slice(0,100)
    label.append(el)
    controls[key]=el
   }
   input('preferred_name','Prénom ou surnom',profile.surnom?.trim().split(/\s+/)[0]||contacts.firstName())
   input('other_topic','Autre sujet',profile.autre||'')
   input('style','Style de conversation')
   input('avoid_topics','Sujets à éviter, séparés par des virgules')
   input('memory','Facultatif · Je souhaite que VYVA retienne mes préférences et mes centres d’intérêt pour les prochains appels et les partage avec mes assistants VYVA. Une courte note sera conservée 60 jours maximum. Pause : PAUSE MEMORY VYVA. Pour retirer mon accord et effacer ces souvenirs, envoyez FORGET VYVA.')
   line('small','Ces choix figurent dans votre message WhatsApp. Évitez les informations sensibles. Seuls les thèmes reconnus seront utilisés.')
  }
  const action=line('a','Confirmer sur WhatsApp ↗')
  action.className='primary'
  action.target='_blank';action.rel='noopener noreferrer';action.referrerPolicy='no-referrer'
  line('small',message?'Pour arrêter les messages, envoyez STOP VYVA.':'Pour arrêter les appels, envoyez STOP VYVA. Seuls les appels amicaux seront activés.')
  let generation=0
  async function prepare(){
   const version=++generation
   action.removeAttribute('href')
   const body=enhanced?base+'\nVYVA2 '+JSON.stringify({
    preferred_name:controls.preferred_name.value,topics:profile.sujets||[],
    other_topic:controls.other_topic.value,style:controls.style.value,
    avoid_topics:controls.avoid_topics.value,memory:controls.memory.checked
   }):base
   const bytes=new TextEncoder().encode(phone+'|'+body)
   const digest=await crypto.subtle.digest('SHA-256',bytes)
   const tag=Array.from(new Uint8Array(digest).slice(0,8),n=>n.toString(16).padStart(2,'0')).join('')
   if(version!==generation)return
   action.href='https://wa.me/34856634176?text='+encodeURIComponent(body+'\n#'+tag)
  }
  for(const field of Object.values(controls))field.addEventListener('input',()=>prepare().catch(()=>{}))
  prepare().catch(()=>{action.textContent='WhatsApp indisponible. Réessayez depuis votre navigateur.'})
  return true
 }
 return {active,render:box=>render(box),locked:()=>false}
})()

