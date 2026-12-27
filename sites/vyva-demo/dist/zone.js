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
  for(const select of document.querySelectorAll('select[data-zone]'))select.value=z
 }
 function picker(anchor,changed){
  const row=anchor.closest('.medrow')||anchor.parentElement
  if(row.querySelector('[data-zone]'))return
  const label=document.createElement('label')
  label.style.cssText='display:flex;align-items:center;gap:8px;flex-wrap:wrap;grid-column:1/-1;width:100%;min-width:0;font:inherit;font-size:1rem;color:#483858;margin:6px 0'
  const select=document.createElement('select')
  select.dataset.zone=''
  select.style.cssText='min-height:46px;min-width:0;max-width:100%;width:auto;flex:1 1 11rem;background:white;border:1px solid #aa91c9;color:#502187;border-radius:12px;padding:8px;font:inherit'
  select.setAttribute('aria-label',words()[1])
  const zones=new Set([zone,'UTC','Europe/Paris','Europe/London','Europe/Madrid','Europe/Berlin','Europe/Lisbon','Atlantic/Canary','Asia/Kathmandu','Asia/Kolkata',...(Intl.supportedValuesOf?.('timeZone')||[])])
  if(valid(device))zones.add(device)
  for(const z of [...zones].sort((a,b)=>city(a).localeCompare(city(b)))){
   if(z===device||z===zone||valid(z))select.add(new Option(city(z)+(z.includes('/')?' · '+z.split('/')[0]:''),z,false,z===zone))
  }
  label.dataset.verbatim='';label.append(words()[0],select)
  for(const type of ['click','input','change'])label.addEventListener(type,e=>e.stopPropagation())
  select.onchange=()=>{
   set(select.value)
   try{localStorage.setItem(key,zone)}catch{}
   if(parent!==window)parent.vyvaZone?.set(zone)
   changed?.(zone)
   window.dispatchEvent(new CustomEvent('zonechange',{detail:zone}))
  }
  const first=anchor.closest('.mh,.callTimes')||anchor
  first.before(label)
 }
 return {get id(){return zone},set,picker,label,
  day:now=>new Intl.DateTimeFormat('sv-SE',{timeZone:zone}).format(now),
  time:now=>new Intl.DateTimeFormat('fr-FR',{timeZone:zone,hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).format(now)}
})()
