const demoSave=(()=>{
 const match=/^#checkin=([a-f0-9]{64})$/.exec(location.hash)
 if(match)history.replaceState(null,'',location.pathname+location.search)
 let busy=false,saved=null
 return (box,next=box.querySelector('.nextSteps'))=>{
  if(!match||!checkin.done||!topicsChosen.has(0))return
  if(!next){next=document.createElement('section');next.className='nextSteps';box.append(next)}
  const heading=box.querySelector('h2')
  heading.textContent='Enregistrer mes préférences'
  next.hidden=true
  const panel=document.createElement('section')
  panel.className='medPermission'
  panel.innerHTML='<label><input type="checkbox"> J’accepte d’enregistrer mes horaires et ma langue préférée (7 jours maximum).</label><button type="button" class="primary" disabled>Enregistrer mes préférences</button><p role="status">Vos appels resteront en pause.</p>'
  box.append(panel)
  const input=panel.querySelector('input'),button=panel.querySelector('button'),status=panel.querySelector('p')
  function done(){
   if(!panel.isConnected)return
   heading.textContent='Vos préférences sont enregistrées'
   panel.remove()
   next.hidden=false
   next.innerHTML='<span aria-hidden="true">✓</span><h3>Appels en pause</h3><p>Votre horaire et votre langue sont enregistrés. Aucun message WhatsApp n’a été envoyé.</p><p>Si vous recevez une invitation de VYVA sur WhatsApp, confirmez-la pour activer vos appels.</p>'
   heading.tabIndex=-1
   heading.focus()
  }
  const values=()=>{
   const {jours,heure}=checkin.settings()
   return {phone:contacts.phone(),jours,heure,language:contacts.language()}
  }
  const matches=()=>saved!==null && JSON.stringify(values())===saved
  if(matches())return done()
  input.onchange=()=>button.disabled=!input.checked||busy
  button.onclick=async()=>{
   if(!panel.isConnected||busy||matches()||!input.checked)return
   const selection=values()
   busy=input.disabled=button.disabled=true
   try{
    const r=await fetch('https://console.vyva.life/api/v1/demo/checkin',{method:'POST',headers:{'Content-Type':'application/json'},credentials:'omit',redirect:'error',referrerPolicy:'no-referrer',signal:AbortSignal.timeout(12000),body:JSON.stringify({invite:match[1],consent:true,...selection})})
    const data=r.ok?await r.json():null
    if(r.status===403){status.textContent='Vérifiez votre numéro dans « Revoir mes choix » et utilisez votre lien privé en cours de validité.';return}
    if(data?.status!=='paused'||data.outbound!==false)throw Error()
    saved=JSON.stringify(selection)
    if(matches())done()
    else status.textContent='Vos choix ont changé. Vérifiez vos préférences.'
   }catch{status.textContent='Enregistrement non confirmé. Vérifiez votre connexion et réessayez. Aucun appel activé.'}
   finally{busy=false;input.disabled=false;input.checked=false;button.disabled=true}
  }
 }
})()
