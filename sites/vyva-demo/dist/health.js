const health=(()=>{
 const box=document.createElement('div')
 box.id='health';box.hidden=true;$('main').append(box)
 const vitals={"tension":"Tension artérielle","pouls":"Pouls","oxygene":"Saturation en oxygène","temperature":"Température","poids":"Poids","glycemie":"Glycémie","respiration":"Fréquence respiratoire","taille":"Taille","debit":"Débit expiratoire de pointe"}
 const week={1:'Lundi',2:'Mardi',3:'Mercredi',4:'Jeudi',5:'Vendredi',6:'Samedi',7:'Dimanche'}
 const presets={quotidien:'1234567',semaine:'12345',weekend:'67'}
 const groups={quotidien:'Tous les jours',semaine:'Du lundi au vendredi',weekend:'Le week-end'}
 const modes={demande:'J’appelle quand je veux',programme:'VYVA m’appelle',mixte:'Les deux'}
 const methods={manuel:'Je la note moi-même',appareil:'Appareil connecté'}
 const backup={aucune:'Aucun message',sms:'SMS',app:'Notification dans l’application'}
 const freq={jour:'Chaque jour',semaine:'Chaque semaine'}
 const help={oui:'Oui',non:'Non'}
 let d={},done=false,edit='',voice=false,notify=()=>{}
 const scheduled=x=>['programme','mixte'].includes(x.mode)
 const skip='Passer cette question'
 const profiles={
  profil:{oui:'Oui, essayer',non:'Non merci'},
  situations:{hypertension:'Hypertension',diabete:'Diabète',asthme:'Asthme',arthrose:'Arthrose',audition:'Audition',vision:'Vision',sommeil:'Sommeil',aucune:'Aucune affection connue',passer:skip},
  mobilite:{autonome:'Sans aide',canne:'Canne ou déambulateur',fauteuil_parfois:'Fauteuil occasionnel',fauteuil:'Fauteuil au quotidien',domicile:'Surtout à la maison',passer:skip},
  vie:{seul:'Seule',couple:'En couple',famille:'En famille',residence:'En établissement',passer:skip}
 }
 const purpose='Vos réponses m’aident à personnaliser mes recommandations, par exemple à proposer des sorties accessibles ou des activités à la maison.'
 function example(){
  if(d.profil!=='oui')return ''
  if(d.mobilite==='domicile')return 'Je peux proposer un jeu de mots à la maison.'
  if(['fauteuil','fauteuil_parfois','canne'].includes(d.mobilite))return 'Pour une sortie, je peux suggérer de vérifier les accès sans marches.'
  if(d.situations?.includes('vision'))return 'Je peux proposer des devinettes à voix haute.'
  if(d.situations?.includes('audition'))return 'Je peux proposer un jeu de paires sur écran.'
  if(['famille','couple','residence'].includes(d.vie))return 'Je peux suggérer un jeu à partager avec un proche.'
  if(d.vie==='seul')return 'Je peux proposer un moment pour discuter avec VYVA.'
  return ''
 }
 function fields(x){
  const a=[['mode','Appels','Comment souhaitez-vous échanger avec VYVA ?',modes]]
  if(scheduled(x))a.push(['jours','Jours','Quels jours vous conviennent ?',week],['heure','Heure locale','À quelle heure ?'],['alternative','Si je ne réponds pas','Un message si vous manquez l’appel ?',backup])
  a.push(['profil','Profil fictif','Essayer un profil santé fictif ?',profiles.profil])
  if(x.profil==='oui')a.push(['situations','Santé','Quels exemples choisir pour ce personnage ?',profiles.situations],['mobilite','Mobilité','Comment se déplace cette personne ?',profiles.mobilite],['vie','Vie quotidienne','Comment vit cette personne ?',profiles.vie])
  a.push(['mesures','Mesures fictives','Quelles mesures voulez-vous essayer ?',{aucune:'Sans mesure',...vitals}])
  for(const id of x.mesures||[]){
   const label=vitals[id]
   a.push(['methode_'+id,label+' · Saisie',label+' · Comment la noter ?',methods],['frequence_'+id,label+' · Fréquence',label+' · À quel rythme ?',scheduled(x)?{appel:'À chaque appel prévu',...freq}:freq])
  }
  if(x.mesures?.some(id=>x['methode_'+id]==='appareil'))a.push(['aide','Aide à l’installation','Souhaitez-vous une aide à l’installation ?',help])
  return a
 }
 const given=(x,k)=>k==='mesures'?Array.isArray(x[k]):!!x[k]
 const next=x=>fields(x).find(([k])=>!given(x,k))
 function value([k,, ,opts]){
  if(k==='jours')return groups[Object.keys(presets).find(v=>presets[v]===d.jours)]||[...d.jours].map(n=>week[n]).join(', ')
  if(k==='situations')return d.situations.split(',').map(id=>profiles.situations[id]).join(', ')
  if(k==='mesures')return d.mesures.map(id=>vitals[id]).join(', ')||'Aucune'
  if(d[k]==='passer')return 'Question passée'
  return k==='heure'?d.heure+' ('+(window.vyvaZone?.id||'Europe/Paris')+')':opts[d[k]]
 }
 const recap=()=>fields(d).filter(([k])=>given(d,k)).map(f=>f[1]+' · '+value(f)).join(' — ')
 const rawInfo=()=> (done?'Assistant santé confirmé.':(next(d)?.[2]||'Ces choix vous conviennent-ils ?'))+' '+JSON.stringify(d)+(next(d)?.[0]==='profil'?' '+purpose+' Facultatif. Utiliser profil_fictif_bouygues.':'')+(done&&example()?' Exemple fictif : '+example():'')
 function apply(p){
  let x={...d}
  if(p.mode){
   if(!Object.hasOwn(modes,p.mode))return 'Précisez le type d’appel.'
   x.mode=p.mode
  }
  if(scheduled(x)){
   if(p.jours!==undefined){
    const v=Object.hasOwn(presets,p.jours)?presets[p.jours]:String(p.jours).replace(/[, ]/g,'')
    if(!/^[1-7]*$/.test(v))return 'Précisez les jours.'
    x.jours=[...new Set(v)].sort().join('')
   }
   if(p.heure!==undefined){
    if(!/^([01]\d|2[0-3]):[0-5]\d$/.test(p.heure))return 'Précisez une heure valide.'
    x.heure=p.heure
   }
   if(p.alternative){
    if(!Object.hasOwn(backup,p.alternative))return 'SMS, application ou aucun message ?'
    x.alternative=p.alternative
   }
  }else{
   delete x.jours;delete x.heure;delete x.alternative
   for(const id of x.mesures||[])if(x['frequence_'+id]==='appel')delete x['frequence_'+id]
  }
  if(p.mesures!==undefined){
   const ids=p.mesures==='aucune'?[]:String(p.mesures).split(',').map(v=>v.trim())
   if(ids.some(id=>!Object.hasOwn(vitals,id)))return 'Choisissez un type de mesure fictive, sans valeur.'
   x.mesures=[...new Set(ids)]
   for(const id of Object.keys(vitals))if(!ids.includes(id)){delete x['methode_'+id];delete x['frequence_'+id]}
  }
  if(p.methode||p.frequence){
   const ids=x.mesures||[]
   const target=p.cible||(ids.length===1?ids[0]:null)
   if(!ids.length||target!=='toutes'&&!ids.includes(target))return 'Pour quelle mesure fictive ?'
   for(const id of target==='toutes'?ids:[target]){
    if(p.methode){
     if(!Object.hasOwn(methods,p.methode))return 'Saisie manuelle ou appareil ?'
     x['methode_'+id]=p.methode
    }
    if(p.frequence){
     if(!Object.hasOwn(freq,p.frequence)&&!(scheduled(x)&&p.frequence==='appel'))return 'Quelle fréquence ?'
     x['frequence_'+id]=p.frequence
    }
   }
  }
  if(!x.mesures?.some(id=>x['methode_'+id]==='appareil'))delete x.aide
  else if(p.aide){
   if(!Object.hasOwn(help,p.aide))return 'Souhaitez-vous de l’aide ?'
   x.aide=p.aide
  }
  if(p.profil){
   if(!Object.hasOwn(profiles.profil,p.profil))return 'Oui ou non ?'
   x.profil=p.profil
   if(x.profil==='non'){delete x.situations;delete x.mobilite;delete x.vie}
  }
  for(const key of ['situations','mobilite','vie'])if(p[key]){
   if(d.profil!=='oui'||x.profil!=='oui')return 'Demandez d’abord l’accord pour le profil fictif.'
   const ids=[...new Set(String(p[key]).split(',').map(v=>v.trim()))]
   if(ids.some(v=>!Object.hasOwn(profiles[key],v))||ids.length>1&&(key!=='situations'||ids.includes('passer')||ids.includes('aucune')))return 'Choisissez uniquement les options fictives proposées.'
   x[key]=ids.join(',')
  }
  const changed=JSON.stringify(x)!==JSON.stringify(d)
  if(changed)done=false
  d=x
  if(p.action==='confirmer'&&!changed&&!next(d))done=true
  return ''
 }
 function info(){return rawInfo()}
 function draw(scroll=false){
  const a=fields(d),current=a.find(f=>f[0]===edit)||next(d)
  const [k,,q,opts]=current||[]
  const chip=(v,t,on)=>'<button data-v="'+v+'" aria-pressed="'+!!on+'">'+t+'</button>'
  let h=''
  if(k==='jours')h=Object.keys(presets).map(v=>chip(v,groups[v],d.jours===presets[v])).join('')+'<hr>'
  if(k==='heure')h='<input type="time" aria-label="Heure locale" value="'+(d.heure||'')+'">'
  if(k==='mesures')h='<small>Choisissez des exemples. Aucun chiffre à donner.</small>'
  if(k==='profil')h='<p>'+purpose+'</p><small>Facultatif · Inventez vos réponses.</small>'
  if(['situations','mobilite','vie'].includes(k))h='<small>Profil fictif · Facultatif</small>'
  if(k==='aide')h='<small>Personne ne sera contacté.</small>'
  for(const [v,t] of Object.entries(opts||{}))h+=chip(v,t,k==='situations'?d.situations?.split(',').includes(v):k==='jours'?d.jours?.includes(v):k==='mesures'?(v==='aucune'?d.mesures?.length===0:d.mesures?.includes(v)):d[k]===v)
  box.innerHTML='<div class="medtop"><img src="heart-pulse.svg" alt="">Assistant santé</div><h2>'+(done?'Mes choix':q||'Tout vous convient ?')+'</h2>'+
   (k?'<div class="medrow current">'+h+'</div>':'')+'<div role="alert" id="haError"></div>'+
   (!k&&example()?'<p class="medsummary">Exemple · '+example()+'</p>':'')+
   (done?'<p>Choix confirmés. Aucun appel ni suivi réel.</p>':'<button class="medok" data-next>'+(k?'Continuer →':'Confirmer mes choix')+'</button>')+
   '<div class="bcReview">'+a.filter(f=>given(d,f[0])&&f[0]!==k).map(f=>'<button data-edit="'+f[0]+'">'+f[1]+' · '+value(f)+' <span>Modifier</span></button>').join('')+'</div>'+
   (d.profil==='oui'?'<button data-clear>Effacer le profil fictif</button>':'')+
   (voice?'':'<button data-exit>Retour aux activités</button>')
  journey.decorate(box,!k)
  wizard.single(box,k||'ok',a.map(f=>f[0]))
 }
 function hide(){box.hidden=true;voice=false;$('main').classList.remove('medonly','medvoice')}
 function reset(){delete box.dataset.customDays;delete box.choicePage;if(!box.hidden)hide();d={};done=false;edit=''}
 function open(spoken){
  if(concierge.visible)concierge.hide()
  for(const m of [checkin,brain,med])if(m.visible)m.hide()
  if(wellness.visible)wellness.hide()
  topicsChosen.delete(topics.length);topicsChosen.add(3);voice=spoken;if(box.hidden)edit='';box.hidden=false
  $('main').classList.toggle('medonly',!voice);$('main').classList.toggle('medvoice',voice)
  if(!voice){$('#step').textContent='Santé';$('progress').hidden=true}
  draw(true)
 }
 function profile(p){
  if(box.hidden)return 'Ouvrez d’abord l’assistant santé.'
  const input=Object.fromEntries(Object.keys(profiles).filter(k=>p[k]).map(k=>[k,p[k]]))
  if(input.profil==='non'){apply({profil:'non'})}
  else{
   if(input.profil==='oui'&&d.profil!=='oui'&&Object.keys(input).length>1)return 'Demandez l’accord séparément.'
   const err=apply(input)
   if(err)return err
  }
  edit='';draw(true);return info()
 }
 function update(p){
  if(p.action==='fermer'){topicsChosen.delete(3);reset();return 'Assistant santé fermé.'}
  if(box.hidden)open(true)
  if(p.activites)for(const v of p.activites.split(',')){let i=['discussion','memoire','medicaments','sante','concierge','bien_etre'].indexOf(v.trim());if(i>=0)topicsChosen.add(i)}
  const err=apply(p)
  if(err){$('#haError').textContent=err;return err+' '+info()}
  edit='';draw(true);return info()
 }
 function sync(){if(voice)notify('Assistant santé. Choix manuel. '+info())}
 box.onchange=e=>{
  if(e.target.type!=='time')return
  edit='heure'
  const err=apply({heure:e.target.value})
  $('#haError').textContent=err
  if(!err)sync()
 }
 box.onclick=e=>{
  const b=e.target.closest('button');if(!b)return
  if(b.hasAttribute('data-clear')){profile({profil:'non'});sync();return}
  if(b.hasAttribute('data-exit')){hide();page=0;editing=false;show();return}
  if(b.dataset.edit){done=false;edit=b.dataset.edit;draw(true);if(voice)notify('Correction santé. '+fields(d).find(f=>f[0]===edit)[2]);return}
  const k=edit||next(d)?.[0]
  if(b.hasAttribute('data-next')){
   const err=k==='heure'?apply({heure:box.querySelector('input:not([data-contact])').value}):''
   if(err||k&&!given(d,k)){$('#haError').textContent=err||'Choisissez une réponse.';return}
   if(!k)done=true
   edit='';draw(true);sync();return
  }
  const v=b.dataset.v
  let p={[k]:v}
  if(k==='jours'&&/^\d$/.test(v)||k==='mesures'&&v!=='aucune'){
   const set=new Set(d[k]||[])
   if(set.has(v))set.delete(v);else set.add(v)
   p[k]=k==='jours'?[...set].join(''):[...set].join(',')||'aucune'
  }
  if(k==='situations'&&!['aucune','passer'].includes(v)){
   const set=new Set((d.situations||'').split(',').filter(id=>id&&!['aucune','passer'].includes(id)))
   if(set.has(v))set.delete(v);else set.add(v)
   if(!set.size){delete d.situations;done=false;edit=k;draw();sync();return}
   p.situations=[...set].join(',')
  }
  if(k.includes('_')){const [key,cible]=k.split('_');p={cible,[key]:v}}
  const err=apply(p)
  if(err){$('#haError').textContent=err;return}
  edit=k==='profil'||v==='passer'?'':k;draw();sync()
  box.querySelector('[data-v="'+v+'"]')?.focus({preventScroll:true})
 }
 return {recapItem:()=>scheduled(d)?[3,d.jours,[d.heure]]:[3,null,null],revise(){done=false},open,hide,reset,update,profile,info,recap,connect:fn=>notify=fn,get visible(){return !box.hidden},get done(){return done}}
})()
