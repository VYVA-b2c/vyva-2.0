// Enable only after the backend, webhook and all Utility templates are ready.
const wellnessScheduling=false
const wellnessCatalog=[
  ['garden','Respiration guidée','voix','Suivez une voix qui donne le rythme du souffle.','assis'],
  ['relax','Relaxation','voix','Accordez-vous une pause pour relâcher les tensions.','assis'],
  ['ground','Méditation guidée','voix','Portez votre attention sur les sensations du moment.','assis'],
  ['seated-tai-chi','Tai-chi assis','voix','Des gestes lents des bras, guidés à la voix.','assis'],
  ['seated-yoga','Yoga sur chaise','voix','Des mouvements guidés en position assise.','assis'],
  ['morning','Réveil en douceur','voix','Commencez la journée par quelques gestes simples.','assis'],
  ['evening','Détente du soir','voix','Terminez la journée par une pause calme.','assis'],
  ['tai-chi','Tai-chi','ecran','Suivez les gestes et les déplacements de poids en vidéo.','appui'],
  ['chair-yoga','Yoga sur chaise','ecran','Suivez une série de mouvements sur une chaise.','assis'],
  ['seated-strength','Renforcement assis','ecran','Des mouvements de renforcement en position assise.','assis'],
  ['calm-breathing','Respiration calme','ecran','Suivez les repères visuels pour respirer à votre rythme.'],
  ['shoulder-release','Détente des épaules','ecran','Une courte séquence pour les épaules.'],
  ['ankle-mobility','Mobilité des chevilles','ecran','Des mouvements de chevilles à suivre pas à pas.'],
  ['sit-to-stand','Se lever et se rasseoir','ecran','Un enchaînement entre position assise et debout.','appui'],
  ['heel-raises','Élévation des talons','ecran','Une démonstration debout avec appui.','appui'],
  ['wall-push-ups','Pompes au mur','ecran','Des mouvements de bras en appui contre un mur.','appui'],
  ['chest-opener','Ouverture de la poitrine','ecran','Un mouvement guidé du haut du corps.'],
  ['side-steps','Pas latéraux','ecran','De petits déplacements sur le côté.','appui'],
  ['hand-breathing','Respiration avec les mains','ecran','Associez le souffle aux gestes des mains.']
 ]
const wellness=practiceWizard({
 modes:{voix:'Guidé par la voix',ecran:'Sur écran',duo:'Les deux'},
 labels:{mode:'Format',position:'Position',jeux:'Exercices',rythme:'Rythme',duree:'Durée'},
 questions:{mode:'Comment souhaitez-vous pratiquer ?',position:'Dans quelle position ?',jeux:'Quels exercices vous tentent ?',rythme:'À quel rythme ?',duree:'Quelle durée par séance ?',jours:'Quels jours vous conviennent ?',canal:'Comment préférez-vous être prévenu ?'},
 choices:{
  position:{assis:'En position assise',appui:'Debout avec appui',mixte:'Les deux'},
  rythme:{doux:'Très doux',modere:'Doux',tonique:'Dynamique'},
  duree:{5:'5 minutes',10:'10 minutes',15:'15 minutes',20:'20 minutes',30:'30 minutes'}
 },
 exercises:wellnessCatalog
})

function wellnessHeard(sentence){
 const simplify=s=>s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g,'').replace(/[^a-z0-9]+/g,' ').trim()
 const msg=simplify(sentence)
 if(!wellness.visible){
  if(!journey.visible&&page===0&&/^(?:je (?:choisis|veux|voudrais) (?:le )?)?(?:bien etre|wellness|tai chi|yoga sur chaise)$/.test(msg)){
   topicsChosen.delete(topics.length);topicsChosen.add(5)
   return journey.start(true)
  }
  return ''
 }
 const holder=$('#wellness'),key=holder.dataset.screen
 const click=b=>{b?.click();return wellness.visible?wellness.info():'Suivez le récapitulatif.'}
 if(/^(continuer|suivant|suivante|c est tout|je confirme|terminer)$/.test(msg))return click(holder.querySelector('[data-next]'))
 if(msg==='retour')return click(holder.querySelector('.wizback'))
 if(key==='ok')return 'Vérifiez votre programme avant de le valider.'
 const options=[...holder.querySelectorAll('button[data-v]')].filter(b=>!b.disabled)
 const aliases={mode:{voix:['a voix haute','par la voix','voix','audio'],ecran:['ecran','video']},position:{assis:['assis','assise','sur une chaise'],appui:['debout']},canal:{appel:['telephone','appel','par telephone'],whatsapp:['par whatsapp']}}
 let answer=msg.replace(/^(je prefere |je voudrais |je choisis |je veux |plutot )/,'')
 if(['duree','tentatives','delai','heure','fin'].includes(key))answer=answer.replace(/\b(une|deux|trois|quatre|cinq|dix|quinze|vingt|trente)\b/g,n=>({une:1,deux:2,trois:3,quatre:4,cinq:5,dix:10,quinze:15,vingt:20,trente:30})[n])
 if(key==='fin'&&['sans fin','sans date de fin','jusqu a ce que j arrete'].includes(answer))return journey.voiceUpdate(5,{fin:'sans_fin'})
 if(key==='jours'&&/^(lundi|mardi|mercredi|jeudi|vendredi|samedi|dimanche)( (et )?(lundi|mardi|mercredi|jeudi|vendredi|samedi|dimanche))+$/.test(answer))return journey.voiceUpdate(5,{jours:answer.split(' ').map(d=>['','lundi','mardi','mercredi','jeudi','vendredi','samedi','dimanche'].indexOf(d)).filter(n=>n>0).join('')})
 if(key==='jeux'&&/^(sur ecran|a voix haute|voix)$/.test(answer))return click(holder.querySelector('[data-mode="'+(answer==='sur ecran'?'ecran':'voix')+'"]'))
 if(key==='jeux'&&answer==='voir plus')return click(holder.querySelector('[data-more]'))
 if(key==='jours'&&answer==='choisir mes jours')return click(holder.querySelector('.chooseDays'))
 if(key==='heure'||key==='debut'||key==='fin'){
  const t=answer.match(/^(?:a )?(\d{1,2})(?: ?h(?:eures?)?| ) ?(\d{1,2})?$/)
  const v=key==='heure'&&t?t[1].padStart(2,'0')+':'+(t[2]||'00').padStart(2,'0'):key!=='heure'&&/^\d{4}-\d\d-\d\d$/.test(sentence)?sentence:''
  if(v)return journey.voiceUpdate(5,{[key]:v})
 }
 const match=options.find(b=>simplify(b.firstElementChild?.textContent||b.textContent)===answer||aliases[key]?.[b.dataset.v]?.includes(answer))
 if(!match)return wellness.info()
 if(key==='jours'&&(match.hidden||!match.getClientRects().length))holder.querySelector('.chooseDays')?.click()
 const multi=key==='jeux'||key==='jours'&&/^\d$/.test(match.dataset.v)
 if(multi&&match.getAttribute('aria-pressed')==='true')return wellness.info()
 click(match)
 if(!multi&&holder.dataset.screen===key)return click(holder.querySelector('[data-next]'))
 return wellness.info()+' Dites continuer pour passer à la suite.'
}
