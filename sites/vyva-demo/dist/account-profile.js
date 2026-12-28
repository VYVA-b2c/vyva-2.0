// The standalone demo never looks up an account, even after phone entry.
;(()=>{
 const app='https://v2.vyva.life'
 if(parent===window||location.hash!=='#account-activities')return
 // The signed-in frame is manual. Never relay restored details to a voice
 // provider. The existing public wizard keeps its independent voice flow.
 const policy=document.createElement('meta')
 policy.httpEquiv='Content-Security-Policy'
 policy.content="connect-src https://v2.vyva.life/api/public/ https://atrcywgzhbylcwxzgskt.supabase.co/functions/v1/vyva-demo-address; form-action 'none'; object-src 'none'"
 document.head.append(policy)
 const send=(type,extra={})=>parent.postMessage({type:'activities:'+type,...extra},app)
 const copy={
  en:['Save interests to my profile','Saving…','Interests saved','Could not save. Reopen activities.'],
  fr:['Enregistrer mes intérêts dans mon profil','Enregistrement…','Intérêts enregistrés','Échec. Rouvrez les activités.'],
  es:['Guardar intereses en mi perfil','Guardando…','Intereses guardados','No se pudo guardar. Vuelve a abrir las actividades.'],
  de:['Interessen im Profil speichern','Speichern…','Interessen gespeichert','Speichern fehlgeschlagen. Bitte Aktivitäten erneut öffnen.'],
  pt:['Guardar interesses no meu perfil','A guardar…','Interesses guardados','Não foi possível guardar. Volte a abrir as atividades.']
 }
 let saved=null,pending=null,notice=null
 function restore(){if(saved)personal.restore(saved)}
 function review(box){
  const values=personal.forCheckin().profil?.sujets
  if(!values||[...values].sort().join()===Array.from(saved||[]).sort().join())return
  const labels=copy[window.onboardingLanguage]||copy.en
  const button=document.createElement('button')
  button.className='medok';button.type='button';button.dataset.verbatim=''
  box.append(button)
  function display(i){button.textContent=labels[i];button.disabled=i!==0}
  display(pending?1:0)
  notice=display
  button.onclick=()=>{
   if(pending||!button.isConnected)return
   pending=[...values];display(1)
   send('save',{topics:pending})
   setTimeout(()=>{if(button.disabled&&pending&&notice===display)display(3)},15000)
  }
 }
 addEventListener('message',event=>{
  if(event.origin!==app||event.source!==parent)return
  const data=event.data
  if(data?.type==='activities:load'&&!window.accountProfile){
   if(data.completed)saved=data.topics
   for(const button of [document.getElementById('speak'),
    document.getElementById('welcome59')?.contentDocument?.getElementById('talk'),
    document.getElementById('activities56')?.contentDocument?.getElementById('voice')]){
    if(button){button.disabled=true;button.style.setProperty('display','none','important')}
   }
   contacts.prefill(data)
   if(Object.hasOwn(copy,data.language)){
    document.getElementById('welcome59')?.contentWindow?.showWelcome?.(data.language,false)
   }
   function confirm(activity,payload,signal){
    return new Promise((resolve,reject)=>{
     const requestId=crypto.randomUUID()
     function clear(){removeEventListener('message',receive);signal.removeEventListener('abort',expired)}
     function expired(){clear();reject(Error('Confirmation timed out'))}
     function receive(e){
      if(e.origin!==app||e.source!==parent||e.data?.type!=='activities:confirmed'||e.data.requestId!==requestId)return
      clear()
      resolve({status:e.data.status,json:async()=>({status:e.data.pending?'pending':'unknown'})})
     }
     if(signal.aborted)return expired()
     addEventListener('message',receive)
     signal.addEventListener('abort',expired,{once:true})
     send('confirm',{activity,payload,requestId})
    })
   }
   window.accountProfile={restore,review,confirm}
   send('loaded')
  }else if(data?.type==='activities:saved'&&pending){
   saved=data.topics;pending=null
   const current=personal.forCheckin().profil?.sujets||[]
   notice?.([...current].sort().join()===[...saved].sort().join()?2:0)
  }
 })
 const ready=()=>send('ready')
 if(document.readyState==='complete')ready()
 else addEventListener('load',ready,{once:true})
})()
