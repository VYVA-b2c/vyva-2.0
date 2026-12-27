const checkinInvite=(()=>{
 const wellnessLive=()=>typeof wellnessScheduling!=="undefined"&&wellnessScheduling
 const active=()=>topicsChosen.has(0)||topicsChosen.has(1)||wellnessLive()&&topicsChosen.has(5)
 const names={es:'espagnol',fr:'français',de:'allemand',en:'anglais',pt:'portugais'}
 if(/^#checkin(-once)?=/.test(location.hash))history.replaceState(null,'',location.pathname+location.search)
 let sending=false
 function render(box){
  if(!active())return false
  const timeZone=vyvaZone.id
  const hasCheck=topicsChosen.has(0),hasBrain=topicsChosen.has(1)
  const w=wellnessLive()&&topicsChosen.has(5)?wellness.settings():null
  const total=Number(hasCheck)+Number(hasBrain)+Number(!!w)
  const b=hasBrain?brain.settings():null
  const p=hasCheck?checkin.settings():(b||w),phone=contacts.phone(),language=contacts.language()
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
  if(w&&!wellness.done||!channel||(hasCheck&&!checkin.done)||(hasBrain&&!brain.done)||!p.jours||!p.heure||!names[language]||channel==='phone'&&!p.tentatives){
   line('p','Vérifiez votre mode de contact et votre horaire.')
   return true
  }
  const payload=hasCheck?{phone,language,timeZone,channel,days:p.jours.split(',').map(Number),time:p.heure,
   retries:channel==='phone'?p.tentatives-1:0,delay:channel==='phone'&&p.tentatives>1?p.delai:0,consent:true}:null
  const brainPayload=b&&{phone,language,timeZone,consent:true,firstName:contacts.firstName(),mode:({voix:'voice',ecran:'touch',duo:'dual'})[b.mode],
   games:b.jeux,days:Array.from(b.jours,Number),time:b.heure,start:b.debut,end:b.fin==='sans_fin'?null:b.fin,
   voiceLevel:Number(b.niveau_voix)||null,touchLevel:Number(b.niveau_ecran)||null,
   channel:b.canal==='appel'?'phone':'whatsapp',retries:b.canal==='appel'?Number(b.tentatives||1)-1:0,delay:b.canal==='appel'?Number(b.delai)||0:0,
   ...(b.canal==='whatsapp'&&b.mode!=='ecran'?{whatsappVoiceCall:true}:{})}
  let requested=false,wellnessSent=false
  const message=channel==='whatsapp'
  const controls={}
  const snapshot=personal.forCheckin()
  const profile=snapshot.profil||{}
  if(hasCheck&&!message&&snapshot.proche){
   payload.proche={...snapshot.proche,participant_first_name:contacts.firstName().slice(0,100)}
  }
  let enhanced=false
  function fields(flags){
   const input=(key,title,value='')=>{
    const label=line('label',title+' ')
    panel.insertBefore(label,action);label.style.display='block'
    const el=document.createElement(key==='style'?'select':'input')
    el.maxLength=key==="preferred_name"?40:100
    if(key==='memory'||key==='mood'){el.type='checkbox';el.checked=false;label.className='memoryChoice';label.style.display='flex';label.textContent=''}
    else if(key==='style'){
     for(const [v,t] of Object.entries({'':'Sans préférence',light:'Léger',calm:'Calme',stimulating:'Stimulant',varied:'Varié'}))
      el.add(new Option(t,v))
    }else el.value=value
    if(el.type==='checkbox')label.append(el,title)
    else {label.style.cssText='display:grid;gap:6px;text-align:left;width:min(100%,32rem)';el.style.cssText='display:block;width:100%;min-width:0;box-sizing:border-box;font:inherit;padding:12px;border:1px solid #bba8ce;border-radius:12px;background:white;color:#302339';label.append(el)}
    controls[key]=el
   }
   input('preferred_name','Prénom ou surnom',profile.surnom?.trim()||contacts.firstName())
   input('other_topic','Autre sujet',profile.autre||'')
   input('style','Style de conversation')
   input('avoid_topics','Sujets à éviter, séparés par des virgules')
   input('memory','Facultatif · J’accepte qu’un service d’intelligence artificielle lise ma conversation après masquage des coordonnées pour écrire de courtes notes. Je souhaite que VYVA retienne mes préférences et mes centres d’intérêt pour les prochains appels et les partage avec mes assistants VYVA. Une courte note sera conservée 60 jours maximum.')
   if(flags.mood===true)input('mood','Facultatif · Je souhaite que VYVA adapte le ton des appels selon mes échanges récents. Seuls une indication de ton et sa date seront conservées pendant 30 jours maximum, sans évaluation médicale. Envoyez FORGET VYVA pour retirer les deux accords.')

   const info=line('details','')
   panel.insertBefore(info,action)
   const summary=document.createElement('summary')
   summary.textContent='Gérer ma mémoire VYVA'
   info.append(summary,'Pour suspendre la mémoire, envoyez PAUSE MEMORY VYVA. Pour retirer votre accord et effacer vos souvenirs, envoyez FORGET VYVA.')
   enhanced=true
  }
  line('p','Confirmez votre programme sur WhatsApp au •••• '+phone.slice(-4)+'.')
  const action=line('button','Recevoir la confirmation')
  action.type='button';action.className='primary'
  const note=line('p','')
  if(total>1)line('small','Une confirmation par programme.')
  if(w)line('small','Bien-être · '+(w.canal==='appel'?'Appel automatique. ':'')+(w.mode!=='voix'?'Lien vidéo sur WhatsApp. ':'')+'Pour arrêter, envoyez STOP WELLNESS.')
  if(brainPayload?.whatsappVoiceCall)line('small','À l’heure choisie, ouvrez le message Brain Coach et touchez le bouton pour appeler sur WhatsApp.')
  if(b)line('small',(b.canal==='appel'&&b.mode!=='voix'?'Le lien des jeux sur écran arrive aussi sur WhatsApp. ':'')+'Pour arrêter Brain Coach, envoyez STOP BRAIN.')
  if(hasCheck)line('small','Pour tout arrêter, envoyez STOP VYVA.')
  note.setAttribute('role','status')
  if(hasCheck&&!message){
   action.disabled=true
   fetch('https://v2.vyva.life/api/public/checkin/memory-enabled',{credentials:'omit',referrerPolicy:'no-referrer',cache:'no-store',signal:AbortSignal.timeout(4500)})
    .then(r=>r.ok?r.json():null).then(flags=>{if(flags?.enabled===true&&panel.isConnected)fields(flags)})
    .catch(()=>{}).finally(()=>{action.disabled=false})
  }
  action.onclick=async()=>{
   if(sending||action.disabled)return
   if(timeZone!==vyvaZone.id||hasCheck&&JSON.stringify(snapshot)!==JSON.stringify(personal.forCheckin())||w&&JSON.stringify(w)!==JSON.stringify(wellness.settings())||phone!==contacts.phone()||language!==contacts.language()||hasCheck&&JSON.stringify(p)!==JSON.stringify(checkin.settings())||hasBrain&&JSON.stringify(b)!==JSON.stringify(brain.settings())){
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
    if(brainPayload&&!requested){
     const result=await fetch('https://v2.vyva.life/api/public/brain/confirm',{
      method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(brainPayload),
      credentials:'omit',redirect:'error',referrerPolicy:'no-referrer',signal:AbortSignal.timeout(30000)
     })
     if(result.status!==202||(await result.json()).status!=='pending'){
      note.textContent=result.status===400?'Vérifiez les dates et les horaires de Brain Coach.':result.status===429?'Vérifiez WhatsApp ou réessayez dans une minute.':'Brain Coach indisponible pour ce programme. Aucune séance activée.'
      return
     }
     requested=true
    }
    if(w&&!wellnessSent){
     const result=await fetch('https://v2.vyva.life/api/public/wellness/confirm',{
      method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({...w,phone,language,timeZone,consent:true}),
      credentials:'omit',redirect:'error',referrerPolicy:'no-referrer',signal:AbortSignal.timeout(30000)
     })
     if(result.status!==202||(await result.json()).status!=='pending'){
      note.textContent=(requested?'Demande Brain Coach envoyée. ':'')+(wellnessSent?'Demande bien-être envoyée. ':'')+(result.status===400?'Vérifiez votre programme bien-être.':'Confirmation bien-être indisponible. Vérifiez WhatsApp avant de réessayer.')
      return
     }
     wellnessSent=true
    }
    if(hasCheck){
    const res=await fetch('https://v2.vyva.life/api/public/checkin/confirm',{
     method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(payload),
     credentials:'omit',redirect:'error',referrerPolicy:'no-referrer',signal:AbortSignal.timeout(30000)
    })
    if(res.status===422){note.textContent=(requested?'Demande Brain Coach envoyée. ':'')+(wellnessSent?'Demande bien-être envoyée. ':'')+'Impossible d’activer les alertes. Vérifiez les coordonnées de votre proche et vos choix.';return}
    if(res.status===429){note.textContent=(requested?'Demande Brain Coach envoyée. ':'')+(wellnessSent?'Demande bien-être envoyée. ':'')+'Vérifiez WhatsApp ou réessayez dans une minute.';return}
    if(res.status!==202||(await res.json()).status!=='pending')throw Error()
    }
    if(!box.contains(panel))return
    const title=document.createElement('h2')
    title.textContent='Vérifiez WhatsApp'
    box.replaceChildren(title,panel)
    panel.replaceChildren();panel.className='nextSteps'
    line('p','VYVA a envoyé '+(total>1?total+' demandes de confirmation':'une demande de confirmation')+' en '+names[language]+' au •••• '+phone.slice(-4)+'.')
    if(w||hasBrain)line('p',total>1?'Confirmez chaque programme séparément dans WhatsApp.':w?'Confirmez le message pour activer vos séances bien-être.':'Confirmez dans le message pour activer Brain Coach.')
    else line('p','Appuyez sur « '+({fr:'Confirmer',es:'Confirmar',en:'Confirm',de:'Bestätigen',pt:'Confirmar'})[language]+' » dans le message pour activer '+(channel==='phone'?'vos appels.':'vos messages WhatsApp.'))
    if(topicsChosen.has(5)){if(!w)line('p','Les séances bien-être ne sont pas programmées automatiquement.');practice.links(panel)}
    line('small','La demande expire dans 24 h.')
    const back=line('button','Revoir mes choix')
    back.onclick=()=>journey.start(false)
    title.tabIndex=-1;title.focus()
   }catch{
    note.textContent=(requested?'Demande Brain Coach envoyée. ':'')+(wellnessSent?'Demande bien-être envoyée. ':'')+'Envoi non confirmé. Vérifiez WhatsApp avant de réessayer.'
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
