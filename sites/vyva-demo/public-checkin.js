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
  const message=channel==='whatsapp'
  const {profil:profile={},proche}=personal.forCheckin()
  if(!message&&proche)payload.proche={...proche,participant_first_name:contacts.firstName().slice(0,100)}
  let memory
  function addMemoryChoice(){
   const label=line('label','')
   label.className='memoryChoice'
   memory=document.createElement('input')
   memory.type='checkbox'
   memory.checked=false
   label.append(memory,'Je souhaite que mes assistants VYVA partagent et retiennent mes préférences et centres d’intérêt pendant 60 jours maximum (facultatif).')
   const info=line('details','')
   const summary=document.createElement('summary')
   summary.textContent='Gérer ma mémoire VYVA'
   info.append(summary,'Pour suspendre la mémoire, envoyez PAUSE MEMORY VYVA. Pour retirer votre accord et effacer vos souvenirs, envoyez FORGET VYVA.')
   panel.prepend(label,info)
  }
  line('p','Confirmez votre programme sur WhatsApp au •••• '+phone.slice(-4)+'.')
  const action=line('button','Recevoir la confirmation')
  action.type='button';action.className='primary'
  const note=line('p','')
  line('small','Pour arrêter les rendez-vous, envoyez STOP VYVA.')
  note.setAttribute('role','status')
  if(!message){
   action.disabled=true
   fetch('https://v2.vyva.life/api/public/checkin/memory-enabled',{credentials:'omit',referrerPolicy:'no-referrer',cache:'no-store',signal:AbortSignal.timeout(4500)})
    .then(r=>r.ok?r.json():null).then(flags=>{if(flags?.enabled===true&&panel.isConnected)addMemoryChoice()})
    .catch(()=>{}).finally(()=>{action.disabled=false})
  }
  action.onclick=async()=>{
   if(sending||action.disabled)return
   if(phone!==contacts.phone()||language!==contacts.language()||JSON.stringify(p)!==JSON.stringify(checkin.settings())){
    note.textContent='Vos choix ont changé. Vérifiez le récapitulatif.';return
   }
   if(memory)payload.form={
    preferred_name:contacts.firstName().slice(0,100),topics:profile.sujets||[],
    other_topic:(profile.autre||'').slice(0,100),style:'',
    avoid_topics:'',memory:memory.checked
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
    if(res.status===422){note.textContent='Impossible d’activer les alertes pour votre personne de confiance. Vérifiez ses coordonnées et vos choix.';return}
    if(res.status===429){note.textContent='Vérifiez WhatsApp ou réessayez dans une minute.';return}
    if(res.status!==202||(await res.json()).status!=='pending')throw Error()
    if(!box.contains(panel))return
    const title=document.createElement('h2')
    title.textContent='Vérifiez WhatsApp'
    box.replaceChildren(title,panel)
    panel.replaceChildren();panel.className='nextSteps'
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
