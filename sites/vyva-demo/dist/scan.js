// Read only printed text. Keep the image and OCR text out of storage and network requests.
const medicineScan=(()=>{
 const words={
 point:'Tap the medicine name in the photo.|Touchez le nom du médicament sur la photo.|Toque el nombre del medicamento en la foto.|Tippen Sie im Foto auf den Medikamentennamen.|Toque no nome do medicamento na foto.',
 language:'Printed language|Langue du texte|Idioma del texto|Sprache des Textes|Idioma do texto',
 required:'Check each name and enter each prescribed dose before adding multiple medicines.|Vérifiez les noms et saisissez les doses prescrites avant d’ajouter plusieurs médicaments.|Revise cada nombre e introduzca cada dosis prescrita para añadir varios medicamentos.|Bei mehreren Medikamenten bitte jeden Namen prüfen und die verordnete Dosis angeben.|Confira cada nome e introduza cada dose prescrita para adicionar vários medicamentos.',
 box:'Scan box|Scanner la boîte|Escanear caja|Packung scannen|Ler caixa',
 rx:'Scan prescription|Scanner l’ordonnance|Escanear receta|Rezept scannen|Ler receita',
 privacy:'Your photo stays on this device.|Votre photo reste sur cet appareil.|Tu foto se queda en este dispositivo.|Ihr Foto bleibt auf diesem Gerät.|A sua foto fica neste dispositivo.',
 reading:'Reading photo…|Lecture de la photo…|Leyendo la foto…|Foto wird gelesen…|A ler a foto…',
 cancel:'Cancel|Annuler|Cancelar|Abbrechen|Cancelar',
 check:'Check each medicine|Vérifiez chaque médicament|Revise cada medicamento|Jedes Medikament prüfen|Confira cada medicamento',
 guide:'Compare every field with the original. Some medicines may be missing. Set reminder days and times yourself next.|Comparez chaque champ à l’original. Des médicaments peuvent manquer. Choisissez ensuite les jours et heures de rappel.|Compare cada campo con el original. Pueden faltar medicamentos. Elija después los días y las horas de aviso.|Vergleichen Sie alle Angaben mit dem Original. Medikamente können fehlen. Legen Sie danach Tage und Uhrzeiten selbst fest.|Compare cada campo com o original. Podem faltar medicamentos. Escolha depois os dias e as horas dos lembretes.',
 strength:'Strength|Dosage du produit|Concentración|Wirkstärke|Concentração',
 dose:'Prescribed dose|Dose prescrite|Dosis prescrita|Verordnete Dosis|Dose prescrita',
 freq:'Frequency|Fréquence|Frecuencia|Häufigkeit|Frequência',
 instructions:'Instructions|Consignes|Instrucciones|Anweisungen|Instruções',
 name:'Medicine name|Nom du médicament|Nombre del medicamento|Medikamentenname|Nome do medicamento',
 missing:'Not read — check original|Non lu — vérifiez l’original|Sin leer — revise el original|Nicht erkannt – Original prüfen|Não lido — confira o original',
 uncertain:'Unclear text. Correct it or leave it blank.|Texte incertain. Corrigez-le ou laissez le champ vide.|Texto dudoso. Corríjalo o deje el campo vacío.|Unklarer Text. Bitte korrigieren oder leer lassen.|Texto incerto. Corrija ou deixe em branco.',
 confirm:'I checked these details against the original|J’ai vérifié ces données sur l’original|He comprobado estos datos con el original|Ich habe diese Angaben mit dem Original verglichen|Confirmei estes dados no original',
 use:'Use checked details|Utiliser les données vérifiées|Usar datos revisados|Geprüfte Angaben übernehmen|Usar dados verificados',
 remove:'Remove|Retirer|Quitar|Entfernen|Remover',
 fail:'Couldn’t read the medicine name. Try a close-up of the name or enter it manually.|Nom du médicament illisible. Photographiez le nom de près ou saisissez-le.|No se pudo leer el nombre. Haga una foto más cerca o escríbalo a mano.|Name nicht erkannt. Fotografieren Sie den Namen aus der Nähe oder geben Sie ihn ein.|Não foi possível ler o nome. Fotografe o nome de perto ou escreva-o.',
 retry:'Try another photo|Autre photo|Otra foto|Anderes Foto|Outra foto',
 limit:'Too many medicines or too much text. Scan a smaller section.|Trop de données. Scannez une zone plus petite.|Demasiados datos. Escanee una sección menor.|Zu viele Angaben. Bitte kleineren Bereich scannen.|Demasiados dados. Leia uma secção menor.',
 save:'Finish this medicine before scanning another.|Terminez ce médicament avant de continuer.|Termine este medicamento antes de escanear otro.|Bitte zuerst dieses Medikament fertigstellen.|Termine este medicamento antes de ler outro.',
 camera:'Take a photo|Prendre une photo|Hacer una foto|Foto aufnehmen|Tirar foto',
 upload:'Choose a photo|Choisir une photo|Elegir una foto|Foto auswählen|Escolher foto'
 }
 const keys=['name','strength','dose','freq','instructions']
 const labels=[
 'medicine|medication|drug|médicament|medicamento|arzneimittel|medikament|fármaco',
 'strength|dosage du produit|concentración|wirkstärke|concentração',
 'prescribed dose|dosage|dose|dose prescrite|dosis(?: prescrita)?|posologie|posología|dosis|dosierung|posologia|dose prescrita',
 'frequency|fréquence|frecuencia|häufigkeit|frequência|frequenz',
 'instructions?|consignes?|instrucciones|anweisungen|hinweise|instruções|indications'
 ].map(s=>new RegExp('^(?:'+s+')\\s*[:=]\\s*(.+)$','iu'))
 function parse(tsv,box,conflict={}){
   const lines=new Map()
   for(const line of tsv.split('\n')){
     const parts=line.split('\t')
     if(parts[0]!=='5'||!parts[11]?.trim())continue
     const id=parts.slice(1,5).join('.')
     if(!lines.has(id))lines.set(id,{text:'',weak:false})
     const row=lines.get(id)
     row.text+=(row.text?' ':'')+parts[11].trim()
     if(!(Number(parts[10])>=80))row.weak=true
   }
   const rows=[]
   let current=null
   const privateLine=/^(?:patient|paciente|name|nom|nome|nombre|geburt|date|doctor|docteur|dr\.?|tel|address|adresse|dirección|morada|arzt|pharmacie|id|nif|nss|dob|prescription|ordonnance|receta|rezept|receita)\b/iu
   const fold=s=>s.normalize('NFD').replace(/\p{M}/gu,'').replace(/[®™]/g,'').trim().replace(/\s+/g,' ').toLowerCase()
   const plausible=s=>s.length<=180&&/\p{L}{3}/u.test(s)&&
     !/^(?:de|del|du|des|dos|das|der|die|von|the|of|for|per|par|con|com|colirio|collyre|drops|solution|solucion|envase|unidosis|frasco|bottle|contiene|contains|contenu|contenido|volume|volumen|ml|mg)\b/i.test(fold(s))
   const known=name=>{
     if(!plausible(name))return false
     const prefix=fold(name)
     return [window.vyvaMedicineNames,window.vyvaFrenchNames].some(list=>list?.some(n=>{
       const item=fold(n)
       return item===prefix||item.startsWith(prefix+' ')||item.startsWith(prefix+',')
     }))
   }
   // A container volume alone is not a strength. Preserve printed concentrations.
   const unit=String.raw`(?:mcg|[μµu]g|mg|g|iu|ui|ie|%|(?:micro|mikro|milli|mili)?(?:grams?|grammes?|gramos?|gramas?|gramm))`
   const amount=String.raw`\d+(?:[.,]\d+)?\s*`
   const measure=amount+unit+'(?:\\s*\\/\\s*(?:'+amount+')?(?:ml|l|g|mg))?'
   const strength=new RegExp('\\b'+measure+'(?:\\s*[+/]\\s*'+measure+')*(?![\\p{L}\\d])','iu')
   const all=Array.from(lines.values())
   const printedAmounts=box?all.filter(row=>strength.test(row.text)).length:0
   // A brand and strength may be followed by the dosage form and a standalone ingredient.
   // Keep ambiguous or conflicting products out of the review.
   const form=/^(?:colirio|collyre|eye drops|augentropfen|comprimidos?|comprimes?|tablets?|tabletten|capsulas?|capsules?|kapseln)\b/u
   let afterForm=false
   for(let i=0;i<all.length;i++){
     const row=all[i]
     const next=all[i+1]
     if(next&&strength.exec(next.text)?.index===0&&!strength.test(row.text)&&!privateLine.test(row.text)&&known(row.text)){
       row.text+=' '+next.text;row.weak||=next.weak;i++
     }
     if(privateLine.test(row.text)||row.text.includes('@')){current=null;continue}
     for(const raw of row.text.split(/\s*[;|]\s*/)){
       const text=raw.trim().replace(/^\d+[.)]\s+/,'')
       if(!text||privateLine.test(text)){current=null;continue}
       const idx=labels.findIndex(l=>l.test(text))
       const value=idx<0?text:text.match(labels[idx])[1].trim()
       if(idx>0){
         if(current&&(!box||idx===1)){
           const key=keys[idx]
           if(current[key]||current.conflicts?.has(key)){current.weak=true;current[key]='';(current.conflicts??=new Set()).add(key)}
           else if(key==='strength'&&!strength.test(value))current.weak=true
           else current[key]=value
           current.weak||=row.weak
         }
         continue
       }
       const match=strength.exec(value)
       const volume=/\b\d+(?:[.,]\d+)?\s*ml\b/iu.exec(value)
       const cut=match?.index??volume?.index??value.length
       const name=value.slice(0,cut).replace(/[®™,:;\s-]+$/gu,'').trim()
       if(box&&rows.length===1&&rows[0].strength&&form.test(fold(text))){
         const product=fold(rows[0].name+' '+rows[0].strength+' '+form.exec(fold(text))[0])
         afterForm=[window.vyvaMedicineNames,window.vyvaFrenchNames].some(list=>list?.some(n=>fold(n).replace(/, /g,' ').startsWith(product)))
       }
       if(idx===0||((box||match)&&known(name))){
         if(box&&afterForm&&idx<0&&!match&&!volume&&/^\p{L}+$/u.test(name)&&rows.length===1){
           rows[0].weak=true;afterForm=false;continue
         }
         if(!plausible(name)){current=null;continue}
         // Copy only what was printed. Never fill a strength from a catalogue.
         const tail=match?value.slice(match.index+match[0].length).trim():''
         const ambiguous=/^(?:[+/]|\d)/.test(tail)
         current={name,strength:ambiguous?'':(match?.[0]||''),weak:row.weak||ambiguous}
         if(!box&&/^(take|prendre|tomar|tome|einnehmen|aplicar|apply)\s/iu.test(tail))current.instructions=tail
         rows.push(current)
       }else if(current&&!box&&/^(take|prendre|tomar|tome|einnehmen|aplicar|apply)\s/iu.test(text)){
         current.instructions=[current.instructions,text].filter(Boolean).join(' ')
         current.weak||=row.weak
       }else if(text)current=null
     }
   }
   // An unmatched strength may belong to a brand the OCR missed.
   if(box&&printedAmounts>rows.filter(r=>r.strength).length){
     if(rows.some(r=>r.strength))conflict.multiple=true
     return []
   }
   if(box&&rows.length>1){
     const distinct=new Set(rows.map(r=>fold(r.name)))
     if(distinct.size!==1||new Set(rows.map(r=>r.strength).filter(Boolean)).size>1){conflict.multiple=true;return []}
     return [rows.find(r=>r.strength)||rows[0]]
   }
   return rows
 }
 let close=()=>{}
 function attach(panel,{translate,button,el,canStart,remaining,accept}){
   const t=k=>translate(words[k])
   const tools=el(panel,'div','','rxScan')
   const note=el(panel,'small','','rxHint')
   note.setAttribute('role','status')
   button(tools,t('box'),()=>start(true))
   button(tools,t('rx'),()=>start(false))
   function start(box){
     if(!canStart()){note.textContent=t('save');return}
     close()
     const country=window.accountProfile?.medicineCountry
     let lang=country==='FR'?'fr':country==='ES'?'es':(window.onboardingLanguage||'fr')
     let active=true,reader,timeout,failed=false,preview,manual=false
     const dialog=el(document.body,'dialog','','rxDialog')
     dialog.dataset.verbatim=''
     dialog.setAttribute('aria-label',t(box?'box':'rx'))
     const stop=()=>{clearTimeout(timeout);reader?.remove();reader=null}
     close=()=>{
       if(!active)return
       close=()=>{}
       active=false;stop();if(preview)preview.width=0
       dialog.close();dialog.replaceChildren();dialog.remove()
     }
     dialog.oncancel=e=>{e.preventDefault();close()}
     dialog.showModal()
     const section=key=>{
       if(preview){preview.width=0;preview=null}
       dialog.replaceChildren()
       const h=el(dialog,'h2',t(key));h.tabIndex=-1;h.focus()
       dialog.scrollTop=0
     }
     function choose(msg,photo){
       section(box?'box':'rx')
       if(photo){
         preview=photo
         el(dialog,'p',t('point')).setAttribute('role','alert')
         photo.style.cssText='display:block;max-height:42dvh;max-width:100%;margin:auto;cursor:crosshair'
         photo.setAttribute('aria-label',t('point'))
         dialog.append(photo)
         photo.onclick=e=>{
           if(!active||preview!==photo)return
           const rect=photo.getBoundingClientRect()
           const height=Math.min(photo.height,Math.max(photo.width*.095,photo.height*.068))
           const top=Math.max(0,Math.min(photo.height-height,(e.clientY-rect.top)/rect.height*photo.height-height/2))
           const strip=document.createElement('canvas')
           strip.width=photo.width;strip.height=Math.round(height)
           strip.getContext('2d').drawImage(photo,0,-top)
           scan(strip,true)
         }
       }else if(msg)el(dialog,'p',t(msg),'warning').setAttribute('role','alert')
       el(dialog,'p',t('privacy'))
       if(msg==='fail')failed=true
       if(failed){
         const picker=el(el(dialog,'label',t('language')),'select')
         for(const [id,title] of Object.entries({en:'English',fr:'Français',es:'Español',de:'Deutsch',pt:'Português'}))el(picker,'option',title).value=id
         picker.value=lang;picker.onchange=()=>{lang=picker.value;manual=true}
       }
       for(const key of ['camera','upload']){
         const input=el(dialog,'input');input.type='file';input.hidden=true
         input.accept='image/*'
         if(key==='camera')input.setAttribute('capture','environment')
         input.onchange=()=>{
           const file=input.files[0];input.value=''
           if(file&&active)scan(file)
         }
         button(dialog,t(key),()=>input.click(),key==='camera'?'rxUse':'')
       }
       button(dialog,t('cancel'),close,'rxCancel')
     }
     async function scan(file,focused=false){
       section('reading')
       button(dialog,t('cancel'),close,'rxCancel')
       let image,canvas,gray
       try{
         if(focused)image=file
         else {
         if(file.size>20*1024*1024||!/^image\/(?:jpeg|png|webp|heic|heif|avif)$/i.test(file.type))throw Error()
         image=await createImageBitmap(file)
         }
         file=null
         if(!active)return
         const scale=Math.min(2,1800/Math.max(image.width,image.height))
         const w=Math.round(image.width*scale),h=Math.round(image.height*scale)
         if(Math.min(w,h)<50)throw Error()
         canvas=document.createElement('canvas')
         canvas.width=w;canvas.height=h
         const ctx=canvas.getContext('2d',{alpha:false})
         ctx.fillStyle='white';ctx.fillRect(0,0,w,h)
         ctx.drawImage(image,0,0,w,h);image.close?.();image=null
         const pixels=ctx.getImageData(0,0,w,h).data
         gray=new Uint8Array(w*h)
         for(let i=0;i<gray.length;i++)gray[i]=(pixels[4*i]*77+pixels[4*i+1]*150+pixels[4*i+2]*29)>>8
         pixels.fill(0);if(!box)canvas.width=0
         const recognize=async (language,sparse)=>{
         stop()
         reader=document.createElement('iframe');reader.hidden=true;reader.title='OCR'
         reader.src='reader/index.html'
         const read=new Promise((resolve,reject)=>{
           reader.onload=async()=>{
             if(!active)return
             try{resolve(await reader.contentWindow.readPrint(language,gray,w,h,sparse))}
             catch{reject(Error())}
           }
           reader.onerror=reject
           timeout=setTimeout(reject,60000)
           dialog.append(reader)
         })
         return await read
         }
         const first=await recognize(lang,false)
         if(!active)return
         const conflict={}
         let rows=parse(first,box,conflict)
         if(box&&!rows.length&&!conflict.multiple){
           const hint=first.toLowerCase()
           const detected=manual?lang:/\b(colirio|envases?|unidosis|oftálmica|microgramos)\b/u.test(hint)?'es':
             /\b(collyre|solution buvable|microgrammes|unidose)\b/u.test(hint)?'fr':lang
           const other=manual||detected!==lang?detected:'en'
           try{
             const second=await recognize(other,true)
             if(!active)return
             rows=parse(second,true)
             if(rows.length)rows[0].weak=true
             lang=detected
           }catch{if(!active)return}
         }
         if(!rows.length){
           if(box&&!focused){choose('fail',canvas);canvas=null;return}
           return choose('fail')
         }
         if(focused){rows[0].strength='';rows[0].weak=true}
         if(rows.length>remaining()||rows.some(r=>keys.some(k=>r[k]?.length>320)))return choose('limit')
         review(rows)
       }catch{if(active)choose('fail')}
       finally{image?.close?.();if(canvas)canvas.width=0;gray?.fill(0);file=null;stop()}
     }
     function review(rows){
       section('check')
       el(dialog,'p',t('guide'))
       const cards=[]
       const refresh=()=>{
         const over=cards.some(c=>c.value().name.length>180||c.value().instructions.length>320||c.value().dosage.length>100)
         warning.textContent=over?t('limit'):cards.length>1&&cards.some(c=>!c.value().dosage)?t('required'):''
         use.disabled=over||!cards.length||cards.some(c=>!c.checked.checked||!c.fields.name.value.trim()||(!c.fields.dose.value.trim()&&cards.length>1))
       }
       for(const row of rows){
         const card=el(dialog,'section','','rxRead')
         if(row.weak)el(card,'p',t('uncertain'),'warning')
         const fields={}
         for(const key of keys){
           const label=el(card,'label',t(key))
           const input=el(label,'input')
           input.type='text';input.autocomplete='off';input.spellcheck=false
           input.value=row[key]||'';input.placeholder=t('missing')
           if(!input.value||row.weak)input.className='rxFlag'
           input.oninput=()=>{checked.checked=false;input.classList.toggle('rxFlag',!input.value.trim());refresh()}
           fields[key]=input
         }
         const label=el(card,'label','','rxCheck')
         const checked=el(label,'input');checked.type='checkbox'
         el(label,'span',t('confirm'));checked.onchange=refresh
         const entry={fields,checked,value:()=>({
           name:[fields.name.value.trim(),fields.strength.value.trim()].filter(Boolean).join(' '),
           dosage:fields.dose.value.trim(),
           instructions:[fields.freq.value.trim(),fields.instructions.value.trim()].filter(Boolean).join(' · ')
         })}
         cards.push(entry)
         button(card,t('remove'),()=>{cards.splice(cards.indexOf(entry),1);card.remove();refresh()},'rxCancel')
       }
       const warning=el(dialog,'p','','warning')
       warning.setAttribute('role','alert')
       const use=button(dialog,t('use'),()=>{
         refresh()
         if(use.disabled||!active||!canStart())return
         const values=cards.map(c=>c.value())
         close();accept(values)
       },'rxUse')
       button(dialog,t('retry'),()=>choose())
       button(dialog,t('cancel'),close,'rxCancel')
       refresh()
     }
     choose()
   }
 }
 return {attach,clear:()=>close()}
})()
