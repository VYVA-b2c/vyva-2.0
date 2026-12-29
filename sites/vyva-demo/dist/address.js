// Public address suggestions for Concierge. Manual entry remains available.
function addressSuggestions(input,row){
 const endpoint='https://atrcywgzhbylcwxzgskt.supabase.co/functions/v1/vyva-demo-address'
 // The isolated review explicitly disallows outbound connections.
 const offline=Array.from(document.querySelectorAll('meta[http-equiv="Content-Security-Policy"]')).some(meta=>meta.content.includes("connect-src 'none'"))
 if(offline){
  const help=document.createElement('small')
  help.id='address-preview-note'
  help.textContent='Aperçu privé · Adresses fictives uniquement. Essayez « 3 calle ».'
  input.setAttribute('aria-describedby',[input.getAttribute('aria-describedby'),help.id].filter(Boolean).join(' '))
  row.append(help)

 }
 const host=document.createElement('div')
 host.className='addressSuggestions'
 const list=document.createElement('div'),status=document.createElement('div'),credit=document.createElement('small')
 list.id='concierge-addresses'
 list.setAttribute('role','listbox')
 list.setAttribute('aria-label','Adresses proposées')
 status.setAttribute('role','status')
 credit.textContent='Google Maps'
 credit.translate=false
 host.append(status,list,credit)
 row.after(host)
 input.setAttribute('role','combobox')
 input.setAttribute('aria-autocomplete','list')
 input.setAttribute('aria-controls',list.id)
 let generation=0,timer,request,options=[],cursor=-1,picking=false
 function close(){
  input.removeAttribute('aria-busy')
  generation++
  clearTimeout(timer)
  request?.abort()
  options=[];cursor=-1;picking=false
  list.replaceChildren();status.textContent=''
  credit.hidden=true;host.hidden=true
  input.setAttribute('aria-expanded','false')
  input.removeAttribute('aria-activedescendant')
 }
 function notice(message){
  host.hidden=false;status.textContent=message
 }
 async function call(payload){
  if(offline){
   const examples=['3 Calle de Prueba, Madrid','3 Calle de Ejemplo, Madrid','3 Rue Exemple, Paris','3 Example Road, London','3 Beispielstraße, Berlin','3 Rua Exemplo, Lisboa']
   if(payload.ticket!==undefined)return {address:examples[payload.ticket]}
   const words=payload.input.toLowerCase().split(/\s+/)
   return {items:examples.map((label,ticket)=>({label,ticket})).filter(item=>words.every(word=>item.label.toLowerCase().includes(word)))}
  }
  request=new AbortController()
  const controller=request
  const limit=setTimeout(()=>controller.abort(),18000)
  try{
   const r=await fetch(endpoint,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(payload),credentials:'omit',referrerPolicy:'no-referrer',redirect:'error',signal:controller.signal})
   if(!r.ok)throw Error('Indisponible')
   return await r.json()
  }finally{clearTimeout(limit)}
 }
 function current(id,value){return id===generation&&input.isConnected&&!row.hidden&&input.value===value}
 async function choose(index){
  const item=options[index]
  if(!item)return
  close()
  const id=generation,previous=input.value
  picking=true
  input.setAttribute('aria-busy','true')
  input.focus({preventScroll:true})
  notice('Vérification de l’adresse…')
  try{
   const {address}=await call({ticket:item.ticket})
   if(!current(id,previous))return
   if(typeof address!=='string'||!address.trim()||address.length>input.maxLength)throw Error('Adresse')
   close()
   input.value=address
   input.oninput()
   input.onchange()
   input.setSelectionRange(0,0)
   notice(offline?'Adresse fictive sélectionnée.':'Adresse complétée · Google Maps')
  }catch{
   if(current(id,previous)){input.removeAttribute('aria-busy');picking=false;notice('Complétez votre adresse à la main.')}
  }
 }
 function highlight(i){
  cursor=i
  Array.from(list.children).forEach((el,j)=>el.setAttribute('aria-selected',String(j===i)))
  input.setAttribute('aria-activedescendant',list.children[i].id)
  list.children[i].scrollIntoView({block:'nearest'})
 }
 input.addEventListener('input',e=>{
  close()
  const value=input.value,q=value.trim(),id=generation
  if(e.isComposing||q.length<5||q.length>150||!/[\p{L}]{2}/u.test(q)||/[@<>]|\d{7}/.test(q))return
  timer=setTimeout(async()=>{
   if(!current(id,value)||document.activeElement!==input)return
   const slow=setTimeout(()=>{if(current(id,value))notice('Recherche en cours…')},900)
   try{
    const {items}=await call({input:q})
    if(!current(id,value))return
    if(!items?.length){notice('Aucune suggestion. Vous pouvez continuer à écrire.');return}
    status.textContent=''
    options=items
    items.forEach((item,i)=>{
     const option=document.createElement('div')
     option.id=list.id+'-'+i
     option.setAttribute('role','option')
     option.setAttribute('aria-selected','false')
     option.textContent=item.label
     option.onmousedown=e=>e.preventDefault()
     option.onpointerdown=e=>{if(e.pointerType==='touch')e.preventDefault()}
     option.onclick=()=>choose(i)
     list.append(option)
    })
    host.hidden=false;credit.hidden=offline;input.setAttribute('aria-expanded','true')
   }catch{if(current(id,value))notice('Suggestions indisponibles. Saisissez votre adresse à la main.')}finally{clearTimeout(slow)}
  },480)
 })
 input.addEventListener('keydown',e=>{
  if(e.key==='Escape'){close();return}
  if(!options.length)return
  if(e.key==='ArrowDown'||e.key==='ArrowUp'){
   e.preventDefault()
   highlight(e.key==='ArrowDown'?(cursor+1)%options.length:cursor<1?options.length-1:cursor-1)
  }else if(e.key==='Enter'&&cursor>=0){e.preventDefault();choose(cursor)}
 })
 input.addEventListener('blur',()=>{if(!picking)setTimeout(()=>{if(document.activeElement!==input)close()},160)})
 close()
 return close
}
