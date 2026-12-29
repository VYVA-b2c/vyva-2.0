;(()=>{
const panel=$('#dialogue'),talk=$('#talk'),mute=$('#mute'),state=$('#micState'),guide=$('#guide'),question=$('#question'),summary=$('#understood'),manual=$('#manual')
const languages=['fr','en','es','de','pt']
let locale='fr'
const table=[["On le fait ensemble ?", "Shall we do this together?", "¿Lo hacemos juntos?", "Wollen wir das gemeinsam machen?", "Vamos fazer isto em conjunto?"], ["ElevenLabs traite votre voix et conserve la transcription un jour. L’audio n’est pas enregistré. Vous pouvez saisir vos coordonnées au clavier. Gardez les exemples de santé fictifs.", "ElevenLabs processes your voice and keeps the transcript for one day. Audio is not recorded. You can type your contact details. Use fictional health examples only.", "ElevenLabs procesa su voz y conserva la transcripción durante un día. El audio no se graba. Puede escribir sus datos de contacto. Use solo ejemplos de salud ficticios.", "ElevenLabs verarbeitet Ihre Stimme und speichert das Transkript einen Tag lang. Der Ton wird nicht aufgezeichnet. Sie können Ihre Kontaktdaten eintippen. Verwenden Sie nur erfundene Gesundheitsbeispiele.", "A ElevenLabs processa a sua voz e guarda a transcrição durante um dia. O áudio não é gravado. Pode escrever os seus dados de contacto. Use apenas exemplos de saúde fictícios."], ["Parler à VYVA", "Speak to VYVA", "Hablar con VYVA", "Mit VYVA sprechen", "Falar com a VYVA"], ["Retour au formulaire", "Back to the form", "Volver al formulario", "Zurück zum Formular", "Voltar ao formulário"], ["Micro coupé.", "Microphone off.", "Micrófono apagado.", "Mikrofon aus.", "Microfone desligado."], ["Le mode vocal est indisponible ici. Ouvrez la page dans votre navigateur ou utilisez le formulaire.", "Voice mode is unavailable here. Open this page in your browser or use the form.", "El modo de voz no está disponible aquí. Abra esta página en su navegador o use el formulario.", "Der Sprachmodus ist hier nicht verfügbar. Öffnen Sie die Seite im Browser oder nutzen Sie das Formular.", "O modo de voz não está disponível aqui. Abra a página no navegador ou use o formulário."], ["Saisir mon numéro au clavier", "Type my number", "Escribir mi número", "Nummer eingeben", "Escrever o meu número"], ["Terminer et revoir mes choix", "Finish and review my choices", "Terminar y revisar mis opciones", "Beenden und Auswahl prüfen", "Terminar e rever as minhas escolhas"], ["Actualiser la page", "Refresh the page", "Actualizar la página", "Seite neu laden", "Atualizar a página"], ["« Terminer » pour continuer au clavier.", "Select “Finish” to continue typing.", "Pulse «Terminar» para continuar con el teclado.", "Wählen Sie „Beenden“, um mit der Tastatur fortzufahren.", "Selecione «Terminar» para continuar com o teclado."], ["Le formulaire vocal a changé. Actualisez la page pour continuer.", "The voice form has changed. Refresh the page to continue.", "El formulario de voz ha cambiado. Actualice la página para continuar.", "Das Sprachformular wurde geändert. Laden Sie die Seite neu.", "O formulário de voz mudou. Atualize a página para continuar."], ["À bientôt !", "See you soon!", "¡Hasta pronto!", "Bis bald!", "Até breve!"], ["Recommencer", "Start again", "Empezar de nuevo", "Neu starten", "Recomeçar"], ["Réessayer", "Try again", "Volver a intentar", "Erneut versuchen", "Tentar novamente"], ["Micro coupé", "Microphone muted", "Micrófono silenciado", "Mikrofon stumm", "Microfone silenciado"], ["VYVA vous parle…", "VYVA is speaking…", "VYVA está hablando…", "VYVA spricht…", "A VYVA está a falar…"], ["Je vous écoute…", "I’m listening…", "Le escucho…", "Ich höre Ihnen zu…", "Estou a ouvir…"], ["Réactiver le micro", "Unmute microphone", "Activar micrófono", "Mikrofon einschalten", "Ativar o microfone"], ["Couper le micro", "Mute microphone", "Silenciar micrófono", "Mikrofon stummschalten", "Silenciar o microfone"], ["Terminer et reprendre le formulaire", "Finish and return to the form", "Terminar y volver al formulario", "Beenden und zum Formular zurückkehren", "Terminar e voltar ao formulário"], ["Terminer", "Finish", "Terminar", "Beenden", "Terminar"], ["Connexion à VYVA…", "Connecting to VYVA…", "Conectando con VYVA…", "Verbindung mit VYVA wird hergestellt…", "A ligar à VYVA…"], ["Autorisez le micro si votre navigateur vous le demande.", "Allow microphone access if your browser asks.", "Permita el acceso al micrófono si se lo pide el navegador.", "Erlauben Sie den Mikrofonzugriff, wenn Ihr Browser danach fragt.", "Permita o acesso ao microfone se o navegador pedir."], ["Connexion impossible. Vérifiez le micro et votre connexion, ou utilisez le formulaire.", "Unable to connect. Check your microphone and connection or use the form.", "No se pudo conectar. Compruebe el micrófono y la conexión o use el formulario.", "Verbindung fehlgeschlagen. Prüfen Sie Mikrofon und Verbindung oder nutzen Sie das Formular.", "Não foi possível ligar. Verifique o microfone e a ligação ou use o formulário."], ["Micro refusé. Autorisez le micro ou utilisez le formulaire.", "Microphone access denied. Allow access or use the form.", "Acceso al micrófono denegado. Permita el acceso o use el formulario.", "Mikrofonzugriff verweigert. Erlauben Sie den Zugriff oder nutzen Sie das Formular.", "Acesso ao microfone recusado. Permita o acesso ou use o formulário."], ["Conversation interrompue. Micro coupé.", "Conversation interrupted. Microphone off.", "Conversación interrumpida. Micrófono apagado.", "Gespräch unterbrochen. Mikrofon aus.", "Conversa interrompida. Microfone desligado."], ["Vos choix", "Your choices", "Sus elecciones", "Ihre Auswahl", "As suas escolhas"], ["Décider pendant l’appel", "Decide during the call", "Decidir durante la llamada", "Im Gespräch entscheiden", "Decidir durante a chamada"], ["Téléphone", "Phone", "Teléfono", "Telefon", "Telefone"], ["Le matin, entre 9 h et 12 h", "Morning, 9 am to noon", "Por la mañana, de 9 a 12", "Vormittags, 9 bis 12 Uhr", "De manhã, das 9 às 12"], ["En début d’après-midi, entre 14 h et 16 h", "Early afternoon, 2 to 4 pm", "Por la tarde, de 14 a 16", "Nachmittags, 14 bis 16 Uhr", "À tarde, das 14 às 16"], ["En fin de journée, entre 16 h et 18 h", "Late afternoon, 4 to 6 pm", "Por la tarde, de 16 a 18", "Spätnachmittags, 16 bis 18 Uhr", "Ao fim da tarde, das 16 às 18"], ["VYVA ne remplace pas les services d’urgence.", "VYVA does not replace emergency services.", "VYVA no sustituye a los servicios de emergencia.", "VYVA ersetzt keinen Notdienst.", "A VYVA não substitui os serviços de emergência."], ["Agrandir le texte", "Increase text size", "Aumentar el texto", "Schrift vergrößern", "Aumentar o texto"], ["Réduire le texte", "Decrease text size", "Reducir el texto", "Schrift verkleinern", "Reduzir o texto"], ["Micro", "Mic", "Micro", "Mikro", "Micro"], ["Bonjour, c’est VYVA !", "Hello, it’s VYVA!", "¡Hola, soy VYVA!", "Hallo, hier ist VYVA!", "Olá, sou a VYVA!"]]
const instructions=["Parlez en français. Présentez-vous comme VYVA. Traduisez les résultats des outils sans changer leurs codes. Proposez aussi le bien-être (tai-chi, yoga sur chaise, respiration). Pour cette activité, l’écran lit les réponses. Invitez à dire ou toucher un choix puis à dire « continuer ». Suivez la question affichée. Ne promettez ni appel ni message. Demain et choix à confirmer", "Speak English. Introduce yourself as VYVA. Translate tool results into English and keep tool codes unchanged. Also offer Wellness Coach for tai chi, chair yoga and breathing. For Wellness the screen reads answers. Invite the user to say or tap a choice, then say “continue”. Follow the current question. Never promise a booking, call or message. Tomorrow and choices to confirm", "Hable en español. Preséntese como VYVA. Traduzca las respuestas de las herramientas sin cambiar sus códigos. Ofrezca también bienestar (taichí, yoga en silla y respiración). En bienestar la pantalla interpreta las respuestas. Invite a decir o tocar una opción y luego decir «continuar». Siga la pregunta actual. No prometa reservas, llamadas ni mensajes. Mañana y opciones por confirmar", "Sprechen Sie Deutsch. Stellen Sie sich als VYVA vor. Übersetzen Sie Werkzeugantworten, ohne die Codes zu ändern. Bieten Sie auch Tai-Chi, Stuhlyoga und Atemübungen an. Hier erfasst der Bildschirm die Antworten. Bitten Sie darum, eine Auswahl zu nennen oder anzutippen und dann „weiter“ zu sagen. Folgen Sie der aktuellen Frage. Versprechen Sie keine Buchung, keinen Anruf und keine Nachricht. Morgen und zu bestätigende Auswahl", "Fale em português de Portugal. Apresente-se como VYVA. Traduza as respostas das ferramentas sem alterar os códigos. Ofereça também bem-estar (tai chi, ioga na cadeira e respiração). No bem-estar, o ecrã interpreta as respostas. Convide a dizer ou tocar numa opção e depois dizer «continuar». Siga a pergunta atual. Não prometa marcações, chamadas nem mensagens. Amanhã e escolhas a confirmar"]
const rules=["Pour les prises de nouvelles uniquement, demandez téléphone ou WhatsApp, puis jours et heure locale. WhatsApp permet de demander un appel ponctuel avec « Appelez-moi ». Passez à la confirmation sans rappels ni proche. Pour le téléphone, demandez les rappels, leur délai si nécessaire, puis la personne de confiance. Demandez ensemble quand et comment la prévenir. Respectez les délais affichés. Proposez le profil facultatif (centres d’intérêt) uniquement si les prises de nouvelles sont sélectionnées. Uniquement à l’étape des coordonnées, demandez le prénom facultatif et le numéro une seule fois. Attendez la validation du numéro avant de parler du pays. Le récapitulatif indique le canal. Invitez à demander la confirmation sur l’écran puis à confirmer sur WhatsApp dans la langue de service choisie. Seule cette confirmation active le programme correspondant.", "For Companion only, ask phone or WhatsApp, then days and local time. On WhatsApp, Call me requests a one-off call. Go to confirmation without retries or trusted contact. For phone, ask about retries, interval if needed, then trusted contact. Ask when and how to notify them together. Follow the timing shown. Offer the optional interests profile only if Companion is selected. Ask once for optional name and phone number at the contact step only. Wait for number validation before discussing country. Review the channel. Ask the user to request confirmation on screen, then confirm on WhatsApp in their chosen service language. Only that confirmation activates the corresponding schedule.", "Solo para el acompañamiento, pregunte si prefiere teléfono o WhatsApp, luego días y hora local. En WhatsApp, «Llámeme» solicita una sola llamada. Pase a confirmar sin reintentos ni contacto de confianza. Por teléfono pregunte por reintentos, intervalo si procede y persona de confianza. Pregunte a la vez cuándo y cómo avisarla. Respete los plazos indicados. Ofrezca el perfil opcional de intereses solo si se seleccionó el acompañamiento. Pida una vez el nombre opcional y el número solo en la etapa de contacto. Espere la validación del número antes de hablar del país. Revise el canal. Invite a solicitar la confirmación en pantalla y confirmar en WhatsApp en el idioma de servicio elegido. Solo esa confirmación activa el programa correspondiente.", "Nur für die Begleitung fragen Sie nach Telefon oder WhatsApp, dann nach Tagen und Ortszeit. Bei WhatsApp fordert „Anrufen“ einen einmaligen Anruf an. Gehen Sie ohne Wiederholungen und Vertrauensperson zur Bestätigung. Beim Telefon fragen Sie nach Wiederholungen, gegebenenfalls Abstand und Vertrauensperson. Fragen Sie gemeinsam, wann und wie sie benachrichtigt werden soll. Beachten Sie die angezeigten Fristen. Nur bei ausgewählter Begleitung das freiwillige Interessenprofil anbieten. Erst bei den Kontaktdaten einmal nach optionalem Namen und Telefonnummer fragen. Vor Länderhinweisen die Nummer prüfen lassen. Den Kanal überprüfen. Bitten Sie darum, die Bestätigung am Bildschirm anzufordern und per WhatsApp in der gewählten Servicesprache zu bestätigen. Erst diese Bestätigung aktiviert den jeweiligen Zeitplan.", "Apenas para o acompanhamento, pergunte se prefere telefone ou WhatsApp, depois os dias e a hora local. No WhatsApp, «Ligue-me» pede uma única chamada. Passe à confirmação sem novas tentativas nem contacto de confiança. Por telefone pergunte pelas tentativas, intervalo se necessário e pessoa de confiança. Pergunte em conjunto quando e como avisá-la. Respeite os prazos indicados. Ofereça o perfil opcional de interesses apenas se o acompanhamento estiver selecionado. Peça o nome facultativo e o número uma única vez na etapa de contacto. Aguarde a validação do número antes de falar do país. Reveja o canal. Convide a pedir confirmação no ecrã e a confirmar no WhatsApp no idioma de serviço escolhido. Só essa confirmação ativa o programa correspondente."]
function tr(key){return table.find(row=>row[0]===key)?.[languages.indexOf(locale)]??key}
function localDate(d){return new Date(d+'T12:00:00Z').toLocaleDateString(locale==='pt'?'pt-PT':locale,{dateStyle:'full',timeZone:'UTC'})}
function localCommand(s){
 const key=s.toLowerCase().trim().replace(/[.!?]+$/,'')
 const commands={'continue':'continuer',continuar:'continuer',weiter:'continuer',siguiente:'suivant',seguinte:'suivant',next:'suivant',back:'retour',atrás:'retour',voltar:'retour',zurück:'retour',phone:'appel','by phone':'appel',teléfono:'appel','por teléfono':'appel',anruf:'appel',telefon:'appel',telefone:'appel','por telefone':'appel',voice:'voix',voz:'voix',sprache:'voix',screen:'écran',pantalla:'écran',bildschirm:'écran',ecrã:'écran',seated:'assis',sentado:'assis',sitzend:'assis','wellness coach':'bien être',bienestar:'bien être','bem-estar':'bien être'}
 return Object.hasOwn(commands,key)?commands[key]:s
}
const welcome=$('.welcome'),initial=welcome.innerHTML,footer=$('footer'),base=footer.textContent
function labels(){
 const size=$('#size')
 size.title=tr(size.getAttribute('aria-pressed')==='true'?'Réduire le texte':'Agrandir le texte')
 size.setAttribute('aria-label',size.title)
}
function localize(active){
 const save=locale
 if(!active)locale='fr'
 panel.lang=locale
 retry.textContent=tr('Actualiser la page')
 mute.lastChild.textContent=tr('Micro')
 mute.title=tr('Couper le micro');mute.setAttribute('aria-label',mute.title)
 labels()
 if(active&&locale!=='fr')welcome.textContent=tr('Bonjour, c’est VYVA !')
 else welcome.innerHTML=initial
 footer.textContent=active?tr('VYVA ne remplace pas les services d’urgence.'):base
 locale=save
}
$('#size').addEventListener('click',()=>{if(!panel.hidden)labels()})
const codes=['discussion','memoire','medicaments','sante','concierge','bien_etre','indecis']
let session=null,seq=0,running=false,muted=false,confirmed=false,timeout,mode='listen'
window.addEventListener('zonechange',()=>{if(session)session.sendContextualUpdate(vyvaZone.label()+' ('+vyvaZone.id+')')})
function dayOf(input){
 const v=String(input).trim().toLowerCase().replaceAll('è','e').replaceAll(' ','-')
 if(v==='demain')return tomorrow()
 if(v==='apres-demain')return tomorrow(2)
 if(/^\d{4}-\d{2}-\d{2}$/.test(v)&&v>=tomorrow()&&v<=tomorrow(365)){
  const d=new Date(v+'T12:00:00Z')
  return isFinite(d)&&d.toISOString().startsWith(v)?v:null
 }
 for(let n=1;n<8;n++)if(nice(tomorrow(n)).split(' ')[0]===v)return tomorrow(n)
}
let pendingPhone=false
function confirmChoices({activites,jour,horaire}={}){
 const chosen=new Set(String(activites).toLowerCase().split(',').map(a=>codes.indexOf(a.trim())))
 if(chosen.has(5)||wellness.visible)return wellness.visible?wellness.info():journey.voiceUpdate(5,{activites})
 if(chosen.has(4)||concierge.visible)return 'Utilisez concierge_bouygues pour la conciergerie.'
 if(chosen.has(3)||health.visible)return 'Utilisez assistant_sante_bouygues pour la santé.'
 if(chosen.has(1)||brain.visible)return 'Utilisez brain_coach_bouygues pour ces jeux.'
 if(chosen.has(0)||checkin.visible)return 'Utilisez appels_bouygues pour les appels de convivialité.'
 if(chosen.has(2)||med.visible)return 'Utilisez med_manager_bouygues pour les rappels. Aucun créneau général pour ce module.'
 const when=dayOf(jour),time=slots[['matin','apres-midi','fin'].indexOf(horaire)]
 if(chosen.has(-1)||chosen.has(topics.length)&&chosen.size>1)return 'Précisez les activités ou choisissez indecis seul.'
 if(!when||!time)return 'Précisez un jour futur et une plage horaire valide.'
 topicsChosen=chosen;date=when;slot=time;editing=false
 if(!contacts.normalize(phone)){
  page=3;pendingPhone=true;manual.textContent=tr('Saisir mon numéro au clavier')
  return 'Coordonnées à compléter avec coordonnees_bouygues. Quel est votre numéro de téléphone ?'
 }
 pendingPhone=false;page=4;confirmed=true
 summary.textContent=tr('Vos choix')+'\n'+[...chosen].map(i=>topics[i]?.[1]||tr('Décider pendant l’appel')).join(' · ')+'\n'+localDate(date)+'\n'+tr(slot)+' ('+vyvaZone.id+')\n'+tr('Téléphone')+' · '+phone
 manual.textContent=tr('Terminer et revoir mes choix')
 return 'Choix affichés. Aucun rappel programmé.'
}
let waitTimer
const retry=document.createElement('button')
retry.id='recoverVoice';retry.hidden=true;retry.textContent=''
state.after(retry)
retry.onclick=()=>{
 const link=new URL(location.href)
 link.searchParams.set('v',Date.now().toString())
 location.replace(link.href)
}
function clearWait(){clearTimeout(waitTimer);retry.hidden=true}
function waiting(id){
 clearWait()
 waitTimer=setTimeout(()=>{
  if(seq!==id||!running||muted)return
  state.textContent=tr('« Terminer » pour continuer au clavier.')
 },10000)
}
function mismatch(){
 stop(tr('Le formulaire vocal a changé. Actualisez la page pour continuer.'))
 retry.hidden=false
}
function stop(message){
 clearWait()
 ++seq;clearTimeout(timeout);running=false
 const old=session;session=null
 if(old)Promise.resolve(old.endSession()).catch(()=>{})
 const ended=message==='Conversation terminée. Aucun rappel programmé.'
 panel.dataset.mode=ended?'ended':'paused'
 mute.hidden=true;$('#vtools').prepend(mute);manual.hidden=false;manual.textContent=tr('Retour au formulaire');panel.classList.remove('inCall');talk.removeAttribute('title')
 guide.textContent=''
 question.textContent=ended?tr('À bientôt !'):''
 state.textContent=ended?'':message
 talk.textContent=ended?tr('Recommencer'):tr('Réessayer')

}
function indicator(){
 panel.dataset.mode=muted?'pause':mode
 state.textContent=muted?tr('Micro coupé'):mode==='speak'?tr('VYVA vous parle…'):tr('Je vous écoute…')
 mute.title=muted?tr('Réactiver le micro'):tr('Couper le micro')
 mute.setAttribute('aria-label',mute.title)
 mute.setAttribute('aria-pressed',String(muted))
}
async function start(){
 clearWait()
 if(typeof concierge==='undefined'||typeof health==='undefined'||typeof brain==='undefined'||typeof med==='undefined'||typeof checkin==='undefined'){mismatch();return}
 const id=++seq
 panel.dataset.mode='connecting';running=true;muted=false;mode='listen'
 manual.hidden=true;panel.classList.add('inCall');talk.title=tr('Terminer et reprendre le formulaire')
 talk.textContent=tr('Terminer')
 state.textContent=tr('Connexion à VYVA…')
 question.textContent=''
 guide.textContent=tr('Autorisez le micro si votre navigateur vous le demande.')

 const failure=tr('Connexion impossible. Vérifiez le micro et votre connexion, ou utilisez le formulaire.')
 timeout=setTimeout(()=>{if(id===seq)stop(failure)},35000)
 try{
  const c=await window.VyvaVoice.startSession({
   agentId:'agent_4501maak7fydfk0stny6kwbsgzfg',connectionType:'websocket',overrides:{agent:{language:locale}},
   clientTools:{profil_partage_bouygues:p=>{
    if(id!==seq)return 'Session terminée'
    waiting(id)
    return journey.profileAction(p)
   },parcours_bouygues:p=>id===seq?journey.control(p):'Session terminée',profil_fictif_bouygues:p=>{
    if(id!==seq)return 'Session terminée'
    waiting(id)
    return health.profile(p)
   },coordonnees_bouygues:p=>{
    if(id!==seq)return 'Session terminée'
    waiting(id)
    if(pendingPhone&&![concierge,wellness,brain,health,checkin,med].some(m=>m.visible)){
     const n=contacts.normalize(String(p.telephone||''))
     if(!n)return 'Veuillez préciser le numéro, indicatif compris.'
     phone=n
     return confirmChoices({activites:'indecis',jour:date,horaire:['matin','apres-midi','fin'][slots.indexOf(slot)]})
    }
    return contacts.update(p)
   },appels_bouygues:p=>{
    if(id!==seq)return 'Session terminée'
    waiting(id);summary.textContent='';confirmed=false

    return journey.voiceUpdate(0,p)
   },brain_coach_bouygues:p=>{
    if(id!==seq)return 'Session terminée'
    waiting(id);summary.textContent='';confirmed=false

    return journey.voiceUpdate(1,p)
   },bien_etre_bouygues:p=>id===seq?journey.voiceUpdate(5,p):'Session terminée',med_manager_bouygues:p=>{
    if(id!==seq)return 'Session terminée'
    waiting(id);summary.textContent='';confirmed=false

    return journey.voiceUpdate(2,p)
   },assistant_sante_bouygues:p=>{
    if(id!==seq)return 'Session terminée'
    waiting(id);summary.textContent='';confirmed=false

    return journey.voiceUpdate(3,p)
   },concierge_bouygues:p=>{
    if(id!==seq)return 'Session terminée'
    waiting(id);summary.textContent='';confirmed=false

    return journey.voiceUpdate(4,p)
   },afficher_choix_bouygues:data=>id===seq?confirmChoices(data):'Session terminée'},
   onUnhandledClientToolCall:()=>{if(id===seq)mismatch()},
   onModeChange:({mode:m})=>{if(id===seq){if(m==='speaking')clearWait();mode=m==='speaking'?'speak':'listen';indicator()}},
   onMessage:({source,message})=>{if(id!==seq||!message)return;if(source==='user'){waiting(id);const hint=wellnessHeard(localCommand(message));if(hint){session?.sendContextualUpdate(hint)}else checkin.heard(localCommand(message))}else if(source==='ai'){clearWait();guide.textContent=message;indicator()}},
   onDisconnect:d=>{if(id===seq)stop(d?.reason==='error'?failure:'Conversation terminée. Aucun rappel programmé.')},
   onError:err=>{if(id!==seq)return;if(/client tool|not defined on client/i.test(String(err)))mismatch();else stop(failure)}
  })
  if(seq!==id){await c.endSession();return}
  clearTimeout(timeout);session=c;$('.tools').append(mute);mute.hidden=false;indicator()
  if(guide.textContent===tr('Autorisez le micro si votre navigateur vous le demande.'))guide.textContent=''
  const inform=message=>{if(id===seq&&session)session.sendContextualUpdate(instructions[languages.indexOf(locale)].split('.')[0]+'. '+message)}
  journey.connect(inform)
  for(const m of [med,checkin,brain,wellness,concierge,health])m.connect(message=>{if(!m.done)inform(message)})
  const prior=[...topicsChosen].map(i=>codes[i]).filter(Boolean).join(',')
  const ix=languages.indexOf(locale)
  c.sendContextualUpdate(vyvaZone.label()+' ('+vyvaZone.id+'). '+instructions[ix]+' · '+localDate(tomorrow())+' '+JSON.stringify({activites:prior,jour:date,horaire:tr(slot)})+'. '+rules[ix])
  if([...topicsChosen].some(i=>i<topics.length))inform(journey.start(true))
 }catch(e){if(id===seq)stop(e?.name==='NotAllowedError'?tr('Micro refusé. Autorisez le micro ou utilisez le formulaire.'):failure)}
}
$('#speak').onclick=()=>{
 locale=languages.includes(window.onboardingLanguage)?window.onboardingLanguage:'fr';localize(true)
 pendingPhone=false;remember();dismissDetails();confirmed=false;summary.textContent=''
 $('main').classList.add('speaking');panel.hidden=false;$('#speak').setAttribute('aria-expanded','true')
 panel.dataset.mode='ready';$('#step').textContent='';$('progress').hidden=true
 question.textContent=tr('On le fait ensemble ?')
 guide.textContent=tr('ElevenLabs traite votre voix et conserve la transcription un jour. L’audio n’est pas enregistré. Vous pouvez saisir vos coordonnées au clavier. Gardez les exemples de santé fictifs.')
 const ok=window.VyvaVoice&&navigator.mediaDevices?.getUserMedia
 state.textContent=ok?tr('Micro coupé.'):tr('Le mode vocal est indisponible ici. Ouvrez la page dans votre navigateur ou utilisez le formulaire.')
 talk.hidden=!ok;talk.textContent=tr('Parler à VYVA');manual.textContent=tr('Retour au formulaire')
 question.focus();window.scrollTo(0,0)
}
talk.onclick=()=>running?returnToForm():start()
mute.onclick=()=>{if(session){muted=!muted;session.setMicMuted(muted);indicator()}}
manual.onclick=returnToForm
function returnToForm(){
 localize(false)
 stop(tr('Micro coupé.'));panel.hidden=true;guide.textContent='';summary.textContent=''
 $('#speak').setAttribute('aria-expanded','false');$('progress').hidden=page===0
 $('main').classList.remove('speaking')
 if(journey.visible||[checkin,med,brain,wellness,health,concierge].some(m=>m.visible)){journey.start(false);return}
 show()
}
function interrupt(){if(running)stop(tr('Conversation interrompue. Micro coupé.'))}
document.addEventListener('visibilitychange',()=>{if(document.hidden)interrupt()})
window.addEventListener('pagehide',interrupt)
document.addEventListener('keydown',e=>{if(e.key==='Escape')interrupt()})
})()
