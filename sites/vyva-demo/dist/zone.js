// Device zone is only a starting point. A confirmed schedule stays in its selected zone.
window.vyvaZone=(()=>{
 const key='vyva.schedule.zone'
 const valid=z=>{
  if(typeof z!=='string'||!/^(UTC|[A-Za-z_]+(\/[A-Za-z0-9_+-]+)+)$/.test(z))return false
  try{new Intl.DateTimeFormat('en',{timeZone:z});return true}catch{return false}
 }
 const device=Intl.DateTimeFormat().resolvedOptions().timeZone
 let zone=valid(device)?device:'UTC'
 try{const saved=localStorage.getItem(key);if(valid(saved))zone=saved}catch{}
 const copy={
  en:['Local time','Time zone for all activities'],fr:['Heure locale','Fuseau horaire de toutes les activités'],
  es:['Hora local','Zona horaria de todas las actividades'],de:['Ortszeit','Zeitzone für alle Aktivitäten'],
  pt:['Hora local','Fuso horário de todas as atividades']
 }
 const words=()=>copy[document.documentElement.lang.split('-')[0]]||copy.en
 const city=z=>z.split('/').pop().replaceAll('_',' ')
 const label=()=>words()[0]+' · '+city(zone)
 function set(z){
  if(!valid(z))return
  zone=z
  for(const el of document.querySelectorAll('[data-zone-current]'))el.textContent=label()
 }
 const controls={
  en:['Change','Search by city','Cancel','No matches. Try another city.'],
  fr:['Modifier','Rechercher une ville','Annuler','Aucun résultat. Essayez une autre ville.'],
  es:['Cambiar','Buscar por ciudad','Cancelar','Sin resultados. Pruebe con otra ciudad.'],
  de:['Ändern','Stadt suchen','Abbrechen','Keine Treffer. Versuchen Sie eine andere Stadt.'],
  pt:['Alterar','Pesquisar por cidade','Cancelar','Sem resultados. Experimente outra cidade.']
 }
 function element(tag,text,css){
  const el=document.createElement(tag)
  el.textContent=text
  el.style.cssText=css
  return el
 }
 function choose(apply){
  const [,search,cancel,empty]=controls[document.documentElement.lang.split('-')[0]]||controls.en
  const dialog=element('dialog','','box-sizing:border-box;width:min(26rem,94vw);max-height:88dvh;border:0;border-radius:20px;padding:20px;color:#27193f;background:white;box-shadow:0 12px 50px #25144044;font:inherit')
  dialog.dataset.verbatim=''
  dialog.setAttribute('aria-label',words()[1])
  const title=element('strong',words()[1],'display:block;font-size:1.12em;margin-bottom:12px')
  const input=element('input','','box-sizing:border-box;width:100%;min-height:48px;padding:10px;font:inherit;border:1px solid #977bbd;border-radius:12px')
  input.type='search'
  input.autocomplete='off'
  input.placeholder=search
  input.setAttribute('aria-label',search)
  input.autofocus=true
  const list=element('div','','max-height:36vh;max-height:min(36dvh,17rem);overflow:auto;overscroll-behavior:contain;margin:8px 0')
  const button='font:inherit;min-height:48px;border:0;background:white;color:#6725ad;cursor:pointer;padding:8px 10px'
  const close=element('button',cancel,button+';width:100%;background:#f6f1fc;border-radius:12px')
  close.type='button'
  close.onclick=()=>dialog.close()
  dialog.append(title,input,list,close)
  dialog.onclose=()=>dialog.remove()
  document.body.append(dialog)
  const zones=new Set([zone,'UTC','Europe/Paris','Europe/London','Europe/Madrid','Europe/Berlin','Europe/Lisbon','Atlantic/Canary','Asia/Kathmandu','Asia/Kolkata',...(Intl.supportedValuesOf?.('timeZone')||[])])
  if(valid(device))zones.add(device)
  const sorted=[...zones].filter(valid).sort((a,b)=>city(a).localeCompare(city(b)))
  const normalize=text=>text.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replaceAll('_',' ').trim()
  function render(){
   const query=normalize(input.value)
   const matches=query?sorted.filter(z=>normalize(z).includes(query)):[...new Set([zone,...(valid(device)?[device]:[]),...sorted])]
   list.replaceChildren()
   for(const z of matches){
    const option=element('button',(z===zone?'✓ ':'')+city(z)+(z.includes('/')?' · '+z.split('/')[0]:''),button+';display:block;width:100%;text-align:left;border-bottom:1px solid #ede5fa;outline-offset:-3px')
    option.type='button'
    if(z===zone)option.style.background='#f6f1fc'
    option.onclick=()=>{
     dialog.close()
     if(z!==zone)apply(z)
    }
    list.append(option)
   }
   if(!matches.length)list.append(element('p',empty,'padding:8px'))
   list.scrollTop=0
  }
  input.oninput=render
  render()
  dialog.showModal()
 }
 function picker(anchor,changed){
  const row=anchor.closest('.medrow')||anchor.parentElement
  if(row.querySelector('[data-zone]'))return
  const wrap=element('div','','display:flex;align-items:center;gap:0 12px;flex-wrap:wrap;grid-column:1/-1;width:100%;min-width:0;font:inherit;font-size:1rem;color:#483858;margin:6px 0')
  wrap.dataset.zone=''
  wrap.dataset.verbatim=''
  const current=element('span',label(),'overflow-wrap:anywhere')
  current.dataset.zoneCurrent=''
  current.setAttribute('aria-live','polite')
  const change=(controls[document.documentElement.lang.split('-')[0]]||controls.en)[0]
  const edit=element('button',change,'display:inline-flex;align-items:center;width:auto;min-height:44px;font:inherit;font-weight:600;color:#6725ad;text-decoration:underline;text-underline-offset:3px;background:transparent;border:0;padding:0 4px;cursor:pointer')
  edit.type='button'
  edit.setAttribute('aria-haspopup','dialog')
  edit.setAttribute('aria-label',change+' · '+words()[1])
  wrap.append(current,edit)
  edit.onclick=e=>{
   e.stopPropagation()
   choose(z=>{
    set(z)
    try{localStorage.setItem(key,zone)}catch{}
    if(parent!==window)parent.vyvaZone?.set(zone)
    changed?.(zone)
    window.dispatchEvent(new CustomEvent('zonechange',{detail:zone}))
   })
  }
  const first=anchor.closest('.mh,.callTimes')||anchor
  first.before(wrap)
 }
 return {get id(){return zone},set,picker,label,
  day:now=>new Intl.DateTimeFormat('sv-SE',{timeZone:zone}).format(now),
  time:now=>new Intl.DateTimeFormat('fr-FR',{timeZone:zone,hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).format(now)}
})()
