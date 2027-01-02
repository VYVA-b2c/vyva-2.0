const practice=(()=>{
 const steps={"garden":["Installez-vous confortablement. Laissez vos épaules se relâcher.","Sentez l’air entrer par le nez, sans forcer.","Laissez l’air ressortir naturellement.","Pendant quelques respirations, suivez le mouvement de votre ventre."],"relax":["Posez les mains sur vos cuisses.","Desserrez doucement la mâchoire.","Laissez les épaules redescendre et détendez les doigts.","Prenez un instant pour sentir le poids de vos mains."],"ground":["Sentez vos pieds au contact du sol.","Remarquez un son tout près de vous.","Cherchez ensuite un son plus lointain.","Ramenez doucement votre attention vers vos pieds."],"seated-tai-chi":["Asseyez-vous, les pieds bien à plat.","Imaginez un ballon léger entre vos mains.","Déplacez doucement ce ballon vers la gauche, puis au centre.","Faites de même à droite, puis reposez les mains."],"seated-yoga":["Asseyez-vous droit, les mains sur les cuisses.","Allongez doucement le dos, sans vous raidir.","Tournez les paumes vers le haut et ouvrez un peu les bras.","Reposez les mains sur les cuisses et relâchez les épaules."],"morning":["Asseyez-vous confortablement. Sentez vos pieds au sol.","Ouvrez et refermez doucement vos mains.","Dessinez de petits cercles avec les poignets.","Reposez les mains et laissez les épaules se détendre."],"evening":["Installez-vous au calme, le dos soutenu.","Détendez le front et les joues.","Laissez vos mains reposer, doigts souples.","Écoutez votre respiration pendant quelques instants."],"tai-chi":["Debout, gardez une main sur un appui stable.","Assouplissez les genoux, les deux pieds au sol.","Déplacez légèrement votre poids d’un côté puis de l’autre.","Revenez au centre. Dessinez une vague avec la main libre."],"chair-yoga":["Asseyez-vous droit, les pieds au sol.","Roulez doucement les épaules vers l’arrière.","Levez un bras à une hauteur confortable, puis abaissez-le.","Répétez de l’autre côté et reposez les mains."],"seated-strength":["Asseyez-vous vers l’avant de la chaise, les pieds à plat.","Tenez les côtés de la chaise.","Soulevez légèrement un genou, le dos droit.","Reposez le pied doucement. Changez de côté."],"calm-breathing":["Installez-vous sur une chaise, le dos soutenu.","Posez une main sur le ventre.","Sentez votre ventre bouger à chaque inspiration.","Laissez l’air sortir sans forcer. Gardez votre rythme naturel."],"sit-to-stand":["Asseyez-vous vers l’avant d’une chaise stable.","Placez vos pieds sous les genoux, écartés de la largeur du bassin.","Penchez-vous légèrement en avant et levez-vous lentement avec un appui stable.","Reculez les hanches et rasseyez-vous doucement."],"heel-raises":["Placez-vous derrière une chaise stable.","Tenez le dossier à deux mains.","Montez doucement sur les pointes des pieds.","Redescendez lentement les talons au sol."],"wall-push-ups":["Placez-vous face au mur, à une longueur de bras.","Posez les mains au mur à hauteur des épaules.","Pliez un peu les coudes pour vous rapprocher du mur, le dos droit.","Repoussez doucement le mur pour revenir au départ."],"ankle-mobility":["Asseyez-vous, le dos soutenu.","Décollez légèrement un pied du sol.","Pointez le pied, puis ramenez les orteils vers vous.","Reposez le pied et faites de même de l’autre côté."],"chest-opener":["Asseyez-vous droit, les épaules détendues.","Ouvrez légèrement les bras, paumes vers l’avant.","Respirez librement en rapprochant doucement les omoplates.","Ramenez les mains sur les cuisses."],"side-steps":["Face à un plan de travail stable, gardez les mains en appui.","Faites un petit pas vers la droite.","Rapprochez le pied gauche sans croiser les jambes.","Revenez vers la gauche en gardant votre appui."],"hand-breathing":["Ouvrez une main devant vous, doigts écartés.","À l’inspiration, suivez le bord du pouce avec l’autre index.","À l’expiration, redescendez de l’autre côté.","Continuez sur les autres doigts au rythme de votre souffle."],"shoulder-release":["Laissez les bras reposer le long du corps.","Remontez un peu les épaules vers les oreilles.","Roulez-les légèrement vers l’arrière.","Laissez-les redescendre sans forcer."]}
 const clips={"chair-yoga":["chair-yoga-step-01-seated-tall.mp4","chair-yoga-step-02-shoulder-roll.mp4","chair-yoga-step-03-overhead-reach.mp4","chair-yoga-step-04-side-change.mp4"],"tai-chi":["tai-chi-step-01-standing-support.mp4","tai-chi-step-02-soft-knees.mp4","tai-chi-step-03-weight-shift.mp4","tai-chi-step-04-hand-flow.mp4"],"seated-strength":["seated-strength-step-01-chair-front.mp4","seated-strength-step-02-chair-hold.mp4","seated-strength-step-03-knee-lift.mp4","seated-strength-step-04-leg-lower.mp4"],"calm-breathing":["calm-breathing-step-01-calm-seat.mp4","calm-breathing-step-02-hands-belly.mp4","calm-breathing-step-03-inhale.mp4","calm-breathing-step-04-exhale.mp4"],"sit-to-stand":["sit-to-stand-step-01-sit-ready.mp4","sit-to-stand-step-02-feet-under.mp4","sit-to-stand-step-03-stand-up.mp4","sit-to-stand-step-04-sit-down.mp4"],"heel-raises":["heel-raises-step-01-chair-behind.mp4","heel-raises-step-02-chair-hold.mp4","heel-raises-step-03-toe-rise.mp4","heel-raises-step-04-heel-lower.mp4"],"wall-push-ups":["wall-push-ups-step-01-wall-ready.mp4","wall-push-ups-step-02-hands-wall.mp4","wall-push-ups-step-03-wall-lean.mp4","wall-push-ups-step-04-wall-press.mp4"],"ankle-mobility":["ankle-mobility-step-01-ankle-seat.mp4","ankle-mobility-step-02-foot-lift.mp4","ankle-mobility-step-03-toe-flex.mp4","ankle-mobility-step-04-foot-change.mp4"],"chest-opener":["chest-opener-step-01-seated-tall.mp4","chest-opener-step-02-arms-open.mp4","chest-opener-step-03-breathe-open.mp4","chest-opener-step-04-hands-return.mp4"],"side-steps":["side-steps-step-01-side-support.mp4","side-steps-step-02-side-step.mp4","side-steps-step-03-feet-together.mp4","side-steps-step-04-step-return.mp4"],"hand-breathing":["hand-breathing-step-01-hand-open.mp4","hand-breathing-step-02-finger-up.mp4","hand-breathing-step-03-finger-down.mp4","hand-breathing-step-04-next-finger.mp4"],"shoulder-release":["shoulder-release-step-01-shoulders-rest.mp4","shoulder-release-step-02-shoulders-lift.mp4","shoulder-release-step-03-shoulders-back.mp4","shoulder-release-step-04-shoulders-drop.mp4"]}
 const dialog=document.createElement('dialog')
 dialog.id='practice';dialog.setAttribute('aria-labelledby','exerciseTitle')
 document.body.append(dialog)
 const prefix='#bien-etre/'
 let dispose=()=>{}
 function links(parent){
  const selected=wellness.settings().jeux
  const grid=document.createElement('div');grid.className='practiceLinks'
  for(const [id,title,mode] of wellnessCatalog){
   if(!selected.includes(id))continue
   const link=document.createElement('a')
   link.href=prefix+id
   link.innerHTML='<span>'+title+'<small>'+(mode==='voix'?'Guide vocal':'Vidéo pas à pas')+'</small></span><b aria-hidden="true">→</b>'
   link.onclick=e=>{
    if(e.ctrlKey||e.metaKey||e.shiftKey||e.altKey)return
    e.preventDefault();history.pushState({exercise:id},'',link.hash);route()
   }
   grid.append(link)
  }
  if(!wellnessScheduling){parent.append(grid);return}
  const details=document.createElement('details')
  details.className='fold practicePreview'
  const summary=document.createElement('summary')
  summary.textContent=wellnessText('Essayer les exercices')
  details.append(summary,grid)
  parent.append(details)
 }
 function leave(){
  dispose()
  if(history.state?.exercise===location.hash.slice(prefix.length))history.back()
  else{history.replaceState(null,'',location.pathname+location.search);route()}
 }
 dialog.oncancel=e=>{e.preventDefault();leave()}
 function route(){
  dispose()
  const item=wellnessCatalog.find(([id])=>location.hash===prefix+id)
  if(!item){if(dialog.open)dialog.close();return}
  const [id,title,mode,description,posture]=item
  const voice=mode==='voix',guide=steps[id],speech=window.speechSynthesis
  const canSpeak=!!speech&&!!window.SpeechSynthesisUtterance
  const speed=({doux:0.83,modere:0.95,tonique:1})[wellness.settings().rythme]||.9
  let i=0,running=false,sound=voice&&canSpeak,timer,utter,finished=false
  dialog.innerHTML='<div class="practiceBar"><img src="vyva.png" alt="VYVA" width="92"><button data-close>Fermer ×</button></div>'+
   '<p class="kind">Bien-être · '+(voice?'Guide vocal':'Sur écran')+'</p><h2 id="exerciseTitle" tabindex="-1">'+title+'</h2>'+
   '<div class="demoFrame" hidden><video muted playsinline loop preload="none" aria-label="Démonstration du mouvement"></video></div>'+
   '<div class="cue" aria-live="polite"></div><div class="actions"></div><div class="audioOptions"></div>'+
   '<p class="caution">'+(posture==='appui'?'Gardez un appui stable à portée de main. ':'Si vous êtes assis, utilisez une chaise stable sans roulettes. ')+'Allez à votre rythme. Arrêtez-vous en cas de douleur ou de malaise.</p>'
  const el=s=>dialog.querySelector(s),video=el('video'),frame=el('.demoFrame'),cue=el('.cue'),actions=el('.actions'),audio=el('.audioOptions')
  el('[data-close]').onclick=leave
  function button(label,fn,primary=false,parent=actions){
   const b=document.createElement('button');b.textContent=label;b.onclick=fn
   if(primary)b.className='accent'
   parent.append(b);return b
  }
  function stop(){
   clearTimeout(timer)
   if(utter){utter.onend=utter.onerror=null;utter=null;speech.cancel()}
   video.pause();running=false
  }
  dispose=()=>{stop();video.onerror=null;video.removeAttribute('src');video.load();dispose=()=>{}}
  function controls(){
   const focused=actions.contains(document.activeElement)
   actions.replaceChildren();audio.replaceChildren()
   if(finished){button('Recommencer',()=>play(0));button('Terminer',leave,true)}
   else if(i<0){button('Commencer',()=>play(0),true)}
   else{
    button('← Retour',()=>play(i-1))
    button(running?'Pause':'Reprendre',()=>{if(running){stop();controls()}else play(i)},true)
    button(i===3?'Finir':'Suite →',()=>play(i+1))
   }
   if(!finished&&canSpeak)button(sound?'Couper la voix':'Activer la voix',()=>{sound=!sound;if(running)play(i);else controls()},false,audio)
   if(!finished&&!canSpeak&&voice)audio.textContent='Lecture vocale indisponible sur cet appareil. Suivez les étapes à l’écran.'
   if(focused)actions.querySelector('.accent').focus({preventScroll:true})
  }
  function play(n){
   stop();i=n;finished=n>=guide.length
   frame.hidden=true
   if(finished||n<0){
    cue.textContent=finished?'Exercice terminé. Prenez un moment pour vous reposer.':description
    controls();return
   }
   running=true
   cue.innerHTML='<small>Étape '+(i+1)+' sur 4</small>'+guide[i]
   if(!voice){
    frame.hidden=false
    video.onerror=()=>{frame.hidden=true}
    video.muted=true;video.src='https://v2.vyva.life/assets/movement/'+clips[id][i]
    video.play().catch(()=>{if(i===n&&running&&video.paused)frame.hidden=true})
   }
   controls()
   if(sound){
    utter=new SpeechSynthesisUtterance(guide[i]);utter.lang='fr-FR';utter.rate=speed
    utter.onend=()=>{if(voice&&running)timer=setTimeout(()=>play(i+1),11000/speed)}
    utter.onerror=()=>{sound=false;controls();audio.prepend('Voix indisponible. Suivez le texte. ')}
    speech.speak(utter)
   }
  }
  play(-1)
  if(!dialog.open)dialog.showModal()
  dialog.scrollTop=0;el('h2').focus({preventScroll:true})
 }
 window.addEventListener('hashchange',route)
 window.addEventListener('pagehide',()=>dispose())
 window.addEventListener('pageshow',route)
 return {links}
})()
