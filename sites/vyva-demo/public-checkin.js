const checkinInvite=(()=>{
 const active=()=>topicsChosen.has(0)
 const names={es:'espagnol',fr:'français',de:'allemand',en:'anglais',pt:'portugais'}
 if(/^#checkin(-once)?=/.test(location.hash))history.replaceState(null,'',location.pathname+location.search)
 let sending=false
 function render(box){
  if(!active())return false
  const p=checkin.settings(),phone=contacts.phone(),language=contacts.language()
  const channel=({appel:'phone',whatsapp:'whatsapp'})[p.canal]
  const panel=document.createElement('section')
  panel.className='nextSteps publicSchedule'
  box.append(panel)
  function line(tag,copy){
   const el=document.createElement(tag);el.textContent=copy;panel.append(el);return el
  }
  if(!phone||contacts.availability()){
   line('p',contacts.availability()||'Vérifiez votre numéro de téléphone.')
   return true
  }
  if(!channel||!checkin.done||!p.jours||!p.heure||!names[language]||channel==='phone'&&!p.tentatives){
   line('p','Vérifiez votre mode de contact et votre horaire.')
   return true
  }
  const payload={phone,language,channel,days:p.jours.split(',').map(Number),time:p.heure,
   retries:channel==='phone'?p.tentatives-1:0,delay:channel==='phone'&&p.tentatives>1?p.delai:0,consent:true}
  line('h3',channel==='phone'?'Appel en '+names[language]:'Message WhatsApp en '+names[language])
  line('p',checkin.recap())
  line('p','Recevez la demande de confirmation sur WhatsApp au •••• '+phone.slice(-4)+'.')
  const message=channel==='whatsapp'
  const controls={}
  const profile=personal.forCheckin().profil||{}
  let enhanced=false
  function fields(flags){
   const input=(key,title,value='')=>{
    const label=line('label',title+' ')
    panel.insertBefore(label,action);label.style.display='block'
    const el=document.createElement(key==='style'?'select':'input')
    el.maxLength=key==="preferred_name"?40:100
    if(key==='memory'||key==='mood'){el.type='checkbox';el.checked=false}
    else if(key==='style'){
     for(const [v,t] of Object.entries({'':'Sans préférence',light:'Léger',calm:'Calme',stimulating:'Stimulant',varied:'Varié'}))
      el.add(new Option(t,v))
    }else el.value=value
    label.append(el)
    controls[key]=el
   }
   input('preferred_name','Prénom ou surnom',profile.surnom?.trim()||contacts.firstName())
   input('other_topic','Autre sujet',profile.autre||'')
   input('style','Style de conversation')
   input('avoid_topics','Sujets à éviter, séparés par des virgules')
   input('memory','Facultatif · J’accepte qu’un service d’intelligence artificielle lise ma conversation après masquage des coordonnées pour écrire de courtes notes. Je souhaite que VYVA retienne mes préférences et mes centres d’intérêt pour les prochains appels et les partage avec mes assistants VYVA. Une courte note sera conservée 60 jours maximum. Pause : PAUSE MEMORY VYVA. Pour retirer mon accord et effacer ces souvenirs, envoyez FORGET VYVA.')
   if(flags.mood===true)input('mood','Facultatif · Je souhaite que VYVA adapte le ton des appels selon mes échanges récents. Seuls une indication de ton et sa date seront conservées pendant 30 jours maximum, sans évaluation médicale. Envoyez FORGET VYVA pour retirer les deux accords.')

   enhanced=true
  }
  const action=line('button','Recevoir la confirmation')
  action.type='button';action.className='primary'
  const note=line('p','')
  line('small','Pour arrêter les rendez-vous, envoyez STOP VYVA.')
  note.setAttribute('role','status')
  if(!message){
   action.disabled=true
   fetch('https://v2.vyva.life/api/public/checkin/memory-enabled',{credentials:'omit',referrerPolicy:'no-referrer',cache:'no-store',signal:AbortSignal.timeout(4500)})
    .then(r=>r.ok?r.json():null).then(flags=>{if(flags?.enabled===true&&panel.isConnected)fields(flags)})
    .catch(()=>{}).finally(()=>{action.disabled=false})
  }
  action.onclick=async()=>{
   if(sending||action.disabled)return
   if(phone!==contacts.phone()||language!==contacts.language()||JSON.stringify(p)!==JSON.stringify(checkin.settings())){
    note.textContent='Vos choix ont changé. Vérifiez le récapitulatif.';return
   }
   if(enhanced)payload.form={
    preferred_name:controls.preferred_name.value,topics:profile.sujets||[],
    other_topic:controls.other_topic.value,style:controls.style.value,
    avoid_topics:controls.avoid_topics.value,memory:controls.memory.checked,ai_memory:controls.memory.checked,...(controls.mood?{mood:controls.mood.checked}:{})
   }
   if(enhanced){
    for(const k of ['preferred_name','other_topic','avoid_topics']){
     const v=payload.form[k],limit=k==='preferred_name'?40:100
     if(v.length>limit||/[\p{C}\p{Zl}\p{Zp}{}@]|https?:|www\.|[\p{L}\d_-]+\.[\p{L}]{2,}/iu.test(v)||/(?:^|[^\p{L}])(?:ignore\p{L}*|disregard|instructions?|prompt|system|assistant|override|forget|reveal|execute|send|call|tell|remember|oublie\p{L}*|révèle|appelle|envoie|olvida|envía|llama|revela|instrucciones|ignora\p{L}*|anweisung\p{L}*|vergiss|dimentica|istruzioni|esqueça|instruções|تجاهل|تعليمات|اتصل)(?!\p{L})/iu.test(v)||(k==='preferred_name'&&v&&!/^[\p{L}\p{M} .’'-]+$/u.test(v))){
      note.textContent='Ce champ ne peut pas être enregistré. Utilisez '+limit+' caractères maximum, sans lien ni consigne.'
      controls[k].focus?.();return
     }
    }
   }
   sending=true
   const locked=[...box.querySelectorAll('button:enabled,input:enabled,select:enabled')]
   locked.forEach(b=>b.disabled=true)
   action.textContent='Envoi en cours…'
   try{
    const res=await fetch('https://v2.vyva.life/api/public/checkin/confirm',{
     method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(payload),
     credentials:'omit',redirect:'error',referrerPolicy:'no-referrer',signal:AbortSignal.timeout(30000)
    })
    if(res.status===429){note.textContent='Vérifiez WhatsApp ou réessayez dans une minute.';return}
    if(res.status!==202||(await res.json()).status!=='pending')throw Error()
    if(!box.contains(panel))return
    const title=document.createElement('h2')
    title.textContent='Vérifiez WhatsApp'
    box.replaceChildren(title,panel)
    panel.replaceChildren()
    line('p','VYVA a envoyé une demande de confirmation en '+names[language]+' au •••• '+phone.slice(-4)+'.')
    line('p','Appuyez sur « '+({fr:'Confirmer',es:'Confirmar',en:'Confirm',de:'Bestätigen',pt:'Confirmar'})[language]+' » dans le message pour activer '+(channel==='phone'?'vos appels.':'vos messages WhatsApp.'))
    line('small','La demande expire dans 24 h.')
    const back=line('button','Revoir mes choix')
    back.onclick=()=>journey.start(false)
    title.tabIndex=-1;title.focus()
   }catch{
    note.textContent='Envoi non confirmé. Vérifiez WhatsApp avant de réessayer.'
   }finally{
    sending=false
    locked.forEach(b=>b.disabled=false)
    action.textContent='Recevoir la confirmation'
   }
  }
  return true
 }
 return {active,render,locked:()=>sending}
})()
