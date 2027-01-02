const checkinInvite=(()=>{
 function confirmActivity(activity,options){
  if(location.hash!=='#account-activities')return fetch('https://v2.vyva.life/api/public/'+activity+'/confirm',options)
  if(!window.accountProfile?.confirm)throw Error('Missing account')
  return window.accountProfile.confirm(activity,JSON.parse(options.body),options.signal)
 }
 // Older embedded browsers can support fetch cancellation without AbortSignal.timeout.
 async function confirmMed(options,readPending){
  const controller=new AbortController()
  const timer=setTimeout(()=>controller.abort(),30000)
  try {
   const res=await confirmActivity('med',{...options,signal:controller.signal})
   const pending=await readPending(res,'med')
   return {status:res.status,pending}
  } finally {clearTimeout(timer)}
 }
 const wellnessLive=()=>typeof wellnessScheduling!=="undefined"&&wellnessScheduling
 const medSelected=()=>location.hash!=='#account-activities'&&topicsChosen.has(2)
 const active=()=>medSelected()||topicsChosen.has(0)||topicsChosen.has(1)||wellnessLive()&&topicsChosen.has(5)
 const names={es:'espagnol',fr:'français',de:'allemand',en:'anglais',pt:'portugais'}
 if(/^#checkin(-once)?=/.test(location.hash))history.replaceState(null,'',location.pathname+location.search)
 const medText={
  en:['Confirming replaces your reminder schedule. STOP MED stops reminders.',
   'I want Med Manager reminders on WhatsApp.','Request confirmation','Check WhatsApp','Med Manager is awaiting confirmation. Tap Confirm within 24 hours to start or update reminders, or Cancel to keep your current settings.','Confirm each activity separately.','Review my choices','Other activities'],
  fr:['La confirmation remplace vos horaires. STOP MED arrête les rappels.',
   'Je souhaite recevoir mes rappels Med Manager sur WhatsApp.','Recevoir la confirmation','Vérifiez WhatsApp','Med Manager attend votre confirmation. Appuyez sur Confirmer sous 24 h pour activer ou modifier vos rappels, ou sur Annuler pour conserver vos réglages.','Confirmez chaque activité séparément.','Revoir mes choix','Autres activités'],
  es:['Al confirmar sustituyes tu horario. STOP MED detiene los recordatorios.',
   'Quiero recibir recordatorios de Med Manager por WhatsApp.','Solicitar confirmación','Revisa WhatsApp','Med Manager espera tu confirmación. Pulsa Confirmar en 24 horas para activar o cambiar tus recordatorios, o Cancelar para conservar tu configuración.','Confirma cada actividad por separado.','Revisar mis opciones','Otras actividades'],
  de:['Mit der Bestätigung ersetzen Sie Ihren Zeitplan. STOP MED beendet die Erinnerungen.',
   'Ich möchte Med Manager-Erinnerungen per WhatsApp erhalten.','Bestätigung anfordern','WhatsApp prüfen','Die Bestätigung für Med Manager steht aus. Tippen Sie innerhalb von 24 Stunden auf Bestätigen, um Erinnerungen zu starten oder zu ändern, oder auf Abbrechen, um Ihre Einstellungen zu behalten.','Bestätigen Sie jede Aktivität einzeln.','Auswahl prüfen','Andere Aktivitäten'],
  pt:['A confirmação substitui o horário. STOP MED interrompe os lembretes.',
   'Quero receber lembretes do Med Manager pelo WhatsApp.','Pedir confirmação','Verifique o WhatsApp','O Med Manager aguarda confirmação. Toque em Confirmar em 24 horas para ativar ou alterar os lembretes ou em Cancelar para manter as definições.','Confirme cada atividade separadamente.','Rever escolhas','Outras atividades']
 }
 const medHelp={
  en:['Nothing sent. Tick the reminder box, then request confirmation.','Nothing sent. Your choices changed. Review the summary again.','Nothing sent. Edit the medicine and check its start date.','Connection interrupted. Check WhatsApp before trying again.'],
  es:['No se ha enviado nada. Marca la casilla de recordatorios y solicita la confirmación.','No se ha enviado nada. Tus opciones han cambiado. Revisa el resumen.','No se ha enviado nada. Edita el medicamento y revisa la fecha de inicio.','Se interrumpió la conexión. Revisa WhatsApp antes de volver a intentarlo.'],
  fr:['Aucun envoi. Cochez la case des rappels puis demandez la confirmation.','Aucun envoi. Vos choix ont changé. Vérifiez le récapitulatif.','Aucun envoi. Modifiez le médicament et vérifiez la date de début.','Connexion interrompue. Vérifiez WhatsApp avant de réessayer.'],
  de:['Nichts gesendet. Aktivieren Sie die Erinnerungen und fordern Sie die Bestätigung an.','Nichts gesendet. Ihre Angaben haben sich geändert. Prüfen Sie die Übersicht.','Nichts gesendet. Bearbeiten Sie das Medikament und prüfen Sie das Startdatum.','Verbindung unterbrochen. Prüfen Sie WhatsApp vor einem neuen Versuch.'],
  pt:['Nada enviado. Marque a caixa dos lembretes e peça a confirmação.','Nada enviado. As suas escolhas mudaram. Reveja o resumo.','Nada enviado. Edite o medicamento e verifique a data de início.','Ligação interrompida. Verifique o WhatsApp antes de tentar novamente.']
 }
 const medStatus={
  en:['One more step before we send your request. Tick the box and request confirmation below.','Check your mobile number, dates and reminder times.','Request declined. If you stopped reminders, send START MED in your VYVA WhatsApp chat, then request confirmation again. Otherwise, check your trial and reminder settings.','Please wait a minute before trying again.','Delivery unconfirmed. Check WhatsApp before trying again.','Requesting confirmation…'],
  fr:['Nouveau programme à confirmer. Cochez la case et demandez la confirmation ci-dessous.','Vérifiez votre mobile, les dates et les horaires.','Demande refusée. Si vous avez arrêté les rappels, envoyez START MED à VYVA sur WhatsApp, puis redemandez la confirmation. Sinon, vérifiez votre essai et vos rappels.','Attendez une minute avant de réessayer.','Envoi non confirmé. Vérifiez WhatsApp avant de réessayer.','Demande en cours…'],
  es:['Nuevo horario pendiente. Marca la casilla y solicita la confirmación abajo.','Revisa el móvil, las fechas y las horas.','Solicitud rechazada. Si desactivaste los recordatorios, envía START MED a VYVA por WhatsApp y vuelve a solicitar la confirmación. Si no, revisa tu prueba y tus recordatorios.','Espera un minuto antes de volver a intentarlo.','Envío sin confirmar. Revisa WhatsApp antes de reintentar.','Solicitando confirmación…'],
  de:['Neuer Zeitplan noch nicht bestätigt. Kästchen ankreuzen und unten die Bestätigung anfordern.','Prüfen Sie Mobilnummer, Datum und Uhrzeiten.','Anfrage abgelehnt. Falls Sie Erinnerungen gestoppt haben, senden Sie START MED per WhatsApp an VYVA und fordern Sie die Bestätigung erneut an. Prüfen Sie sonst den Testzeitraum und die Erinnerungen.','Bitte warten Sie eine Minute vor dem nächsten Versuch.','Versand unbestätigt. Prüfen Sie zuerst WhatsApp.','Bestätigung wird angefordert…'],
  pt:['Novo horário por confirmar. Marque a caixa e peça a confirmação abaixo.','Verifique o telemóvel, as datas e as horas.','Pedido recusado. Se desativou os lembretes, envie START MED à VYVA pelo WhatsApp e volte a pedir a confirmação. Caso contrário, verifique o período de teste e os lembretes.','Aguarde um minuto antes de tentar novamente.','Envio por confirmar. Verifique o WhatsApp antes de tentar novamente.','A pedir confirmação…']
 }
 let sending=false
 function render(box){
  if(!active())return false
  const timeZone=vyvaZone.id
  const hasCheck=topicsChosen.has(0),hasBrain=topicsChosen.has(1)
  const w=wellnessLive()&&topicsChosen.has(5)?wellness.settings():null
  const hasMed=medSelected(), reminder=hasMed&&med.done?med.schedule():null
  const total=Number(hasMed)+Number(hasCheck)+Number(hasBrain)+Number(!!w)
  const b=hasBrain?brain.settings():null
  const p=hasCheck?checkin.settings():(b||w),phone=contacts.phone(),language=contacts.language()
  // The interface language can differ from the preferred language for reminders.
  const screenLanguage=document.documentElement.lang.split('-')[0]
  const ui=Object.hasOwn(names,screenLanguage)?screenLanguage:
   Object.hasOwn(names,window.onboardingLanguage)?window.onboardingLanguage:language
  const words=hasMed?medText[ui]:null
  const status=medStatus[ui]
  if(hasMed&&!words)return true
  const channel=({appel:'phone',whatsapp:'whatsapp'})[p?.canal]||(!p&&hasMed?'whatsapp':null)
  const panel=document.createElement('section')
  panel.className='nextSteps publicSchedule'
  box.append(panel)
  function line(tag,copy){
   const el=document.createElement(tag);el.textContent=copy;panel.append(el);return el
  }
  if(location.hash!=='#account-activities'){
   if(hasMed)line('p',words[0]).dataset.verbatim=''
   if(hasMed&&total>1)line('strong',words[7]).dataset.verbatim=''
   if([...topicsChosen].some(id=>![0,1,2,5].includes(id)))return true
  }
  if(!phone||contacts.availability()){
   line('p',contacts.availability()||'Vérifiez votre numéro de téléphone.')
   return true
  }
  if(hasMed&&!reminder||w&&!wellness.done||!channel||(hasCheck&&!checkin.done)||(hasBrain&&!brain.done)||p&&(!p.jours||!p.heure)||!names[language]||channel==='phone'&&!p.tentatives){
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
  let medSent=false,requested=false,wellnessSent=false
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
    const el=document.createElement('input')
    el.maxLength=key==="preferred_name"?40:100
    if(key==='memory'||key==='mood'){el.type='checkbox';el.checked=false;label.className='memoryChoice';label.style.display='flex';label.textContent=''}
    else el.value=value
    if(el.type==='checkbox')label.append(el,title)
    else {label.style.cssText='display:grid;gap:6px;text-align:left;width:min(100%,32rem)';el.style.cssText='display:block;width:100%;min-width:0;box-sizing:border-box;font:inherit;padding:12px;border:1px solid #bba8ce;border-radius:12px;background:white;color:#302339';label.append(el)}
    controls[key]=el
   }
   input('preferred_name','Prénom ou surnom',profile.surnom?.trim()||contacts.firstName())
   input('memory','Facultatif · J’accepte qu’un service d’intelligence artificielle lise ma conversation après masquage des coordonnées pour écrire de courtes notes. Je souhaite que VYVA retienne mes préférences et mes centres d’intérêt pour les prochains appels et les partage avec mes assistants VYVA. Une courte note sera conservée 60 jours maximum.')
   if(flags.mood===true)input('mood','Facultatif · Je souhaite que VYVA adapte le ton des appels selon mes échanges récents. Seuls une indication de ton et sa date seront conservées pendant 30 jours maximum, sans évaluation médicale. Envoyez FORGET VYVA pour retirer les deux accords.')

   const info=line('details','')
   panel.insertBefore(info,action)
   const summary=document.createElement('summary')
   summary.textContent='Gérer ma mémoire VYVA'
   info.append(summary,'Pour suspendre la mémoire, envoyez PAUSE MEMORY VYVA. Pour retirer votre accord et effacer vos souvenirs, envoyez FORGET VYVA.')
   enhanced=true
  }
  const linkCodes=new Map()
  async function readPending(response,service){
   if(response.status!==202)return false
   const result=await response.json()
   if(result.status!=='pending')return false
   if(typeof result.linkCode==='string'&&/^[a-zA-Z0-9_-]{24}$/.test(result.linkCode))linkCodes.set(service,result.linkCode)
   return true
  }
  function showLinks(){
   if(!linkCodes.size)return
   const labels={
    en:['Link to my account','After WhatsApp confirmation, use this private code within 30 minutes. Do not share it.','Companion'],
    fr:['Associer à mon compte','Après confirmation WhatsApp, utilisez ce code privé sous 30 minutes. Ne le partagez pas.','Compagnon'],
    es:['Vincular a mi cuenta','Tras confirmar en WhatsApp, usa el código privado en 30 minutos. No lo compartas.','Compañía'],
    de:['Mit meinem Konto verknüpfen','Nach WhatsApp-Bestätigung privaten Code innerhalb von 30 Minuten verwenden. Nicht weitergeben.','Begleitung'],
    pt:['Associar à minha conta','Após confirmar no WhatsApp, use o código privado em 30 minutos. Não o partilhe.','Companhia']
   }
   const [label,help,companion]=labels[language]||labels.en
   const details=line('details','')
   details.dataset.verbatim=''
   const summary=document.createElement('summary')
   summary.textContent=label
   details.append(summary,help)
   for(const [service,code] of linkCodes){
    const row=document.createElement('p'),value=document.createElement('code')
    value.textContent=code;value.style.userSelect='all';value.style.overflowWrap='anywhere'
    row.append(({med:'Med Manager',brain:'Brain Coach',wellness:'Wellness Coach',checkin:companion})[service]+' ',value)
    details.append(row)
   }
   const a=document.createElement('a')
   a.href='https://v2.vyva.life/settings/activities';a.target='_blank';a.rel='noopener noreferrer'
   a.textContent=label;details.append(a)
  }
  let consent,trialOffers,step
  const firstName=contacts.firstName()
  const frenchWellness=w&&phone.startsWith('+33')
  const validFirstName=typeof firstName==='string'&&/^[\p{L}][\p{L}\p{M}’'-]{0,39}$/u.test(firstName)
  if(hasMed){
   step=line('p',status[0])
   step.dataset.verbatim=''
   step.style.fontWeight='bold'
   const label=line('label','')
   label.dataset.verbatim=''
   consent=document.createElement('input')
   consent.type='checkbox'
   label.append(consent,' '+words[1]+' · •••• '+phone.slice(-4))
  }else{
   const target=line('div','')
   target.dataset.verbatim=''
   target.className='confirmDestination'
   const caption=document.createElement('div')
   caption.textContent='WhatsApp'
   const number=document.createElement('strong')
   number.textContent='•••• '+phone.slice(-4)
   target.append(caption,number)
  }
  if(!hasMed&&location.hash!=="#account-activities"&&validFirstName){
    const opt=line('label','');opt.className='memoryChoice trialConsent'
    opt.dataset.verbatim=''
    trialOffers=document.createElement('input')
    trialOffers.type='checkbox'
    opt.append(trialOffers,' '+({
      en:'Optional · Send me two personalised WhatsApp messages about trial expiry and VYVA plans.',
      fr:'Facultatif · Je souhaite recevoir deux messages WhatsApp personnalisés sur la fin de mon essai et les abonnements VYVA.',
      es:'Opcional · Quiero dos mensajes personalizados por WhatsApp sobre el fin de mi prueba y los planes de VYVA.',
      de:'Optional · Ich möchte zwei persönliche WhatsApp-Nachrichten zum Testende und zu VYVA-Abos.',
      pt:'Opcional · Quero duas mensagens personalizadas no WhatsApp sobre o fim do período experimental e os planos VYVA.'
    })[ui])
   }
  const offers=()=>trialOffers?.checked?{trialOfferName:firstName}:{}
  const action=line('button',words?.[2]||'Recevoir la confirmation')
  action.type='button';action.className='primary'
  if(hasMed)action.dataset.verbatim=''
  const note=line('p','')
  if(total>1)line('small','Une confirmation par programme.')
  if(w)line('small','Bien-être · '+(w.canal==='appel'?'Appel automatique. ':'')+(w.mode!=='voix'?'Lien vidéo sur WhatsApp. ':'')+'Pour arrêter, envoyez STOP WELLNESS.')
  if(brainPayload?.whatsappVoiceCall)line('small','À l’heure choisie, ouvrez le message Brain Coach et touchez le bouton pour appeler sur WhatsApp.')
  if(b)line('small',(b.canal==='appel'&&b.mode!=='voix'?'Le lien des jeux sur écran arrive aussi sur WhatsApp. ':'')+'Pour arrêter Brain Coach, envoyez STOP BRAIN.')
  if(hasCheck)line('small','Pour tout arrêter, envoyez STOP VYVA.')
  if(!hasMed&&location.hash!=='#account-activities'){
   const [title,close]={
    en:['Trial details & updates','Done'],fr:['Essai et notifications','Terminé'],
    es:['Prueba y avisos','Listo'],de:['Testphase und Hinweise','Fertig'],
    pt:['Período experimental e avisos','Concluído']
   }[ui]
   const link=line('button',title)
   link.type='button';link.className='trialLink';link.dataset.verbatim=''
   link.setAttribute('aria-haspopup','dialog')
   const info=line('dialog','')
   info.className='trialInfo';info.dataset.verbatim=''
   info.setAttribute('aria-label',title)
   const add=(tag,text)=>{
    const node=document.createElement(tag);node.textContent=text;info.append(node);return node
   }
   add('h2',title)
   add('p',{"en": "One free 7-day VYVA trial per number starts with your first WhatsApp confirmation. Adding a service does not restart it. All eligible services share the same end date. No automatic charge.", "fr": "Un seul essai gratuit VYVA de 7 jours par numéro dès la première confirmation WhatsApp. Ajouter un service ne prolonge pas l’essai. Tous les services éligibles ont la même date de fin. Aucun débit automatique.", "es": "Una sola prueba gratuita de VYVA de 7 días por número desde la primera confirmación por WhatsApp. Añadir servicios no reinicia la prueba. Todos los servicios incluidos terminan el mismo día. Sin cobro automático.", "de": "Eine kostenlose VYVA-Testphase von 7 Tagen pro Nummer ab der ersten WhatsApp-Bestätigung. Weitere Dienste starten sie nicht neu. Alle enthaltenen Dienste enden am selben Tag. Keine automatische Abbuchung.", "pt": "Um único período experimental gratuito da VYVA de 7 dias por número a partir da primeira confirmação no WhatsApp. Adicionar serviços não reinicia o período. Todos os serviços incluídos terminam no mesmo dia. Sem cobrança automática."}[ui])
   if(!hasMed||total>1)add('p',{"en": "10 voice minutes (up to 5 per call) and 50 outgoing WhatsApp messages, excluding confirmations and Med Manager reminders.", "fr": "10 minutes d’appel (5 par appel) et 50 messages WhatsApp sortants, hors confirmations et rappels Med Manager.", "es": "10 minutos de llamadas (5 por llamada) y 50 mensajes de WhatsApp, sin contar confirmaciones ni recordatorios de Med Manager.", "de": "10 Gesprächsminuten (5 pro Anruf) und 50 WhatsApp-Nachrichten ohne Bestätigungen und Med Manager-Erinnerungen.", "pt": "10 minutos de chamadas (5 por chamada) e 50 mensagens WhatsApp, sem contar confirmações e lembretes do Med Manager."}[ui])
   if(hasMed)add('p',{"fr": "Med Manager comprend jusqu’à 28 rappels, 4 par jour.", "en": "Med Manager includes up to 28 reminders, 4 per day.", "es": "Med Manager incluye hasta 28 recordatorios, 4 al día.", "de": "Med Manager umfasst bis zu 28 Erinnerungen, 4 pro Tag.", "pt": "O Med Manager inclui até 28 lembretes, 4 por dia."}[ui])
   if(trialOffers){
    info.append(trialOffers.parentElement)
    trialOffers.onchange=()=>{
     link.textContent=title+(trialOffers.checked?' ✓':'')
    }
   }
   const dismiss=add('button',close)
   dismiss.type='button';dismiss.className='trialDone'
   dismiss.onclick=()=>info.close()
   link.onclick=()=>info.showModal()
  }
  note.setAttribute('role','status')
  // An isolated review cannot send confirmations or store a schedule.
  if(document.querySelector('meta[http-equiv="Content-Security-Policy"]')?.content.includes("connect-src 'none'")){
   action.disabled=true
   note.dataset.verbatim=''
   note.textContent=({
    en:'Private preview only. No WhatsApp message will be sent or schedule saved.',
    fr:'Aperçu privé. Aucun message WhatsApp ne sera envoyé et aucun programme ne sera enregistré.',
    es:'Vista previa privada. No se enviará ningún mensaje de WhatsApp ni se guardará el horario.',
    de:'Private Vorschau. Es wird keine WhatsApp-Nachricht gesendet und kein Zeitplan gespeichert.',
    pt:'Pré-visualização privada. Não será enviada nenhuma mensagem pelo WhatsApp nem será guardado o horário.'
   })[ui]
   action.before(note)
   return true
  }
  if(hasCheck&&!message){
   action.disabled=true
   fetch('https://v2.vyva.life/api/public/checkin/memory-enabled',{credentials:'omit',referrerPolicy:'no-referrer',cache:'no-store',signal:AbortSignal.timeout(4500)})
    .then(r=>r.ok?r.json():null).then(flags=>{if(flags?.enabled===true&&panel.isConnected)fields(flags)})
    .catch(()=>{}).finally(()=>{action.disabled=false})
  }
  function explain(index){
   note.textContent=medHelp[ui][index]
   note.scrollIntoView({block:'nearest'})
  }
  if(hasMed)note.dataset.verbatim=''
  action.onclick=async()=>{
   if(sending||action.disabled)return
   if(hasMed&&!consent.checked){consent.focus();explain(0);return}
   if((trialOffers?.checked||frenchWellness)&&contacts.firstName()!==firstName||hasMed!==medSelected()||hasMed&&(!med.done||JSON.stringify(reminder)!==JSON.stringify(med.schedule()))||timeZone!==vyvaZone.id||hasCheck&&JSON.stringify(snapshot)!==JSON.stringify(personal.forCheckin())||w&&JSON.stringify(w)!==JSON.stringify(wellness.settings())||phone!==contacts.phone()||language!==contacts.language()||hasCheck&&JSON.stringify(p)!==JSON.stringify(checkin.settings())||hasBrain&&JSON.stringify(b)!==JSON.stringify(brain.settings())){
    if(hasMed&&total===1){explain(1);return}
    note.textContent='Vos choix ont changé. Vérifiez le récapitulatif.';return
   }
   if(hasMed&&!medSent&&total===1&&Array.isArray(reminder.medicines)){
    const today=vyvaZone.day(new Date())
    if(reminder.medicines.some(row=>row.start&&row.start<today)){explain(2);return}
   }
   if(enhanced)payload.form={
    preferred_name:controls.preferred_name.value,topics:profile.sujets||[],
    // The existing confirmation API requires all three keys, even when unset.
    other_topic:'',style:'',avoid_topics:'',
    memory:controls.memory.checked,ai_memory:controls.memory.checked,...(controls.mood?{mood:controls.mood.checked}:{})
   }
   if(enhanced){
    const v=payload.form.preferred_name,limit=40
    if(v.length>limit||/[\p{C}\p{Zl}\p{Zp}{}@]|https?:|www\.|[\p{L}\d_-]+\.[\p{L}]{2,}/iu.test(v)||/(?:^|[^\p{L}])(?:ignore\p{L}*|disregard|instructions?|prompt|system|assistant|override|forget|reveal|execute|send|call|tell|remember|oublie\p{L}*|révèle|appelle|envoie|olvida|envía|llama|revela|instrucciones|ignora\p{L}*|anweisung\p{L}*|vergiss|dimentica|istruzioni|esqueça|instruções|تجاهل|تعليمات|اتصل)(?!\p{L})/iu.test(v)||(v&&!/^[\p{L}\p{M} .’'-]+$/u.test(v))){
     note.textContent='Ce champ ne peut pas être enregistré. Utilisez '+limit+' caractères maximum, sans lien ni consigne.'
     controls.preferred_name.focus?.();return
    }
   }
   sending=true
   const locked=[...box.querySelectorAll('button:enabled,input:enabled,select:enabled')]
   locked.forEach(b=>b.disabled=true)
   note.textContent=''
   action.textContent=hasMed?status[5]:'Envoi en cours…'
   try{
    if(brainPayload&&!requested){
     const result=await confirmActivity('brain',{
      method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({...brainPayload,...offers()}),
      credentials:'omit',redirect:'error',referrerPolicy:'no-referrer',signal:AbortSignal.timeout(30000)
     })
     if(!await readPending(result,'brain')){
      note.textContent=result.status===400?'Vérifiez les dates et les horaires de Brain Coach.':result.status===429?'Vérifiez WhatsApp ou réessayez dans une minute.':'Brain Coach indisponible pour ce programme. Aucune séance activée.'
      return
     }
     requested=true
    }
    if(w&&!wellnessSent){
     const result=await confirmActivity('wellness',{
      method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({...w,...offers(),phone,language,timeZone,consent:true,
       ...(frenchWellness&&validFirstName?{firstName}:{})}),
      credentials:'omit',redirect:'error',referrerPolicy:'no-referrer',signal:AbortSignal.timeout(30000)
     })
     if(!await readPending(result,'wellness')){
      note.textContent=(requested?'Demande Brain Coach envoyée. ':'')+(wellnessSent?'Demande bien-être envoyée. ':'')+(result.status===400?'Vérifiez votre programme bien-être.':'Confirmation bien-être indisponible. Vérifiez WhatsApp avant de réessayer.')
      return
     }
     wellnessSent=true
    }
    if(hasMed&&!medSent){
     const result=await confirmMed({
      method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({...reminder,phone,language,timeZone,consent:true,...(trialOffers?.checked?{firstName,trialOffers:true}:{})}),
      credentials:'omit',redirect:'error',referrerPolicy:'no-referrer'
     },readPending)
     if(!result.pending){
      note.textContent=status[({400:1,409:2,429:3})[result.status]||4]
      note.scrollIntoView({block:'nearest'})
      return
     }
     medSent=true;step.remove()
     line('small',words[4])
    }
    if(hasCheck){
    const res=await confirmActivity('checkin',{
     method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({...payload,...offers()}),
     credentials:'omit',redirect:'error',referrerPolicy:'no-referrer',signal:AbortSignal.timeout(30000)
    })
    if(res.status===422){note.textContent=(requested?'Demande Brain Coach envoyée. ':'')+(wellnessSent?'Demande bien-être envoyée. ':'')+'Impossible d’activer les alertes. Vérifiez les coordonnées de votre proche et vos choix.';return}
    if(res.status===429){note.textContent=(requested?'Demande Brain Coach envoyée. ':'')+(wellnessSent?'Demande bien-être envoyée. ':'')+'Vérifiez WhatsApp ou réessayez dans une minute.';return}
    if(!await readPending(res,'checkin'))throw Error()
    }
    if(!box.contains(panel))return
    const title=document.createElement('h2')
    title.textContent=words?.[3]||'Vérifiez WhatsApp'
    box.replaceChildren(title,panel)
    panel.replaceChildren();panel.className='nextSteps'
    if(hasMed){
     line('p',words[4])
     line('small',words[0])
     if(total>1)line('p',words[5])
    }else{
    line('p','VYVA a envoyé '+(total>1?total+' demandes de confirmation':'une demande de confirmation')+' en '+names[language]+' au •••• '+phone.slice(-4)+'.')
    if(w||hasBrain||total>1)line('p',total>1?'Confirmez chaque programme séparément dans WhatsApp.':w?'Confirmez le message pour activer vos séances bien-être.':'Confirmez dans le message pour activer Brain Coach.')
    else line('p','Appuyez sur « '+({fr:'Confirmer',es:'Confirmar',en:'Confirm',de:'Bestätigen',pt:'Confirmar'})[language]+' » dans le message pour activer '+(channel==='phone'?'vos appels.':'vos messages WhatsApp.'))
    }
    if(topicsChosen.has(5)){if(!w)line('p','Les séances bien-être ne sont pas programmées automatiquement.');practice.links(panel)}
    if(!hasMed)line('small','La demande expire dans 24 h.')
    showLinks()
    const back=line('button',words?.[6]||'Revoir mes choix')
    back.onclick=()=>journey.start(false)
    title.tabIndex=-1;title.focus()
   }catch(error){
    if(hasMed&&!medSent&&total===1){
     if(error?.name==='AbortError'||error?.name==='TypeError'){explain(3);return}
     note.textContent=status[4];note.scrollIntoView({block:'nearest'});return
    }
    note.textContent=(requested?'Demande Brain Coach envoyée. ':'')+(wellnessSent?'Demande bien-être envoyée. ':'')+'Envoi non confirmé. Vérifiez WhatsApp avant de réessayer.'
   }finally{
    sending=false
    locked.forEach(b=>b.disabled=false)
    action.textContent=words?.[2]||'Recevoir la confirmation'
   }
  }
  return true
 }
 return {active,render,locked:()=>sending}
})()
