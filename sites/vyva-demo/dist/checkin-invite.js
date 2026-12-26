// Bind the original review screen to a single, private invitation.
const checkinInvite=(()=>{
 const match=/^#checkin-once=([a-f0-9]{64})$/.exec(location.hash)
 if(match)history.replaceState(null,'',location.pathname+location.search)
 const clock=new Intl.DateTimeFormat('sv-SE',{timeZone:'Europe/Paris',dateStyle:'short',timeStyle:'short'})
 const display=new Intl.DateTimeFormat('fr-FR',{timeZone:'Europe/Paris',dateStyle:'full',timeStyle:'short'})
 let busy=false,sent=false
 function nextTime(jours,heure){
  const now=Date.now(),first=Date.parse(clock.format(now).slice(0,10)+'T12:00Z')
  for(let i=0;i<8;i++){
   const date=new Date(first+i*86400000)
   if(!jours.split(',').includes(String(date.getUTCDay()||7)))continue
   const local=date.toISOString().slice(0,10)+' '+heure
   const times=['01','02'].map(offset=>Date.parse(local.replace(' ','T')+':00+'+offset+':00')).filter(t=>Number.isFinite(t)&&clock.format(t)===local)
   if(times.length!==1)return null
   if(times[0]>now)return times[0]
  }
 }
 function render(box){
  if(!match||!topicsChosen.has(0)||!checkin.done)return false
  const {jours,heure}=checkin.settings(),due=nextTime(jours,heure)
  const country=contacts.country(),language=contacts.language(),phone=contacts.phone()
  const lang={fr:'français',es:'espagnol'}[language]
  const panel=document.createElement('section')
  panel.className='medPermission'
  panel.innerHTML='<p></p><label><input type="checkbox"> J’accepte de recevoir une invitation WhatsApp et un seul appel après confirmation.</label><button type="button" class="primary" disabled>Recevoir l’invitation</button><p role="status"></p>'
  box.append(panel)
  const agree=panel.querySelector('input'),send=panel.querySelector('button'),status=panel.querySelector('[role=status]')
  const issue=!lang?'Choisissez le français ou l’espagnol dans vos coordonnées.':
    !['ES','FR'].includes(country)?'Ce pays n’est pas disponible pour les appels.':
    !due||due<=Date.now()+60000?'Modifiez l’heure de votre appel. Prévoyez quelques minutes pour confirmer.':
    heure<'08:00'||heure>='21:00'?'Choisissez une heure entre 8 h et 20 h 59.':''
  panel.querySelector('p').textContent=issue||'Appel amical en '+lang+' · '+display.format(due)+' (Paris). Seul cet appel sera activé.'
  if(issue){panel.querySelector('label').hidden=send.hidden=true;return true}
  agree.onchange=()=>send.disabled=busy||sent||!agree.checked
  send.onclick=async()=>{
   if(!panel.isConnected||busy||sent||!agree.checked)return
   if(due<=Date.now()+60000){status.textContent='Modifiez l’heure de votre appel.';return}
   const controls=[...box.querySelectorAll('button:not(:disabled),input:not(:disabled)')]
   busy=true;controls.forEach(b=>b.disabled=true);status.textContent='Vérification en cours…'
   try{
    const r=await fetch('https://v2.vyva.life/api/private/checkin/once',{method:'POST',headers:{'Content-Type':'application/json'},credentials:'omit',redirect:'error',referrerPolicy:'no-referrer',signal:AbortSignal.timeout(35000),body:JSON.stringify({invite:match[1],country,language,phone,jours,heure,due,consent:true})})
    if(!r.ok|| (await r.json()).status!=='awaiting_confirmation'){
     status.textContent=r.status===403?'Vérifiez votre numéro, votre horaire et la disponibilité de votre langue.':r.status===409?'Invitation déjà utilisée ou indisponible. Vérifiez WhatsApp.':'Envoi non confirmé. Vérifiez WhatsApp avant de réessayer.'
     return
    }
    sent=true
    box.innerHTML='<h2 tabindex="-1">À confirmer sur WhatsApp</h2><section class="nextSteps"><p></p><p>Sans confirmation, aucun appel ne sera passé.</p></section>'
    box.querySelector('p').textContent='Appuyez sur « '+(language==='es'?'Confirmar':'Confirmer')+' » dans le message VYVA avant votre appel du '+display.format(due)+' (Paris).'
    box.querySelector('h2').focus()
   }catch{status.textContent='Envoi non confirmé. Vérifiez WhatsApp avant de réessayer.'}
   finally{busy=false;controls.forEach(b=>b.disabled=false);agree.checked=false;send.disabled=true}
  }
  return true
 }
 return {render,active:()=>!!match&&topicsChosen.has(0),locked:()=>busy||sent}
})()

