const contacts=(()=>{
 const fields={
  nom:['Prénom ou surnom (facultatif)','Quel prénom ou surnom souhaitez-vous utiliser ?',45],
  adresse:['Adresse complète','Quelle est votre adresse ?',220],
  telephone:['Numéro de téléphone','Quel est votre numéro de téléphone ?',32]
 }
 let data={},current=null,country='FR'
 const languages={fr:'Français',es:'Español',en:'English',de:'Deutsch',pt:'Português'}
 function language(){
  if(data.language)return data.language
  const inferred=new Intl.Locale('und-'+country).maximize().language
  return Object.hasOwn(languages,inferred)?inferred:'fr'
 }
 const keys=()=>topicsChosen.has(4)?['adresse','nom','telephone']:['nom','telephone']
 function normalize(v,c=country){return phones.parse(v,c)?.number||''}
 const publicMed=()=>topicsChosen.has(2)&&location.hash!=='#account-activities'
 function availability(value=data.telephone){
  if(!value||(!topicsChosen.has(0)&&!publicMed()))return ''
  const parsed=phones.parse(value,country)
  if(!parsed)return ''
  if(publicMed()&&!/^\+(?:33[67]|34[67])\d{8}$/.test(parsed.number))return ({
   en:'Use a French (+33) or Spanish (+34) mobile number for WhatsApp.',
   fr:'Utilisez un numéro mobile français (+33) ou espagnol (+34) pour WhatsApp.',
   es:'Usa un número móvil francés (+33) o español (+34) para WhatsApp.',
   de:'Für WhatsApp ist eine französische (+33) oder spanische (+34) Mobilnummer erforderlich.',
   pt:'Use um número de telemóvel francês (+33) ou espanhol (+34) para o WhatsApp.'
  })[window.onboardingLanguage]||'Utilisez un mobile français ou espagnol.'
  return /^(?:\+33[1-9]|\+34[6789])\d{8}$/.test(parsed.number)?'':'Utilisez un numéro français (+33) ou espagnol (+34).'
 }
 function valid(k,v=''){
  if(k==='nom')return !v.trim()||v.length<=45&&!/[<>\x00-\x1f]/.test(v)
  if(!v.trim()||v.length>fields[k][2]||/[<>\x00-\x1f]/.test(v))return false
  if(k==='telephone')return !!normalize(v)&&!availability(v)
  return v.trim().length>=6&&/\p{L}/u.test(v)&&/\d/.test(v)
 }
 const missing=b=>keys(b).find(k=>!valid(k,data[k]))
 const errors={nom:'Vérifiez votre prénom ou surnom.',adresse:'Précisez la rue, le code postal et la ville.',telephone:'Vérifiez le pays et le numéro de téléphone.'}
 function tell(b){
  if(availability())return availability()
  const k=missing(b)
  if(k==='telephone'&&!data.nom&&!data.telephone)return 'Avec coordonnees_bouygues, demandez le numéro de téléphone et, si souhaité, le prénom ou surnom (nom) ensemble. Le numéro seul suffit.'
  return k?'Coordonnées à compléter avec coordonnees_bouygues. '+(data[k]?errors[k]+' ':'')+fields[k][1]:''
 }
 function render(b,review,done,after){
  b.querySelector('.contactPanel')?.remove()
  if(!review)return
  const confirm=b.querySelector('.medok')
  const panel=document.createElement('section')
  panel.className='contactPanel medrow'
  if(done)panel.innerHTML='<b>Mes coordonnées</b>'
  if(done){
   const text=document.createElement('p')
   text.dataset.verbatim='';text.textContent=keys(b).map(k=>k==='telephone'?phones.parse(data[k],country)?.formatInternational():data[k]).filter(Boolean).concat(languages[language()]).join(' · ')
   panel.append(text);b.append(panel);return
  }
  panel.insertAdjacentHTML('beforeend','<p>Vérifiez vos coordonnées avant de confirmer. Le même numéro sert à toutes vos activités.</p>')
  let pos=0,forward,closeAddress
  const order=keys(b).filter(k=>k!=='nom')
  function refresh(){
   if(confirm)confirm.disabled=!!missing(b)
   if(forward)forward.disabled=!valid(order[pos],data[order[pos]])
  }
  for(const k of keys(b)){
   const [label,,max]=fields[k]
   const row=document.createElement('label')
   row.dataset.step=k==='nom'?'telephone':k
   if(k==='nom')row.style.marginBottom='12px'
   const description=label
   const el=document.createElement('input')
   el.setAttribute('aria-label',description)
   el.placeholder=description
   el.dataset.contact=k;el.required=k!=='nom';el.maxLength=max;el.autocomplete='off'
   if(k==='telephone'){el.type='tel';el.inputMode='tel'}
   if(k==='adresse'){el.id='conciergeStreetAddress';row.htmlFor=el.id;el.name='street-address';el.autocomplete='street-address';el.placeholder='Rue, code postal et ville'}
   el.value=data[k]||''
   const msg=document.createElement('span')
   msg.id=b.id+'-'+k+'-msg';msg.setAttribute('role','status')
   el.setAttribute('aria-describedby',msg.id)
   function check(){
    const bad=!valid(k,el.value)
    msg.textContent=bad?(k==='telephone'&&availability(el.value)||errors[k]):''
    el.setAttribute('aria-invalid',String(bad))
   }
   if(el.value)check()
   el.oninput=()=>{data[k]=el.value.trim();msg.textContent='';el.removeAttribute('aria-invalid');refresh()}
   el.onchange=()=>{if(k==='telephone'&&normalize(el.value))el.value=phones.parse(el.value,country).formatNational()
    data[k]=el.value.trim();check();refresh();after(true)}
   el.onblur=check
   row.append(el,msg);panel.append(row)
   if(k==='adresse')closeAddress=addressSuggestions(el,row)
   if(k==='telephone'){
    const selected=phones.parse(el.value,country)
    if(selected)el.value=selected.formatNational()
    const pref=document.createElement('label')
    pref.dataset.step='telephone'
    pref.textContent='Langue préférée'
    pref.style.marginTop='12px'
    const select=document.createElement('select')
    select.id='preferredLanguage'
    select.style.marginTop='6px'
    for(const [code,name] of Object.entries(languages))select.add(new Option(name,code))
    select.value=language()
    select.onchange=()=>{data.language=select.value}
    pref.append(select);panel.append(pref)
    phones.picker(el,country,c=>{country=c;select.value=language()})
    el.addEventListener('input',()=>{
     if(publicMed()){
      if(phones.parse(el.value,country))check()
      return
     }
     if(!topicsChosen.has(0))return
     const raw=el.value.trim().replace(/[\s.()-]/g,'').replace(/^00/,'+')
     if(!raw)return
     if((raw.startsWith('+')&&raw.length>=3&&!/^\+(33|34)/.test(raw))||
        (!raw.startsWith('+')&&!['FR','ES'].includes(country))){
      msg.textContent='Utilisez un numéro français (+33) ou espagnol (+34).'
      el.setAttribute('aria-invalid','true')
     }else if(raw.length>=9||/[^+0-9]/.test(raw))check()
    })
   }
  }
  panel.onchange=panel.onclick=e=>e.stopPropagation()
  refresh()
  if(confirm)(confirm.closest('.medactions,.contactNav')||confirm).before(panel)
  else b.append(panel)
  const nav=document.createElement('div');nav.className='contactNav'
  b.querySelector('.contactNav')?.remove()
  panel.after(nav)
  const back=wizard.control(nav,'← Retour',()=>display(pos-1))
  forward=wizard.control(nav,'Continuer →',()=>{
   const address=panel.querySelector('[data-contact=adresse]')
   if(order[pos]==='adresse'&&address){
    if(address.getAttribute('aria-busy')==='true')return
    address.onchange()
    if(!valid('adresse',address.value)){address.focus();return}
   }
   display(pos+1)
  },'primary')
  if(confirm)nav.append(confirm)
  function display(n){
   closeAddress?.()
   pos=n
   panel.querySelectorAll('label').forEach(row=>row.hidden=row.dataset.step!==order[pos])
   panel.querySelector('p').hidden=true
   back.hidden=!pos;forward.hidden=pos===order.length-1
   confirm.hidden=!forward.hidden
   b.querySelector('h2').textContent=order[pos]==='telephone'?'Comment vous joindre ?':fields[order[pos]][1]
   if(order.length>1)wizard.progress(b,pos,order.length)
   else b.querySelector('.wizprogress')?.remove()
   refresh();wizard.top(b)
  }
  display(current?.fromVoice?Math.max(0,order.indexOf(missing(b))):0)
  current={b,after}
 }
 function update(p){
  if(!current||current.b.hidden||!current.b.querySelector('[data-contact]'))return 'Terminez les questions du module avant les coordonnées.'
  const {b,after}=current
  p={...p,nom:p.nom??p.surnom??p.prenom}
  for(const k of keys(b)){
   if(typeof p[k]!=='string'||!p[k].trim())continue
   const v=p[k].trim()
   if(!valid(k,v))return (k==='telephone'&&availability(v)||errors[k])+' '+fields[k][1]
  }
  for(const k of keys(b))if(typeof p[k]==='string'&&p[k].trim())data[k]=k==='telephone'?normalize(p[k]):p[k].trim()
  if(p.telephone?.trim())country=phones.parse(data.telephone,country)?.country||country
  const spokenLanguage=p.preferred_language??p.langue??p.language
  if(typeof spokenLanguage==='string'&&Object.hasOwn(languages,spokenLanguage))data.language=spokenLanguage
  current.fromVoice=true;return after(false)
 }
 function prefill({nickname,phone,language}){
  if(typeof nickname==='string'&&valid('nom',nickname))data.nom=nickname
  if(Object.hasOwn(languages,language))data.language=language
  if(typeof phone==='string'&&phone.startsWith('+')){
   const parsed=phones.parse(phone,country)
   if(parsed){country=parsed.country;data.telephone=parsed.number}
  }
 }
 return {prefill,language,availability,country:()=>country,nickname:()=>data.nom||'',firstName:()=>(data.nom||'').trim().split(/\s+/)[0]||'',phone:()=>normalize(data.telephone),render,update,tell,normalize,ready:b=>!missing(b),reset:()=>{country='FR';data={};current=null},clearConcierge:()=>{delete data.adresse}}
})()
