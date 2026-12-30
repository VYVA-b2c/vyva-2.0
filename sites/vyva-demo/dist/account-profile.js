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
 const medCopy={
  en:['Your subscription covers up to six WhatsApp reminders per day. Confirming replaces your current schedule. Send STOP MED to stop.','Request confirmation','Check WhatsApp and tap Confirm to activate your reminders.','Request unconfirmed. Check WhatsApp before trying again.'],
  fr:['Votre abonnement inclut jusqu’à six rappels WhatsApp par jour. La confirmation remplace vos horaires actuels. Envoyez STOP MED pour arrêter.','Demander une confirmation','Sur WhatsApp, appuyez sur Confirmer pour activer vos rappels.','Demande non confirmée. Vérifiez WhatsApp avant de réessayer.'],
  es:['Tu suscripción incluye hasta seis recordatorios diarios por WhatsApp. Al confirmar sustituyes tu horario actual. Envía STOP MED para parar.','Solicitar confirmación','Pulsa Confirmar en WhatsApp para activar tus recordatorios.','Solicitud sin confirmar. Revisa WhatsApp antes de intentarlo de nuevo.'],
  de:['Ihr Abo enthält bis zu sechs WhatsApp-Erinnerungen pro Tag. Mit der Bestätigung ersetzen Sie Ihren Zeitplan. Zum Beenden STOP MED senden.','Bestätigung anfordern','Tippen Sie in WhatsApp auf Bestätigen, um Erinnerungen zu aktivieren.','Anfrage unbestätigt. Prüfen Sie vor einem erneuten Versuch WhatsApp.'],
  pt:['A sua subscrição inclui até seis lembretes diários pelo WhatsApp. A confirmação substitui o horário atual. Envie STOP MED para parar.','Pedir confirmação','Toque em Confirmar no WhatsApp para ativar os lembretes.','Pedido não confirmado. Verifique o WhatsApp antes de tentar novamente.']
 }
 let medRequest
 function reviewMed(box,lastFour){
  if(!lastFour||!topicsChosen.has(2)||!med.done)return
  const language=contacts.language(), words=medCopy[language]
  if(!words)return
  const plan=med.schedule(),timeZone=vyvaZone.id
  const info=document.createElement('p'),action=document.createElement('button'),status=document.createElement('p')
  info.textContent='Med Manager · •••• '+lastFour+' · '+words[0]
  action.type='button';action.className='medok';action.textContent=words[1]
  status.setAttribute('role','status')
  box.append(info,action,status)
  action.onclick=()=>{
   if(medRequest||action.disabled||!action.isConnected)return
   if(!topicsChosen.has(2)||!med.done||JSON.stringify(med.schedule())!==JSON.stringify(plan)||
      contacts.language()!==language||vyvaZone.id!==timeZone){status.textContent=words[3];return}
   const requestId=crypto.randomUUID()
   action.disabled=true
   medRequest={requestId,finish:result=>{
    medRequest=null
    action.disabled=result==='pending'
    status.textContent=result==='pending'?words[2]:result==='cancelled'?'':words[3]
   }}
   send('med',{requestId,...plan,timeZone,language})
  }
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
   const lastFour=/^\d{4}$/.test(data.medLastFour)?data.medLastFour:''
   function logEvent(entry){
    return new Promise(resolve=>{
     const requestId=crypto.randomUUID()
     const timeout=setTimeout(()=>finish('error'),30000)
     function finish(result){clearTimeout(timeout);removeEventListener('message',receive);resolve(result)}
     function receive(e){
       if(e.origin===app&&e.source===parent&&e.data?.type==='activities:logResult'&&e.data.requestId===requestId)finish(e.data.result)
     }
     addEventListener('message',receive)
     send('log',{...entry,requestId})
    })
   }
   window.accountProfile={...(data.medLog===true?{logEvent}:{}),restore,review,confirm,medicineCountry:['ES','FR'].includes(data.medicineCountry)?data.medicineCountry:'',paidMed:!!lastFour,reviewMed:box=>reviewMed(box,lastFour)}
   send('loaded')
  }else if(data?.type==='activities:medResult'&&medRequest&&data.requestId===medRequest.requestId){
   medRequest.finish(data.result)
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

