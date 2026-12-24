;(()=>{
const panel=$('#dialogue'),talk=$('#talk'),mute=$('#mute'),state=$('#micState'),guide=$('#guide'),question=$('#question'),summary=$('#understood'),manual=$('#manual')
const codes=['discussion','memoire','medicaments','sante','concierge','bien_etre','conseil','indecis']
let session=null,seq=0,running=false,muted=false,confirmed=false,timeout,mode='listen'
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
 if(chosen.has(6)||advisor.visible)return advisor.visible?advisor.info():journey.voiceUpdate(6,{activites})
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
  page=3;pendingPhone=true;manual.textContent='Saisir mon numéro au clavier'
  return 'Coordonnées à compléter avec coordonnees_bouygues. Quel est votre numéro de téléphone ?'
 }
 pendingPhone=false;page=4;confirmed=true
 summary.textContent='Vos choixnstration\n'+[...chosen].map(i=>topics[i]?.[1]||'Décider pendant l’appel').join(' · ')+'\n'+nice(date)+'\n'+slot+' (Paris)\nTéléphone · '+phone
 manual.textContent='Terminer et revoir mes choix'
 return 'Choix affichés. Aucun rappel programmé.'
}
let waitTimer
const retry=document.createElement('button')
retry.id='recoverVoice';retry.hidden=true;retry.textContent='Actualiser la page'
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
  state.textContent='« Terminer » pour continuer au clavier.'
 },10000)
}
function mismatch(){
 stop('Le formulaire vocal a changé. Actualisez la page pour continuer.')
 retry.hidden=false
}
function stop(message){
 clearWait()
 ++seq;clearTimeout(timeout);running=false
 const old=session;session=null
 if(old)Promise.resolve(old.endSession()).catch(()=>{})
 const ended=message.startsWith('Conversation terminée')
 panel.dataset.mode=ended?'ended':'paused'
 mute.hidden=true;$('#vtools').prepend(mute);manual.hidden=false;manual.textContent='Retour au formulaire';panel.classList.remove('inCall');talk.removeAttribute('title')
 guide.textContent=''
 question.textContent=ended?'À bientôt !':''
 state.textContent=ended?'':message
 talk.textContent=ended?'Recommencer':'Réessayer'

}
function indicator(){
 panel.dataset.mode=muted?'pause':mode
 state.textContent=muted?'Micro coupé':mode==='speak'?'VYVA vous parle…':'Je vous écoute…'
 mute.title=muted?'Réactiver le micro':'Couper le micro'
 mute.setAttribute('aria-label',mute.title)
 mute.setAttribute('aria-pressed',String(muted))
}
async function start(){
 clearWait()
 if(typeof concierge==='undefined'||typeof advisor==='undefined'||typeof health==='undefined'||typeof brain==='undefined'||typeof med==='undefined'||typeof checkin==='undefined'){mismatch();return}
 const id=++seq
 panel.dataset.mode='connecting';running=true;muted=false;mode='listen'
 manual.hidden=true;panel.classList.add('inCall');talk.title='Terminer et reprendre le formulaire'
 talk.textContent='Terminer'
 state.textContent='Connexion à VYVA…'
 question.textContent=''
 guide.textContent='Autorisez le micro si votre navigateur vous le demande.'

 const failure='Connexion impossible. Vérifiez le micro et votre connexion, ou utilisez le formulaire.'
 timeout=setTimeout(()=>{if(id===seq)stop(failure)},35000)
 try{
  const c=await window.VyvaVoice.startSession({
   agentId:'agent_4501maak7fydfk0stny6kwbsgzfg',connectionType:'websocket',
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
    if(pendingPhone&&![concierge,advisor,wellness,brain,health,checkin,med].some(m=>m.visible)){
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
   },conseils_bouygues:p=>{
    if(id!==seq)return 'Session terminée'
    waiting(id);summary.textContent='';confirmed=false

    return journey.voiceUpdate(6,p)
   },afficher_choix_bouygues:data=>id===seq?confirmChoices(data):'Session terminée'},
   onUnhandledClientToolCall:()=>{if(id===seq)mismatch()},
   onModeChange:({mode:m})=>{if(id===seq){if(m==='speaking')clearWait();mode=m==='speaking'?'speak':'listen';indicator()}},
   onMessage:({source,message})=>{if(id!==seq||!message)return;if(source==='user'){waiting(id);const hint=wellnessHeard(message);if(hint){session?.sendContextualUpdate(hint)}else checkin.heard(message)}else if(source==='ai'){clearWait();guide.textContent=message;indicator()}},
   onDisconnect:d=>{if(id===seq)stop(d?.reason==='error'?failure:'Conversation terminée. Aucun rappel programmé.')},
   onError:err=>{if(id!==seq)return;if(/client tool|not defined on client/i.test(String(err)))mismatch();else stop(failure)}
  })
  if(seq!==id){await c.endSession();return}
  clearTimeout(timeout);session=c;$('.tools').append(mute);mute.hidden=false;indicator()
  if(guide.textContent.startsWith('Autorisez'))guide.textContent=''
  const inform=message=>{if(id===seq&&session)session.sendContextualUpdate(message)}
  journey.connect(inform)
  for(const m of [med,checkin,brain,wellness,concierge,health,advisor])m.connect(message=>{if(!m.done)inform(message)})
  const prior=[...topicsChosen].map(i=>codes[i]).filter(Boolean).join(',')
  c.sendContextualUpdate('Présentez-vous uniquement comme VYVA. Proposez aussi Bien-être pour le tai-chi, le yoga et la respiration. Pour Bien-être uniquement, l’écran lit directement les réponses : invitez à dire le libellé ou à toucher un choix et à dire continuer après une sélection multiple. Suivez chaque nouvelle question affichée, sans autre outil ni promesse de réservation. Les consignes pour les appels amicaux concernent exclusivement cette activité. Ne promettez aucun envoi ni appel. Pour les appels amicaux, ne mentionnez aucune condition de pays avant la saisie du téléphone. Attendez la réponse de coordonnees_bouygues pour indiquer la disponibilité. Le récapitulatif affiche le canal choisi. Invitez à appuyer sur « Recevoir la confirmation ». VYVA enverra une demande WhatsApp dans la langue choisie. Seule la confirmation dans WhatsApp active le rendez-vous selon le canal choisi. Les autres activités ne sont pas activées. Heure de Paris. Demain est le '+nice(tomorrow())+' ('+tomorrow()+'). Choix indicatifs à confirmer sur cette page : '+JSON.stringify({activites:prior,jour:date,horaire:slot})+'. Demandez d’abord si la personne préfère un appel téléphonique ou un message WhatsApp. Attendez son choix. Pour WhatsApp, le bouton Appelez-moi demande un appel ponctuel. Après les jours et l’heure, passez à la confirmation sans tentatives ni proche. Pour le téléphone uniquement, après l’heure passez aux tentatives de rappel sans proposer de message en cas d’absence. Après les tentatives et leur délai éventuel, suivez la question de personne de confiance avec profil_partage_bouygues, section proche, avant de confirmer les appels. Demandez ensemble quand et comment prévenir le proche. Ne redemandez que le choix manquant. Proposez téléphone, WhatsApp ou les deux (canal les_deux). Pour les deux, précisez que l’appel ne suivrait qu’après cinq minutes sans confirmation sur WhatsApp. Le profil se limite à une question facultative sur les centres d’intérêt. Acceptez aussi un autre sujet, puis passez directement à la suite. Demandez le prénom ou surnom facultatif une seule fois avec le téléphone à la fin (coordonnees_bouygues, nom et telephone). Le téléphone seul suffit. Le nom du proche est distinct. Demandez les coordonnées uniquement à l’étape prévue. Saisie au clavier possible.')
  if([...topicsChosen].some(i=>i<topics.length))inform(journey.start(true))
 }catch(e){if(id===seq)stop(e?.name==='NotAllowedError'?'Micro refusé. Autorisez le micro ou utilisez le formulaire.':failure)}
}
$('#speak').onclick=()=>{
 pendingPhone=false;remember();dismissDetails();confirmed=false;summary.textContent=''
 $('main').classList.add('speaking');panel.hidden=false;$('#speak').setAttribute('aria-expanded','true')
 panel.dataset.mode='ready';$('#step').textContent='';$('progress').hidden=true
 question.textContent='On le fait ensemble ?'
 guide.textContent='ElevenLabs traite votre voix et conserve la transcription un jour. L’audio n’est pas enregistré. Vous pouvez saisir vos coordonnées au clavier. Gardez les exemples de santé fictifs.'
 const ok=window.VyvaVoice&&navigator.mediaDevices?.getUserMedia
 state.textContent=ok?'Micro coupé.':'Le mode vocal est indisponible ici. Ouvrez la page dans votre navigateur ou utilisez le formulaire.'
 talk.hidden=!ok;talk.textContent='Parler à VYVA';manual.textContent='Retour au formulaire'
 question.focus();window.scrollTo(0,0)
}
talk.onclick=()=>running?returnToForm():start()
mute.onclick=()=>{if(session){muted=!muted;session.setMicMuted(muted);indicator()}}
manual.onclick=returnToForm
function returnToForm(){
 stop('Micro coupé.');panel.hidden=true;guide.textContent='';summary.textContent=''
 $('#speak').setAttribute('aria-expanded','false');$('progress').hidden=page===0
 $('main').classList.remove('speaking')
 if(journey.visible||[checkin,med,brain,wellness,health,concierge,advisor].some(m=>m.visible)){journey.start(false);return}
 show()
}
function interrupt(){if(running)stop('Conversation interrompue. Micro coupé.')}
document.addEventListener('visibilitychange',()=>{if(document.hidden)interrupt()})
window.addEventListener('pagehide',interrupt)
document.addEventListener('keydown',e=>{if(e.key==='Escape')interrupt()})
})()
