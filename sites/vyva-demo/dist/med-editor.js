const retryChoices={'1':'Ne pas rappeler','2':'Réessayer 1 fois','3':'2 fois','4':'3 fois','5':'4 fois'}
const retryWait={'10':'10 minutes','15':'15 minutes','30':'30 minutes'}
const retryAsk='Si vous ne répondez pas, combien de fois souhaitez-vous que je réessaie, de zéro à quatre ?'
const waitAsk='Combien de temps entre deux appels ?'
function retryLabel(n){return n==='1'?'Ne pas rappeler':'Réessayer '+(n-1)+' fois'}
function updateRetries(x,p){
 if(p.tentatives!=null&&p.tentatives!==''){
  if(!Object.hasOwn(retryChoices,p.tentatives))return 'Choisissez de zéro à quatre relances.'
  x.tentatives=String(p.tentatives)
 }
 if(x.tentatives==='1')delete x.delai
 else if(p.delai!=null&&p.delai!==''){
  if(!Object.hasOwn(retryWait,p.delai))return 'Choisissez 10, 15 ou 30 minutes.'
  if(x.tentatives)x.delai=String(p.delai)
 }
}
// Manual medication records stay in memory until the user explicitly requests confirmation.
const med=(()=>{
const lexicon = {
 en:["My medicines","Which medicine?","Medicine name","Type the name on the pack","Dosage","As written on your prescription","Instructions (optional)","How often?","Every day","Weekdays","Weekends","Choose days","Every few days","Every … days","Starting on","At what time?","Local time","Add a time","Remove","Save medicine","Add another medicine","Edit","Continue","Back","Activities","Spain · AEMPS CIMA","Or enter the name yourself.","Use different times.","Your trial covers four different reminder times. Medicines at the same time share one reminder.","Your plan supports six different reminder times.","Check your medicines","WhatsApp reminders won’t show medicine names or doses.","Every {n} days from {date}","Please use the on-screen form for medicines.","Enter a name and dosage.","Choose a day or check the start date and interval.","Choose a time for each reminder.","Cancel","Your first reminder must fall within the next seven days.","Remove this medicine?","Choose up to six times.","No match. You can keep the name you typed."],
 fr:["Mes médicaments","Quel médicament ?","Nom du médicament","Nom indiqué sur la boîte","Posologie","Comme indiqué sur votre ordonnance","Consignes (facultatif)","À quelle fréquence ?","Tous les jours","Du lundi au vendredi","Le week-end","Choisir les jours","À intervalles réguliers","Intervalle en jours","À partir du","À quelle heure ?","Heure locale","Ajouter une heure","Supprimer","Enregistrer ce médicament","Ajouter un médicament","Modifier","Continuer","Retour","Activités","Espagne · AEMPS CIMA","Vous pouvez aussi saisir le nom vous-même.","Choisissez des heures différentes.","Votre essai inclut quatre horaires distincts. Un seul rappel regroupe les médicaments prévus à la même heure.","Votre abonnement inclut six horaires distincts.","Vérifiez vos médicaments","Les rappels WhatsApp ne précisent ni le nom ni la dose.","Tous les {n} jours à partir du {date}","Utilisez le formulaire à l’écran pour vos médicaments.","Indiquez le nom et la posologie.","Choisissez un jour ou vérifiez la date et l’intervalle.","Indiquez une heure pour chaque rappel.","Annuler","Le premier rappel doit avoir lieu dans les sept prochains jours.","Supprimer ce médicament ?","Choisissez jusqu’à six horaires.","Aucun résultat. Vous pouvez garder le nom saisi."],
 es:["Mis medicamentos","¿Qué medicamento?","Nombre del medicamento","Nombre que figura en el envase","Dosis","Tal como aparece en la receta","Instrucciones (opcional)","¿Con qué frecuencia?","Todos los días","De lunes a viernes","Fines de semana","Elegir días","Cada varios días","Intervalo en días","A partir del","¿A qué hora?","Hora local","Añadir hora","Eliminar","Guardar medicamento","Añadir otro medicamento","Editar","Continuar","Atrás","Actividades","España · AEMPS CIMA","También puedes escribir el nombre manualmente.","Elige horas diferentes.","Tu prueba incluye cuatro horarios distintos. Los medicamentos de la misma hora comparten un recordatorio.","Tu suscripción incluye seis horarios distintos.","Revisa tus medicamentos","Los avisos de WhatsApp no muestran nombres ni dosis.","Cada {n} días a partir del {date}","Usa el formulario de la pantalla para los medicamentos.","Indica el nombre y la dosis.","Elige un día o revisa la fecha y el intervalo.","Indica la hora de cada recordatorio.","Cancelar","El primer aviso debe ser en los próximos siete días.","¿Eliminar este medicamento?","Elige hasta seis horarios.","Sin resultados. Puedes conservar el nombre escrito."],
 de:["Meine Medikamente","Welches Medikament?","Name des Medikaments","Name auf der Packung","Dosierung","Wie auf Ihrem Rezept angegeben","Hinweise (optional)","Wie oft?","Jeden Tag","Montag bis Freitag","Am Wochenende","Tage auswählen","Alle paar Tage","Abstand in Tagen","Ab dem","Um wie viel Uhr?","Ortszeit","Uhrzeit hinzufügen","Entfernen","Medikament speichern","Weiteres Medikament hinzufügen","Bearbeiten","Weiter","Zurück","Aktivitäten","Spanien · AEMPS CIMA","Sie können den Namen auch selbst eingeben.","Wählen Sie unterschiedliche Uhrzeiten.","Im Test sind vier verschiedene Uhrzeiten möglich. Für mehrere Medikamente zur selben Zeit erhalten Sie eine Erinnerung.","Ihr Abo umfasst sechs verschiedene Uhrzeiten.","Medikamente prüfen","WhatsApp-Erinnerungen enthalten weder Medikamentennamen noch Dosierungen.","Alle {n} Tage ab {date}","Bitte nutzen Sie für Medikamente das Formular auf dem Bildschirm.","Geben Sie Name und Dosierung ein.","Wählen Sie einen Tag oder prüfen Sie Datum und Abstand.","Geben Sie für jede Erinnerung eine Uhrzeit ein.","Abbrechen","Die erste Erinnerung muss innerhalb der nächsten sieben Tage liegen.","Dieses Medikament entfernen?","Wählen Sie bis zu sechs Uhrzeiten.","Kein Treffer. Sie können den eingegebenen Namen behalten."],
 pt:["Os meus medicamentos","Qual é o medicamento?","Nome do medicamento","Nome indicado na embalagem","Dose","Como indicado na receita","Instruções (opcional)","Com que frequência?","Todos os dias","De segunda a sexta","Fins de semana","Escolher dias","A cada vários dias","Intervalo em dias","A partir de","A que horas?","Hora local","Adicionar hora","Remover","Guardar medicamento","Adicionar outro medicamento","Editar","Continuar","Voltar","Atividades","Espanha · AEMPS CIMA","Também pode escrever o nome manualmente.","Escolha horas diferentes.","O período experimental inclui quatro horários diferentes. Os medicamentos à mesma hora partilham um lembrete.","A sua subscrição inclui seis horários diferentes.","Reveja os seus medicamentos","Os lembretes do WhatsApp não mostram nomes nem doses.","A cada {n} dias a partir de {date}","Use o formulário no ecrã para os medicamentos.","Indique o nome e a dose.","Escolha um dia ou verifique a data e o intervalo.","Indique uma hora para cada lembrete.","Cancelar","O primeiro lembrete deve ocorrer nos próximos sete dias.","Remover este medicamento?","Escolha até seis horários.","Sem resultados. Pode manter o nome indicado."]
}
 const box=document.createElement('div')
 box.id='med';box.hidden=true
 $('main').append(box)
 const blank=()=>({name:'',dosage:'',instructions:'',frequency:'',days:'',times:[''],interval:'',start:vyvaZone.day(new Date())})
 let scheduleCurrent=false,pending=[],records=[],draft,index=-1,stage=0,done=false,visible=false,spoken=false
 const language=()=>window.onboardingLanguage||'fr'
 const t=i=>(lexicon[language()]||lexicon.en)[i]
 const paid=()=>location.hash==='#account-activities'&&window.accountProfile?.paidMed
 const presets=['1234567','12345','67']
 const weekdays=()=>Array.from({length:7},(_,i)=>new Intl.DateTimeFormat(language(),{weekday:'short',timeZone:'UTC'}).format(Date.UTC(2024,0,i+1)))
 const normalize=s=>s.normalize('NFD').replace(/\p{M}/gu,'').trim().toLowerCase()
 let chosenMarket
 const lists={}
 const translate=values=>values.split('|')[['en','fr','es','de','pt'].indexOf(language())]||values.split('|')[0]
 const forms=[
   'comprimidos efervescentes|comprime effervescent|Effervescent tablets|Comprimés effervescents|Comprimidos efervescentes|Brausetabletten|Comprimidos efervescentes',
   'comprimidos recubiertos con pelicula|comprime pellicule|Film-coated tablets|Comprimés pelliculés|Comprimidos recubiertos con película|Filmtabletten|Comprimidos revestidos por película',
   'comprimidos|comprime|Tablets|Comprimés|Comprimidos|Tabletten|Comprimidos',
   'capsulas duras|gelule|Hard capsules|Gélules|Cápsulas duras|Hartkapseln|Cápsulas duras',
   'capsulas blandas|capsule molle|Soft capsules|Capsules molles|Cápsulas blandas|Weichkapseln|Cápsulas moles',
   'comprimidos de liberacion prolongada|comprime a liberation prolongee|Prolonged-release tablets|Comprimés à libération prolongée|Comprimidos de liberación prolongada|Retardtabletten|Comprimidos de libertação prolongada',
   'comprimidos bucodispersables|comprime orodispersible|Orodispersible tablets|Comprimés orodispersibles|Comprimidos bucodispersables|Schmelztabletten|Comprimidos orodispersíveis',
   'comprimidos gastrorresistentes|comprime gastro-resistant|Gastro-resistant tablets|Comprimés gastro-résistants|Comprimidos gastrorresistentes|Magensaftresistente Tabletten|Comprimidos gastrorresistentes',
   'capsulas duras gastrorresistentes|gelule gastro-resistante|Gastro-resistant capsules|Gélules gastro-résistantes|Cápsulas duras gastrorresistentes|Magensaftresistente Hartkapseln|Cápsulas gastrorresistentes',
   'solucion oral|solution buvable|Oral solution|Solution buvable|Solución oral|Lösung zum Einnehmen|Solução oral',
   'solucion inyectable|solution injectable|Solution for injection|Solution injectable|Solución inyectable|Injektionslösung|Solução injetável',
   'solucion inyectable en jeringa precargada|solution injectable en seringue preremplie|Solution for injection in a pre-filled syringe|Solution injectable en seringue préremplie|Solución inyectable en jeringa precargada|Injektionslösung in einer Fertigspritze|Solução injetável em seringa pré-cheia',
   'solucion para perfusion|solution pour perfusion|Solution for infusion|Solution pour perfusion|Solución para perfusión|Infusionslösung|Solução para perfusão',
   'jarabe|sirop|Syrup|Sirop|Jarabe|Sirup|Xarope',
   'crema|creme|Cream|Crème|Crema|Creme|Creme',
   'pomada|pommade|Ointment|Pommade|Pomada|Salbe|Pomada',
   'comprimidos ranurados|comprime secable|Scored tablets|Comprimés sécables|Comprimidos ranurados|Tabletten mit Bruchkerbe|Comprimidos com ranhura',
   'comprimidos recubiertos con pelicula ranurados|comprime pellicule secable|Scored film-coated tablets|Comprimés pelliculés sécables|Comprimidos recubiertos con película ranurados|Filmtabletten mit Bruchkerbe|Comprimidos revestidos por película com ranhura'
 ].map(row=>row.split('|'))
 function describe(name,country){
   const fr=country==='FR'
   const raw=fr?name.trim():name.trim().replace(/ EFG$/i,'')
   const key=normalize(raw)
   for(const [esTerm,frTerm,...labels] of forms){
     const suffix=fr?', '+frTerm:' '+esTerm
     if(!key.endsWith(suffix))continue
     const title=raw.slice(0,-suffix.length).replace(/\b[A-Z]{4,}\b/g,w=>w[0]+w.slice(1).toLowerCase()).replace(/(\d\s*)(MG|G|ML)\b/g,(_,n,u)=>n+u.toLowerCase())
     if(title)return [title,translate(labels.join('|'))]
   }
   return [name,'']
 }
 function shown(record){
   return record.market?describe(record.name,record.market).filter(Boolean).join(' · '):record.name
 }
 function initialMarket(){
   const phone=contacts.phone?.()||''
   if(phone.startsWith('+33'))return 'FR'
   if(phone.startsWith('+34'))return 'ES'
   if(vyvaZone.id==='Europe/Paris')return 'FR'
   if(['Europe/Madrid','Atlantic/Canary','Africa/Ceuta'].includes(vyvaZone.id))return 'ES'
   return ''
 }
 function el(parent,tag,text='',cls=''){
   const n=document.createElement(tag);n.className=cls;n.textContent=text;parent.append(n);return n
 }
 function button(parent,text,action,cls=''){
   const b=el(parent,'button',text,cls);b.type='button';b.onclick=action;return b
 }
 function input(parent,key,label,type='text',limit=180){
   const wrap=el(parent,'label','','rxField')
   el(wrap,'span',label)
   const field=el(wrap,'input')
   field.type=type;field.value=draft[key];field.maxLength=limit;field.autocomplete='off'
   field.spellcheck=false;field.dataset.rx=key
   field.oninput=()=>{draft[key]=field.value;clear()}
   return field
 }
 function clear(){box.querySelector('.rxError')?.replaceChildren()}
 function error(i){
   const node=box.querySelector('.rxError');node.textContent=t(i);node.focus()
 }
 function begin(i=-1){
   scheduleCurrent=false;index=i;draft=i<0?blank():structuredClone(records[i]);go(0)
 }
 function go(n){stage=n;draw();wizard.top(box)}
 function identity(panel){
   if(index<0&&!scheduleCurrent)medicineScan.attach(panel,{
     translate,button,el,
     canStart:()=>!draft.name&&!draft.dosage&&!draft.instructions,
     remaining:()=>12-records.length-pending.length,
     accept:values=>{
       const additions=values.map(value=>({...blank(),...value}))
       draft=additions.pop();pending.push(...additions);draw()
       box.querySelector(draft.dosage?'.rxNext':'[data-rx=dosage]').focus()
     }
   })
   for(const [i,item] of pending.entries()){
     const row=el(panel,'div','','rxCard')
     el(row,'strong',shown(item)+' · '+item.dosage)
     const tools=el(row,'div','','rxWrap')
     button(tools,t(21),()=>{
       if(!draft.name&&!draft.dosage&&!draft.instructions)pending.splice(i,1)
       else if(!draft.name.trim()||!draft.dosage.trim())return error(34)
       else pending[i]=draft
       draft=item;go(0)
       panelFocus()
     })
     button(tools,t(18),()=>{if(confirm(t(39))){pending.splice(i,1);draw()}})
   }
   const region=el(panel,'label','','rxCountry')
   el(region,'span',translate('Medicine from|Médicament de|Medicamento de|Arzneimittel aus|Medicamento de'))
   const country=el(region,'select')
   const countries={ES:translate('Spain|Espagne|España|Spanien|Espanha'),FR:translate('France|France|Francia|Frankreich|França')}
   for(const [code,label] of Object.entries({'':translate('Both countries|Les deux pays|Ambos países|Beide Länder|Ambos os países'),...countries}))el(country,'option',label).value=code
   country.value=draft.market??chosenMarket??initialMarket()
   const field=input(panel,'name',t(2))
   field.placeholder=t(3)
   const results=el(panel,'div','','rxMatches')
   const source=el(panel,'div','','rxOrigin')
   source.setAttribute('aria-live','polite')
   const origin=code=>code==='FR'?'France · Base de données publique des médicaments · 30/11/2026':t(25)
   function selected(){
     if(!draft.market)return
     const [title,form]=describe(draft.name,draft.market)
     field.value=title
     source.replaceChildren()
     if(form)el(source,'strong',form)
     const details=el(source,'details')
     el(details,'summary',translate('Name on pack|Nom sur la boîte|Nombre en el envase|Packungsname|Nome na embalagem'))
     el(details,'div',draft.name)
     el(details,'small',origin(draft.market))
   }
   selected()
   field.onfocus=()=>{if(draft.market){field.value=draft.name;field.select()}}
   field.onblur=()=>{if(draft.market)field.value=describe(draft.name,draft.market)[0]}
   field.addEventListener('keydown',e=>{if(e.key==='Escape'){results.replaceChildren();if(!draft.market)source.textContent=''}})
   function search(){
     const q=normalize(field.value)
     results.replaceChildren();source.textContent=''
     if(q.length<2)return
     const markets=country.value?[country.value]:['ES','FR']
     const groups=markets.map(code=>{
       const data=code==='FR'?window.vyvaFrenchNames:window.vyvaMedicineNames
       if(!data)return []
       lists[code]??=data.filter(name=>name.length<=180&&!/[\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]/u.test(name)).map(name=>[name,normalize(name)])
       return lists[code].filter(([,k])=>k.startsWith(q)).slice(0,5).map(([name])=>({name,code}))
     })
     const matches=Array.from({length:5},(_,i)=>groups.map(group=>group[i])).flat().filter(Boolean).slice(0,5)
     source.textContent=matches.length?markets.map(origin).join(' · '):t(41)
     for(const {name,code} of matches){
       const [title,form]=describe(name,code)
       const option=button(results,title,()=>{
         draft.name=name;draft.market=chosenMarket=country.value=code
         results.replaceChildren();selected()
         panel.querySelector('[data-rx=dosage]').focus()
       })
       option.title=name
       if(form||!country.value)el(option,'small',[form,!country.value&&countries[code]].filter(Boolean).join(' · '))
     }
   }
   country.onchange=()=>{
     chosenMarket=country.value
     if(draft.market){field.value=draft.name;delete draft.market}
     search()
   }
   field.addEventListener('input',()=>{delete draft.market;search()})
   input(panel,'dosage',t(4),'text',100).placeholder=t(5)
   input(panel,'instructions',t(6),'text',320)
   if(index<0&&records.length+pending.length<11){
     button(panel,'+ '+t(20),()=>{
       if(!draft.name.trim()||!draft.dosage.trim())return error(34)
       if(scheduleCurrent)pending.unshift(draft);else pending.push(draft)
       scheduleCurrent=false;draft=blank();draw();panelFocus()
     },'rxAdd')
   }
   if(pending.length)button(panel,t(18),()=>{
     if((draft.name||draft.dosage||draft.instructions)&&!confirm(t(39)))return
     draft=pending.pop();draw();panelFocus()
   })
 }
 function panelFocus(){
   box.querySelector('[data-rx=name]').focus()
 }
 function frequency(panel){
   const grid=el(panel,'div','','rxOptions')
   for(const [i,id] of [...presets,'custom','interval'].entries()){
     const btn=button(grid,t(8+i),()=>{
       draft.frequency=id;draft.days=presets.includes(id)?id:''
       draw();box.querySelector('.rxOptions [aria-pressed=true]').focus()
     })
     btn.setAttribute('aria-pressed',String(draft.frequency===id))
   }
   if(draft.frequency==='custom'){
     const list=el(panel,'div','','rxWrap')
     weekdays().forEach((label,i)=>{
       const d=String(i+1)
       const btn=button(list,label,()=>{
         draft.days=draft.days.includes(d)?draft.days.replace(d,''):[...draft.days,d].sort().join('')
         btn.setAttribute('aria-pressed',String(draft.days.includes(d)));clear()
       })
       btn.setAttribute('aria-pressed',String(draft.days.includes(d)))
     })
   }else if(draft.frequency==='interval'){
     const n=input(panel,'interval',t(13)+' (2–90)','number')
     n.min=2;n.max=90
     input(panel,'start',t(14),'date').min=vyvaZone.day(new Date())
   }
 }
 function times(panel){
   const group=el(panel,'div','','rxTimes')
   vyvaZone.picker(group,()=>draw())
   const quick=el(group,'div','','rxWrap rxQuick')
   for(const time of ['08:00','12:00','18:00','21:00']){
     const b=button(quick,time,()=>{
       const pos=draft.times.indexOf('')
       if(pos!==-1)draft.times[pos]=time
       else if(draft.times.length<6)draft.times.push(time)
       draw()
     })
     b.disabled=draft.times.includes(time)||draft.times.length===6&&!draft.times.includes('')
     b.setAttribute('aria-pressed',String(draft.times.includes(time)))
   }
   draft.times.forEach((v,i)=>{
     const row=el(group,'div','','rxTime')
     const field=el(row,'input');field.type='time';field.value=v
     field.setAttribute('aria-label',t(16)+' '+(i+1))
     field.oninput=()=>{draft.times[i]=field.value;clear()
       for(const b of quick.children){const selected=draft.times.includes(b.textContent);b.disabled=selected||draft.times.length===6&&!draft.times.includes('');b.setAttribute('aria-pressed',String(selected))}
     }
     if(draft.times.length>1)button(row,t(18),()=>{draft.times.splice(i,1);draw()})
   })
   if(draft.times.length<6)button(group,'+ '+t(17),()=>{draft.times.push('');draw();box.querySelector('.rxTime:last-of-type input')?.focus()})
   el(panel,'small',t(paid()?29:28))
 }
 function summary(r){
   const preset=presets.indexOf(r.days)
   const freq=r.frequency==='interval'?t(32).replace('{n}',r.interval).replace('{date}',new Intl.DateTimeFormat(language(),{dateStyle:'medium',timeZone:'UTC'}).format(new Date(r.start+'T00:00Z'))):preset>=0?t(8+preset):[...r.days].map(d=>weekdays()[Number(d)-1]).join(', ')
   return freq+' · '+r.times.join(', ')
 }
 function list(panel){
   for(const [i,r] of records.entries()){
     const card=el(panel,'section','','rxCard')
     el(card,'strong',shown(r))
     el(card,'div',r.dosage)
     el(card,'div',summary(r),'rxSchedule')
     if(r.instructions)el(card,'div',r.instructions)
     const tools=el(card,'div','','rxWrap')
     button(tools,t(21),()=>begin(i))
     button(tools,t(18),()=>{if(confirm(t(39))){records.splice(i,1);records.length?draw():begin()}})
   }
   if(records.length<12)button(panel,'+ '+t(20),()=>begin(),'rxAdd')
   el(panel,'small',vyvaZone.label()+' · '+({
     en:"VYVA saves your plan encrypted when you request confirmation. WhatsApp shows only reminder times.",
     fr:"Quand vous demandez la confirmation, VYVA chiffre et enregistre votre programme. WhatsApp affiche seulement les horaires.",
     es:"VYVA cifra y guarda tu plan al solicitar la confirmación. WhatsApp solo muestra los horarios.",
     de:"Bei der Bestätigungsanfrage speichert VYVA Ihren Plan verschlüsselt. WhatsApp zeigt nur die Zeiten.",
     pt:"A VYVA guarda o plano encriptado ao pedir confirmação. O WhatsApp mostra apenas os horários."
   })[language()])
   if(!paid()&&new Set(records.flatMap(r=>r.times)).size>4)el(panel,'small',t(28))
 }
 function advance(){
   if(stage===0){
     if(pending.length&&!draft.name&&!draft.dosage&&!draft.instructions)draft=pending.pop()
     if(!draft.name.trim()||!draft.dosage.trim())return error(34)
     if(pending.length&&!scheduleCurrent){
       pending.push(draft);draft=pending.shift()
     }
     return go(1)
   }
   if(stage===1){
     if(draft.frequency==='interval'){
       const n=Number(draft.interval)
       if(!Number.isInteger(n)||n<2||n>90||!draft.start||draft.start<vyvaZone.day(new Date()))return error(35)
       if(!paid()&&Date.parse(draft.start)-Date.parse(vyvaZone.day(new Date()))>=7*86400000)return error(38)
     }else if(!draft.days)return error(36)
     return go(2)
   }
   if(stage===2){
     if(!draft.times.every(Boolean))return error(36)
     if(new Set(draft.times).size!==draft.times.length)return error(27)
     const next=records.slice()
     next[index<0?next.length:index]={...draft,times:[...draft.times].sort()}
     if(new Set(next.flatMap(r=>r.times)).size>6)return error(40)
     records=next
     if(pending.length){draft=pending.shift();return go(1)}
     draft=null;return go(3)
   }
   if(!paid()&&new Set(records.flatMap(r=>r.times)).size>4)return error(28)
   done=true
 }
 function draw(){
   medicineScan.clear()
   box.replaceChildren()
   const title=el(box,'div','','medtop')
   const icon=el(title,'img');icon.src='pill.svg';icon.alt=''
   title.append(' '+t(0))
   el(box,'h2',t([1,7,15,30][stage]))
   wizard.progress(box,stage,4)
   const panel=el(box,'div','','rxPanel');panel.dataset.verbatim=''
   if(stage===1||stage===2)el(panel,'strong',shown(draft)+' · '+draft.dosage,'rxSchedule')
   if((stage===1||stage===2)&&draft.instructions)el(panel,'small',draft.instructions)
   ;[identity,frequency,times,list][stage](panel)
   const msg=el(panel,'div','','rxError');msg.tabIndex=-1;msg.setAttribute('role','alert')
   const actions=el(box,'div','','stepActions')
   button(actions,'← '+t(stage===3||!stage&&!records.length?24:stage?23:37),()=>{
     if(stage===1&&pending.length){
       scheduleCurrent=true;return go(0)
     }
     if(stage===3||!stage&&!records.length)journey.home()
     else {if(!stage){pending=[];draft=null}go(stage?stage-1:3)}
   },'wizback')
   button(actions,t(stage===2?19:22)+' →',advance,'primary rxNext')
   journey.decorate(box,false)
 }
 function hide(){medicineScan.clear();box.hidden=true;box.replaceChildren();visible=false;$('main').classList.remove('medonly','medvoice')}
 function open(voice){
   for(const other of [concierge,health,brain,checkin,wellness])if(other.visible)other.hide()
   topicsChosen.delete(topics.length);topicsChosen.add(2)
   spoken=!!voice;visible=true;box.hidden=false
   $('main').classList.toggle('medonly',!spoken);$('main').classList.toggle('medvoice',spoken)
   if(!draft&&!records.length)begin();else go(stage)
 }
 const schedule=()=>({medicines:records.map(r=>({
   name:r.name.trim(),dosage:r.dosage.trim(),...(r.instructions.trim()?{instructions:r.instructions.trim()}:{}),
   times:[...r.times],...(r.frequency==='interval'?{interval:Number(r.interval),start:r.start}:{days:r.days})
 }))})
 const info=()=>t(33)
 function reset(){chosenMarket=undefined;scheduleCurrent=false;pending=[];records=[];draft=null;stage=0;index=-1;done=false;hide()}
 return {schedule,open,hide,reset,info,connect(){},update:info,
   recap:()=>records.map(summary).join(' — '),
   recapRows:()=>records.map(r=>({text:[shown(r),r.dosage,summary(r),r.instructions].filter(Boolean).join(' · ')})),
   revise(){done=false;stage=records.length?3:0},
   get visible(){return visible},get done(){return done}}
})()

