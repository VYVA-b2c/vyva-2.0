const journey=(()=>{
 const modules=[checkin,brain,med,health,concierge],ids=['check','brain','med','health','concierge']
 const names=topics.map(topic=>topic[1])
 const codes=['discussion','memoire','medicaments','sante','concierge']
 const tools=['appels_bouygues','brain_coach_bouygues','med_manager_bouygues','assistant_sante_bouygues','concierge_bouygues']
 const box=document.createElement('div')
 box.id='journey';box.hidden=true;$('main').append(box)
 let phase='',spoken=false,send=()=>{}
 const list=()=>[...topicsChosen].filter(i=>i<5)
 const pending=()=>list().find(i=>!modules[i].done)
 const active=()=>modules.findIndex(m=>m.visible)
 const progress=i=>'Activité '+(list().indexOf(i)+1)+' sur '+list().length
 function decorate(b,review){
  const i=ids.indexOf(b.id),title=b.querySelector('.medtop')
  if(!title)return
  title.querySelector('.journeyProgress')?.remove()
  const mark=document.createElement('span');mark.className='journeyProgress'
  mark.textContent=(personal.greeting()?personal.greeting()+' · ':'')+progress(i);if(list().length>1)title.append(mark)
  const heading=title.cloneNode(true)
  heading.dataset.activity=b.id
  $('#activityTitle').replaceChildren(heading)
  const btn=b.querySelector('.medok')
  if(btn&&['check','med'].includes(b.id))btn.textContent='Continuer →'
  if(review&&btn){
   const n=list().find(j=>j!==i&&!modules[j].done)
   btn.textContent=((i===0||n===undefined)&&!personal.hasProfile)?'Continuer →':n!==undefined?'Suite · '+names[n]+' →':contacts.ready(box)?'Voir mon récapitulatif →':'Passer aux coordonnées →'
  }
 }
 function close(){
  phase='';box.hidden=true;box.replaceChildren()
  $('main').classList.remove('medonly','medvoice')
 }
 function intro(i){
  return progress(i)+' · '+names[i]+' déjà ouverte. Utilisez '+tools[i]+'. '+modules[i].info()+' '+personal.context()
 }
 function open(i,edit=false){
  close()

  if(edit)modules[i].revise()
  modules[i].open(spoken)
  return intro(i)
 }
 function beforeCheckReview(){
  if(personal.hasContact||!checkin.readyForReview)return false
  checkin.showReview()
  const msg=prefs('proche')
  if(spoken)send(msg)
  return true
 }
 function prefs(k){
  if(k==='proche'&&(!list().includes(0)||!checkin.readyForReview))return 'Configurez d’abord les appels amicaux.'
  if(!list().length)return 'Choisissez une activité.'
  const resume=active()
  for(const m of modules)if(m.visible)m.hide()
  phase='prefs';box.hidden=false
  $('main').classList.toggle('medonly',!spoken);$('main').classList.toggle('medvoice',spoken)
  if(!spoken){$('#step').textContent='Mes préférences';$('progress').hidden=true}
  return personal.begin(k,box,()=>resume>=0&&!modules[resume].done?open(resume):route(),msg=>{if(spoken)send(msg)})
 }
 function profileAction(p){
  if(checkinInvite.locked())return 'Vérifiez votre WhatsApp. Ne déclenchez pas de nouvel envoi.'
  if(p.action==='ouvrir'&&phase!=='prefs')return prefs(p.section==='proche'?'proche':'profil')
  if(phase!=='prefs')return 'Suivez l’étape actuelle. Action ouvrir pour modifier le profil ou le proche.'
  return personal.update(p)
 }
 function route(){
  const n=pending()
  if(list().length&&(n===undefined||list().includes(0)&&checkin.done)){
   if(!personal.hasProfile)return prefs('profil')
  }
  if(n!==undefined)return open(n)
  if(!list().length){home();return 'Choisissez une activité.'}
  return showEnd(contacts.ready(box)?'review':'contact')
 }
 function home(){
  close();for(const m of modules)if(m.visible)m.hide()
  page=0;editing=false
  if(spoken){spoken=false;$('#manual').click()}else show()
 }
 function focus(){
  const h=box.querySelector('h2')
  wizard.top(box)
 }
 function button(parent,title,action,cls=''){
  const b=document.createElement('button');b.type='button';b.textContent=title;b.className=cls
  b.onclick=()=>{const result=action();if(spoken&&result)send(result)}
  parent.append(b);return b
 }
 function confirmChoices(){
  if(checkinInvite.active())return 'Vérifiez l’heure et la langue, puis cochez la case et appuyez sur Recevoir l’invitation.'
  if(phase!=='review'||pending()!==undefined||!contacts.ready(box))return 'Vérifiez vos choix.'
  return showEnd('finished')

 }
 function showEnd(which){
  for(const m of modules)if(m.visible)m.hide()
  phase=which;box.hidden=false
  $('main').classList.toggle('medonly',!spoken);$('main').classList.toggle('medvoice',spoken)
  const contact=phase==='contact',final=phase==='finished'
  const heading=contact?'Mes coordonnées':final?'Vos choix sont confirmés !':'Mon récapitulatif'
  $('#step').textContent=contact?'Mes coordonnées':'';if(!spoken){$('progress').hidden=true}
  box.innerHTML='<h2>'+heading+'</h2>'
  if(contact){
   button(box,'Voir mon récapitulatif →',route,'medok')
   contacts.render(box,true,false,contactChange)
   function contactChange(manual){
    if(!manual&&contacts.ready(box))return route()
    if(!manual)contacts.render(box,true,false,contactChange)
    return statusContact(manual)
   }
   function statusContact(manual){
    const text=contacts.tell(box)||'Coordonnées complètes. Ouvrez le récapitulatif avec parcours_bouygues action recapitulatif.'
    if(manual&&spoken)send(text)
    return text
   }
   button(box,'Revoir mes activités',()=>{home();return 'Retour à la sélection.'})
   focus();return 'Toutes les activités sont configurées. '+statusContact(false)
  }
  if(final){
   const next=document.createElement('section')
   next.className='nextSteps'
   next.innerHTML='<span aria-hidden="true">✓</span><h3>Et maintenant ?</h3><p>Si vous recevez une invitation de VYVA sur <strong>WhatsApp</strong>, confirmez votre participation dans le message.</p><p>Pour l’instant, aucune séance n’est programmée.</p>'
   box.append(next)
   if(list().includes(0)){
    box.querySelector('h2').textContent='Vos choix sont prêts'
    next.innerHTML='<h3>Enregistrement en attente</h3><p>Ouvrez votre lien d’invitation privé pour enregistrer vos appels. Aucun horaire n’a été envoyé à VYVA.</p>'
   }
   demoSave(box,next)
   button(box,'Revoir mes choix',()=>showEnd('review'))
   focus()
   return next.hidden?'Cochez la case puis appuyez sur Enregistrer mes préférences. Aucun appel activé.':box.querySelector('h2').textContent+' '+next.innerText+' Ne promettez aucun envoi.'
  }
  const notice=document.createElement('p')
  notice.textContent='Ouvrez une rubrique pour la modifier.'
  box.append(notice)
  for(const i of list()){
   const card=document.createElement('article')
   card.innerHTML='<h3><img alt="" src="'+topics[i][0]+'.svg">'+names[i]+'</h3>'
   const rows=modules[i].recap().split(' — ')
   for(const line of rows){const p=document.createElement('p');p.textContent=line;card.append(p)}
   const b=button(card,'Modifier',()=>open(i,true));b.dataset.activity=i;b.setAttribute('aria-label','Modifier · '+names[i])
   box.append(card)
  }
  personal.review(box,k=>{const message=prefs(k);if(spoken)send(message)},list().includes(0))
  contacts.render(box,true,true,()=>{})
  button(box.querySelector('.contactPanel'),'Modifier mes coordonnées',()=>showEnd('contact'))
  for(const node of box.querySelectorAll('article,.prefCard,.contactPanel')){
   wizard.fold(node,node.querySelector('h3,b').textContent)
   const image=node.querySelector('h3 img')
   if(image)node.parentNode.querySelector('summary').prepend(image.cloneNode())

  }
  const rows=[...box.querySelectorAll('.fold')]
  if(rows.length>4){
   const tabs=document.createElement('div')
   tabs.className='reviewTabs'
   const choose=info=>{
    rows.forEach(r=>r.hidden=!!r.querySelector('article')===info)
    for(const b of tabs.children)b.setAttribute('aria-pressed',String((b===tabs.lastChild)===info))
   }
   wizard.control(tabs,'Activités',()=>choose(false))
   wizard.control(tabs,'Mes informations',()=>choose(true))
   rows[0].before(tabs);choose(false)
  }
  if(!checkinInvite.render(box))button(box,'Confirmer mes choix',confirmChoices,'medok')
  button(box,'Revoir mes activités',()=>{home();return 'Retour à la sélection.'})
  focus()
  if(checkinInvite.active())return 'Vérifiez l’heure et la langue, puis cochez la case et appuyez sur Recevoir l’invitation. Aucun envoi par la voix.'
  return 'Récapitulatif affiché. '+list().map(i=>names[i]).join(', ')+'. Invitez à vérifier, modifier ou confirmer ensemble via parcours_bouygues. Ne relisez pas les coordonnées.'

 }
 function control(p){
  if(checkinInvite.locked())return 'Vérifiez votre WhatsApp. Ne déclenchez pas de nouvel envoi.'
  if(phase==='prefs')return personal.hint()
  if(p.action==='modifier'){
   const i=codes.indexOf(p.activite)
   if(list().includes(i))return open(i,true)
   return 'Choisissez une activité sélectionnée.'
  }
  if(!list().length||pending()!==undefined)return 'Terminez les activités avant le récapitulatif.'
  if(p.action==='coordonnees')return showEnd('contact')
  if(p.action==='recapitulatif')return route()
  if(p.action==='confirmer'&&phase==='review'&&contacts.ready(box))return confirmChoices()
  return 'Affichez le récapitulatif avant de confirmer.'
 }
 function voiceUpdate(i,p){
  if(checkinInvite.locked())return 'Vérifiez votre WhatsApp. Ne déclenchez pas de nouvel envoi.'
  spoken=true
  if(phase==='prefs')return personal.hint()
  if(p.action==='fermer'){
   const result=modules[i].update(p)
   if(i===0||!list().length)personal.reset(!list().length)
   if(!list().length){close();contacts.reset();return result}
   return route()
  }
  if(!modules[i].visible){
   if(modules[i].done&&p.action==='confirmer')return phase==='contact'?contacts.tell(box)||'Affichez le récapitulatif.':phase?'Activité déjà validée. Suivez la page actuelle.':active()>=0?intro(active()):route()
   open(i,modules[i].done)
  }
  const result=modules[i].update(p)
  if(i===0&&checkin.readyForReview&&!personal.hasContact){
   checkin.showReview()
   return prefs('proche')
  }
  if(modules[i].done)return route()
  return progress(i)+' · '+result
 }
 for(const [i,id] of ids.entries()){
  const b=$('#'+id)
  b.addEventListener('click',()=>{
   if(!modules[i].visible||!modules[i].done)return
   const msg=route()
   if(spoken)send(msg)
  })
 }
 return {beforeCheckReview,profileAction,decorate,control,voiceUpdate,home,get visible(){return !!phase},start(v){
  spoken=v
  if(phase==='prefs'){
   $('main').classList.toggle('medonly',!spoken);$('main').classList.toggle('medvoice',spoken)
   return personal.draw()
  }
  if(phase)return showEnd(phase)
  if(active()>=0){const i=active();modules[i].open(v);return intro(i)}
  return route()
 },connect(fn){send=fn},get pending(){return pending()}}
})()
