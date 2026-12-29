const concierge=(()=>{
 const fields={"services": ["Mes services", "Un coup de main pour quoi ?", {"transport": "Mes trajets", "courses": "Mes courses", "maison": "À la maison"}], "retrait": ["Lieu de retrait", "Où récupérer vos courses ?", {"magasin": "Au magasin", "drive": "Au drive", "relais": "Au point relais"}], "fauteuil": ["Véhicule adapté", "Faut-il prévoir un véhicule accessible en fauteuil roulant ?", {"oui": "Oui", "non": "Non"}], "aide": ["Accompagnement", "Souhaitez-vous un accompagnement de porte à porte ?", {"oui": "Oui", "non": "Non"}], "courses": ["Mes courses", "Comment récupérer vos courses ?", {"livraison": "Livraison", "retrait": "Retrait"}], "livraison": ["Livraison", "Où vous remettre vos courses ?", {"porte": "À ma porte", "hall": "Dans le hall", "accueil": "À l’accueil"}], "remplacement": ["Produit manquant", "Si un produit manque, accepteriez-vous un équivalent ?", {"oui": "Oui", "non": "Non"}], "taches": ["À la maison", "Pour quelles tâches aimeriez-vous de l’aide ?", {"menage": "Ménage", "linge": "Linge", "bricolage": "Petit bricolage", "jardin": "Jardinage", "plomberie": "Plomberie", "electricite": "Électricité"}], "visite": ["Visite", "Quel moment vous conviendrait pour une visite ?", {"matin": "Le matin", "apres_midi": "L’après-midi", "libre": "Peu importe"}], "consigne": ["À l’arrivée", "Que préférez-vous à l’arrivée ?", {"sonner": "Sonner", "frapper": "Frapper à la porte", "aucune": "Pas de consigne"}], "notification": ["Avant chaque événement", "Comment souhaitez-vous être prévenu avant chaque événement ?", {"whatsapp": "Par WhatsApp", "appel": "Par téléphone"}]}
 const groups={transport:['fauteuil','aide'],courses:['courses','retrait','livraison','remplacement'],maison:['taches','visite','consigne']}
 const providers={transport:'Trajets du Parc',courses:'Épicerie des Lilas',maison:'Maison Jasmin'}
 const box=document.createElement('div')
 box.id='concierge';box.hidden=true;$('main').append(box)
 let d={},done=false,edit='',voice=false,notify=()=>{}
 const multi=k=>k==='services'||k==='taches'
 function active(x){
  const keys=['services']
  for(const s of x.services||[])keys.push(...groups[s].filter(k=>!['livraison','retrait'].includes(k)||x.courses===k))
  if(x.services?.length)keys.push('notification')
  return keys
 }
 const next=()=>active(d).find(k=>!d[k]?.length)||'ok'
 function value(k){
  return [].concat(d[k]).map(v=>fields[k][2][v]).join(', ')
 }
 const filled=()=>active(d).filter(k=>d[k]?.length)
 const recap=()=>filled().map(k=>label(k)+' · '+value(k)).join(' — ')
 const label=k=>fields[k][0]
 const ask=k=>k==='ok'?'Tout vous convient ?':fields[k][1]
 function rawInfo(){
  const k=next()
  return (done?'Conciergerie confirmée. Aucune réservation.':ask(k)+' '+JSON.stringify(fields[k]?.[2]||{}))+' '+JSON.stringify(d)
 }
 function apply(p){
  const x={...d}
  for(const k of ['services','courses',...Object.keys(fields).filter(k=>!['services','courses'].includes(k))]){
   if(k==='retrait'&&x.courses!=='retrait')continue
   if(p[k]==null||p[k]===''||!active(x).includes(k))continue
   let v=p[k]
   {
    const list=Array.isArray(v)?v:String(v).split(',').map(s=>s.trim())
    if(list.some(i=>!Object.hasOwn(fields[k][2],i))||(!multi(k)&&list.length!==1))return fields[k][1]+' '+JSON.stringify(fields[k][2])
    v=multi(k)?[...new Set(list)]:list[0]
   }
   x[k]=v
  }
  for(const k of Object.keys(x))if(!active(x).includes(k))delete x[k]
  const changed=JSON.stringify(x)!==JSON.stringify(d)
  if(changed)done=false
  d=x
  if(!changed&&p.action==='confirmer'&&next()==='ok')done=true
  return ''
 }
 function info(){return rawInfo()}
 function draw(scroll=true){
  const k=edit||next(),ok=k==='ok'
  const group=Object.keys(groups).find(s=>groups[s].includes(k))
  const chip=(v,t)=>'<button data-v="'+v+'" aria-pressed="'+[].concat(d[k]).includes(v)+'">'+t+'</button>'
  let h=''
  if(!ok){
   if(multi(k))h+='<small>Plusieurs choix possibles</small><br>'
   h+=Object.entries(fields[k][2]).map(([v,t])=>chip(v,t)).join('')
  }
  box.innerHTML='<div class="medtop"><img alt="" src="concierge.svg">Conciergerie</div><h2>'+(done?'Mes choix':ok?'Tout vous convient ?':ask(k))+'</h2>'+
   (group?'<p>Prestataire fictif · '+providers[group]+'</p>':'')+
   (ok?'':'<div class="medrow current">'+h+'</div>')+
   '<div role="alert" id="coError"></div>'+
   (done?'<p>Choix confirmés. Aucun appel ni réservation.</p>':'<button class="medok" data-next>'+(ok?'Confirmer mes choix':'Continuer →')+'</button>')+
   '<div class="bcReview">'+filled().map(a=>'<button data-edit="'+a+'">'+label(a)+' · '+value(a)+' <span>Modifier</span></button>').join('')+'</div>'+
   (ok?'<p>Prestataires fictifs · '+d.services.map(s=>providers[s]).join(', ')+'</p>':'')+
   (voice?'':'<button data-exit>Retour aux activités</button>')
  journey.decorate(box,ok)
  wizard.single(box,k||'ok',active(d))
 }
 function hide(){box.hidden=true;voice=false;$('main').classList.remove('medonly','medvoice')}
 function reset(){contacts.clearConcierge();if(!box.hidden)hide();d={};edit='';done=false}
 function open(spoken){
  for(const m of [checkin,brain,med,health])if(m.visible)m.hide()
  if(wellness.visible)wellness.hide()
  topicsChosen.delete(topics.length);topicsChosen.add(4);voice=spoken;if(box.hidden)edit='';box.hidden=false
  $('main').classList.toggle('medonly',!voice);$('main').classList.toggle('medvoice',voice)
  if(!voice){$('#step').textContent='Conciergerie';$('progress').hidden=true}
  draw()
 }
 function update(p){
  if(p.action==='fermer'){topicsChosen.delete(4);reset();return 'Conciergerie fermée.'}
  if(box.hidden)open(true)
  if(p.activites)for(const v of p.activites.split(',')){let i=['discussion','memoire','medicaments','sante','concierge','bien_etre','conseil'].indexOf(v.trim());if(i>=0)topicsChosen.add(i)}
  const err=apply(p)
  if(err){$('#coError').textContent=err;return err}
  edit='';draw();return info()
 }
 function sync(){if(voice)notify('Conciergerie. Modification manuelle. '+info())}
 box.onclick=e=>{
  const b=e.target.closest('button');if(!b)return
  const k=edit||next()
  if(b.hasAttribute('data-exit')){hide();page=0;editing=false;show();return}
  if(b.dataset.edit){done=false;edit=b.dataset.edit;draw();if(voice)notify('Correction demandée. '+ask(edit));return}
  if(b.hasAttribute('data-next')){
   if(k!=='ok'&&!d[k]?.length){$('#coError').textContent='Faites votre choix pour continuer.';return}
   if(k==='ok')done=true
   edit='';draw();sync();return
  }
  let v=b.dataset.v
  if(multi(k)){const set=new Set(d[k]);if(set.has(v))set.delete(v);else set.add(v);v=[...set]}
  apply({[k]:v});edit=k;draw(false)
  if(!multi(k))sync()
  box.querySelector('[data-v="'+b.dataset.v+'"]')?.focus({preventScroll:true})
 }
 return {recapItem:()=>[4,d.services,d.notification],revise(){done=false},open,hide,reset,update,info,recap,connect:fn=>notify=fn,get visible(){return !box.hidden},get done(){return done}}
})()
