// Personal Advisor preview. Fixed choices only: no search, price, legal rule, free text or network call.
// Turn on only after the demo agent has the conseils_bouygues tool (see advisor-agent-proposal.md).
const advisorVoice=false
const advisor=(()=>{
 const country={fr:'France',es:'Espagne',de:'Allemagne',uk:'Royaume-Uni',pt:'Portugal',autre:'Autre pays'}
 const fields={
  sujet:['Ma demande','Sur quoi aimeriez-vous un avis ?',{comparer:'Comparer des offres',courrier:'Comprendre un courrier',arnaque:'Vérifier un message douteux',droits:'Connaître mes droits après un achat',logement:'Choisir une résidence ou une aide à domicile'}],
  produit:['À comparer','Que souhaitez-vous comparer ?',{telecom:'Téléphone et internet',energie:'Électricité et gaz',maison:'Équipement de la maison',voyage:'Un voyage'}],
  priorite:['Mes priorités','Qu’est-ce qui compte le plus pour vous ?',{prix:'Le coût total',simple:'La simplicité',libre:'Pas d’engagement',service:'Un bon service client'}],
  expediteur:['Expéditeur','Qui vous a écrit ?',{administration:'Une administration',banque:'Une banque ou une assurance',fournisseur:'Un fournisseur',inconnu:'Je ne sais pas'}],
  besoin:['Mon besoin','Que voulez-vous savoir en premier ?',{sens:'Ce que dit le courrier',date:'S’il y a une date limite',contact:'Qui contacter'}],
  fait:['Situation','Dans cet exemple, avez-vous déjà réagi au message ?',{rien:'Non, pas encore',lien:'J’ai ouvert le lien',donnees:'J’ai donné des informations',argent:'J’ai envoyé de l’argent'}],
  recu:['Message reçu','Comment l’avez-vous reçu ?',{sms:'Par SMS',email:'Par e-mail',appel:'Par téléphone',courrier:'Par courrier'}],
  achat:['Mon achat','Où avez-vous acheté ?',{internet:'Sur internet',magasin:'En magasin',domicile:'Chez moi, à un vendeur',telephone:'Par téléphone'}],
  souci:['Le problème','Que se passe-t-il ?',{avis:'J’ai changé d’avis',panne:'Le produit ne marche pas',facture:'La facture m’étonne'}],
  aide:['Solution','Quelle solution envisagez-vous ?',{residence:'Une résidence avec services',ehpad:'Une maison de retraite médicalisée',domicile:'Une aide à domicile'}],
  critere:['Mes critères','Qu’est-ce qui compte le plus ?',{proches:'Être près de mes proches',budget:'Mon budget',acces:'Un lieu facile d’accès',vie:'Les activités et les rencontres'}],
  pays:['Pays concerné','Quel pays est concerné ?',country],
  suite:['Pour la suite','Qu’est-ce qui vous aiderait ensuite ?',{questions:'Des questions à poser',resume:'Un résumé écrit',concierge:'Un relais vers la conciergerie'}]
 }
 const groups={
  comparer:['produit','priorite','pays','suite'],
  courrier:['expediteur','besoin','pays','suite'],
  arnaque:['fait','recu'],
  droits:['achat','souci','pays','suite'],
  logement:['aide','critere','pays','suite']
 }
 const examples={
  comparer:'Partons de ce que vous avez aujourd’hui. Je vous présente deux ou trois offres sur la même durée, avec leur coût total et leurs limites.',
  courrier:'Qui vous écrit, et voyez-vous une date ? Regardons d’abord s’il y a un délai, puis ce qui vous est demandé.',
  arnaque:'N’utilisez ni le lien ni le numéro du message. Ne donnez aucune information. Cherchez vous-même le site ou le numéro officiel.',
  droits:'Je cherche la règle sur un site officiel du pays concerné, puis je vous donne ma source et la date de vérification.',
  logement:'Parlons de l’aide souhaitée. Je vous présente deux ou trois possibilités, puis je vous conseille une visite avec une personne de confiance.'
 }
 const urgent='Si cela vous arrive vraiment, n’attendez pas : cessez tout échange et appelez votre banque au numéro imprimé sur votre carte.'
 const notice='Exemple de démonstration. Aucune recherche n’est faite et aucune offre n’est vérifiée. VYVA ne remplace pas un avocat ni un conseiller financier.'
 const box=document.createElement('div')
 box.id='conseil';box.hidden=true;$('main').append(box)
 let d={},done=false,edit='',voice=false,notify=()=>{}
 const multi=k=>k==='priorite'||k==='critere'
 const active=x=>['sujet',...(groups[x.sujet]||[])]
 const next=()=>active(d).find(k=>!d[k]?.length)||'ok'
 const label=k=>fields[k][0]
 const ask=k=>k==='ok'?'Voici comment VYVA pourrait vous aider':fields[k][1]
 const value=k=>[].concat(d[k]).map(v=>fields[k][2][v]).join(', ')
 const filled=()=>active(d).filter(k=>d[k]?.length)
 const recap=()=>filled().map(k=>label(k)+' · '+value(k)).join(' — ')
 const atRisk=()=>d.sujet==='arnaque'&&['donnees','argent'].includes(d.fait)
 const example=()=>examples[d.sujet]||''
 function info(){
  const k=next(),warning=atRisk()?urgent+' ':''
  if(!advisorVoice)return warning+'Conseils personnalisés se remplit uniquement à l’écran. Invitez à toucher un choix puis Continuer. N’utilisez aucun outil pour cette activité. Ne donnez aucun prix, offre ou règle de droit. Question affichée : '+ask(k)
  return warning+(done?'Demande confirmée. Aucune recherche effectuée.':ask(k)+' '+JSON.stringify(fields[k]?.[2]||{}))+' '+JSON.stringify(d)
 }
 function apply(p){
  const x={...d}
  for(const k of Object.keys(fields)){
   if(p[k]==null||p[k]===''||!active(x).includes(k))continue
   const list=[...new Set(Array.isArray(p[k])?p[k]:String(p[k]).split(',').map(s=>s.trim()))]
   if(list.some(v=>!Object.hasOwn(fields[k][2],v))||(!multi(k)&&list.length!==1))return fields[k][1]+' '+JSON.stringify(fields[k][2])
   x[k]=multi(k)?list:list[0]
  }
  for(const k of Object.keys(x))if(!active(x).includes(k))delete x[k]
  const changed=JSON.stringify(x)!==JSON.stringify(d)
  if(changed)done=false
  d=x
  if(!changed&&p.action==='confirmer'&&next()==='ok')done=true
  return ''
 }
 function draw(){
  const k=edit||next(),ok=k==='ok'
  const chips=ok?'':(multi(k)?'<small>Plusieurs choix possibles</small><br>':'')+Object.entries(fields[k][2]).map(([v,t])=>'<button type="button" data-v="'+v+'" aria-pressed="'+[].concat(d[k]).includes(v)+'">'+t+'</button>').join('')
  box.innerHTML='<div class="medtop"><img alt="" src="advisor.svg">Conseils personnalisés</div><h2>'+ask(k)+'</h2>'+
   (atRisk()?'<p class="advisorAlert" role="alert">'+urgent+'</p>':'')+
   (ok?'<blockquote class="advisorExample">« '+example()+' »</blockquote><p class="advisorNote">'+notice+'</p>':'<div class="medrow current">'+chips+'</div>')+
   (k==='sujet'?'<p class="advisorNote">Choisissez un exemple. Ne donnez jamais de mot de passe, de code ou de numéro de carte.</p>':'')+
   '<div role="alert" id="adError"></div>'+
   '<button type="button" class="medok" data-next>'+(ok?'Confirmer mes choix':'Continuer →')+'</button>'+
   '<div class="bcReview">'+filled().map(a=>'<button type="button" data-edit="'+a+'">'+label(a)+' · '+value(a)+' <span>Modifier</span></button>').join('')+'</div>'+
   (voice?'':'<button type="button" data-exit>Retour aux activités</button>')
  journey.decorate(box,ok)
  wizard.single(box,k,active(d))
 }
 function hide(){box.hidden=true;voice=false;$('main').classList.remove('medonly','medvoice')}
 function reset(){if(!box.hidden)hide();d={};edit='';done=false}
 function open(spoken){
  for(const m of [checkin,brain,med,health,concierge,wellness])if(m.visible)m.hide()
  topicsChosen.delete(topics.length);topicsChosen.add(6);voice=spoken;if(box.hidden)edit='';box.hidden=false
  $('main').classList.toggle('medonly',!voice);$('main').classList.toggle('medvoice',voice)
  if(!voice){$('#step').textContent='Conseils personnalisés';$('progress').hidden=true}
  draw()
 }
 function update(p){
  if(p.action==='fermer'){topicsChosen.delete(6);reset();return 'Conseils personnalisés fermé.'}
  if(box.hidden)open(true)
  if(p.activites)for(const v of p.activites.split(',')){const i=['discussion','memoire','medicaments','sante','concierge','bien_etre'].indexOf(v.trim());if(i>=0)topicsChosen.add(i)}
  const err=apply(p)
  if(err){$('#adError').textContent=err;return err}
  edit='';draw();return info()
 }
 function sync(){if(voice)notify('Conseils personnalisés. Modification manuelle. '+info())}
 box.onclick=e=>{
  const b=e.target.closest('button');if(!b)return
  const k=edit||next()
  if(b.hasAttribute('data-exit')){hide();page=0;editing=false;show();return}
  if(b.dataset.edit){done=false;edit=b.dataset.edit;draw();sync();return}
  if(b.hasAttribute('data-next')){
   if(k!=='ok'&&!d[k]?.length){$('#adError').textContent='Faites votre choix pour continuer.';return}
   if(k==='ok')done=true
   edit='';draw();if(!done)sync();return
  }
  let v=b.dataset.v
  if(!v)return
  if(multi(k)){const set=new Set(d[k]);if(set.has(v))set.delete(v);else set.add(v);v=[...set]}
  if(Array.isArray(v)&&!v.length){delete d[k];done=false}else apply({[k]:v})
  edit=k;draw()
  if(!multi(k))sync()
  box.querySelector('[data-v="'+b.dataset.v+'"]')?.focus({preventScroll:true})
 }
 return {revise(){done=false},open,hide,reset,update,info,recap,example,notice,warning:()=>atRisk()?urgent:'',connect:fn=>notify=fn,get visible(){return !box.hidden},get done(){return done}}
})()
