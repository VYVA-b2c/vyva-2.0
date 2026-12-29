// Read only printed text. Keep the image and OCR text out of storage and network requests.
const medicineScan=(()=>{
 const words={
 language:'Printed language|Langue du texte|Idioma del texto|Sprache des Textes|Idioma do texto',
 required:'Check each name and enter each prescribed dose before adding multiple medicines.|Vérifiez les noms et saisissez les doses prescrites avant d’ajouter plusieurs médicaments.|Revise cada nombre e introduzca cada dosis prescrita para añadir varios medicamentos.|Bei mehreren Medikamenten bitte jeden Namen prüfen und die verordnete Dosis angeben.|Confira cada nome e introduza cada dose prescrita para adicionar vários medicamentos.',
 box:'Scan box|Scanner la boîte|Escanear caja|Packung scannen|Ler caixa',
 rx:'Scan prescription|Scanner l’ordonnance|Escanear receta|Rezept scannen|Ler receita',
 privacy:'Printed text only. Photos stay on this device. VYVA keeps no copy.|Texte imprimé uniquement. La photo reste sur cet appareil. VYVA ne garde aucune copie.|Solo texto impreso. La foto queda en este dispositivo. VYVA no guarda copias.|Nur Druckschrift. Das Foto bleibt auf diesem Gerät. VYVA speichert keine Kopie.|Apenas texto impresso. A foto fica neste dispositivo. A VYVA não guarda cópias.',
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
 fail:'Couldn’t read this photo. Try a clear photo of printed text or type the details below.|Photo illisible. Photographiez le texte imprimé ou saisissez les données ci-dessous.|No se pudo leer. Pruebe otra foto del texto impreso o escriba los datos abajo.|Foto nicht lesbar. Bitte Druckschrift fotografieren oder Angaben unten eintragen.|Não foi possível ler. Tente outra foto do texto impresso ou escreva os dados abaixo.',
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
 function parse(tsv,box){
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
   const strength=/\b\d+(?:[.,]\d+)?\s*(?:mg|mcg|[μµu]g|g|ml|iu|ui|ie|%)\b(?:\s*\/\s*(?:\d+(?:[.,]\d+)?\s*)?(?:ml|g|mg)\b)?/iu
   const privateLine=/^(?:patient|paciente|name|nom|nome|nombre|geburt|date|doctor|docteur|dr\.?|tel|address|adresse|dirección|morada|arzt|pharmacie|id|nif|nss|dob|prescription|ordonnance|receta|rezept|receita)\b/iu
   const all=Array.from(lines.values())
   for(let i=0;i<all.length;i++){
     const row=all[i]
     // Join a separate strength line only if the printed name also occurs in a local catalogue.
     const next=all[i+1]
     if(next&&strength.exec(next.text)?.index===0&&!strength.test(row.text)&&row.text.length>=3&&!privateLine.test(row.text)){
       const prefix=row.text.toLowerCase()+' '
       if([window.vyvaMedicineNames,window.vyvaFrenchNames].some(list=>list?.some(n=>n.toLowerCase().startsWith(prefix)))){
         row.text+=' '+next.text;row.weak||=next.weak;i++
       }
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
           else current[key]=value
           current.weak||=row.weak
         }
         continue
       }
       const match=strength.exec(value)
       if(idx===0||(match&&match.index>1&&/^\p{L}/u.test(value)&&! /^(take|prendre|tomar|tome|einnehmen|aplicar|inject|injecter|apply|dose|dosis|contains|contient|contiene|enthält|contém)\b/iu.test(value))){
         const name=match?value.slice(0,match.index).trim():value
         if(!name||name.length>180){current=null;continue}
         // Keep combined strengths and qualifiers intact. Never infer a dose from strength.
         const printed=match?value.slice(match.index).trim():''
         const parts=printed.split(/\s+(?=(?:take|prendre|tomar|tome|einnehmen|aplicar|apply)\s)/iu)
         current={name,strength:parts.shift(),weak:row.weak}
         if(parts.length&&!box)current.instructions=parts.join(' ')
         rows.push(current)
       }else if(current&&!box&&/^(take|prendre|tomar|tome|einnehmen|aplicar|apply)\s/iu.test(text)){
         current.instructions=[current.instructions,text].filter(Boolean).join(' ')
         current.weak||=row.weak
       }else if(text)current=null
     }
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
     let active=true,reader,timeout,lang=window.onboardingLanguage||'fr'
     const dialog=el(document.body,'dialog','','rxDialog')
     dialog.dataset.verbatim=''
     dialog.setAttribute('aria-label',t(box?'box':'rx'))
     const stop=()=>{clearTimeout(timeout);reader?.remove();reader=null}
     close=()=>{
       if(!active)return
       close=()=>{}
       active=false;stop()
       dialog.close();dialog.replaceChildren();dialog.remove()
     }
     dialog.oncancel=e=>{e.preventDefault();close()}
     dialog.showModal()
     const section=key=>{
       dialog.replaceChildren()
       const h=el(dialog,'h2',t(key));h.tabIndex=-1;h.focus()
       dialog.scrollTop=0
     }
     function choose(msg){
       section(box?'box':'rx')
       if(msg)el(dialog,'p',t(msg),'warning').setAttribute('role','alert')
       el(dialog,'p',t('privacy'))
       const picker=el(el(dialog,'label',t('language')),'select')
       for(const [id,title] of Object.entries({en:'English',fr:'Français',es:'Español',de:'Deutsch',pt:'Português'}))el(picker,'option',title).value=id
       picker.value=lang;picker.onchange=()=>{lang=picker.value}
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
     async function scan(file){
       section('reading')
       button(dialog,t('cancel'),close,'rxCancel')
       let image,canvas,gray
       try{
         if(file.size>20*1024*1024||!/^image\/(?:jpeg|png|webp|heic|heif|avif)$/i.test(file.type))throw Error()
         image=await createImageBitmap(file)
         file=null
         if(!active)return
         const scale=Math.min(2,1800/Math.max(image.width,image.height))
         const w=Math.round(image.width*scale),h=Math.round(image.height*scale)
         if(Math.min(w,h)<50)throw Error()
         canvas=document.createElement('canvas')
         canvas.width=w;canvas.height=h
         const ctx=canvas.getContext('2d',{alpha:false})
         ctx.fillStyle='white';ctx.fillRect(0,0,w,h)
         ctx.drawImage(image,0,0,w,h);image.close();image=null
         const pixels=ctx.getImageData(0,0,w,h).data
         gray=new Uint8Array(w*h)
         for(let i=0;i<gray.length;i++)gray[i]=(pixels[4*i]*77+pixels[4*i+1]*150+pixels[4*i+2]*29)>>8
         pixels.fill(0);canvas.width=0
         reader=document.createElement('iframe');reader.hidden=true;reader.title='OCR'
         reader.src='reader/index.html'
         const read=new Promise((resolve,reject)=>{
           reader.onload=async()=>{
             if(!active)return
             try{resolve(await reader.contentWindow.readPrint(lang,gray,w,h))}
             catch{reject(Error())}
           }
           reader.onerror=reject
           timeout=setTimeout(reject,60000)
           dialog.append(reader)
         })
         const rows=parse(await read,box)
         if(!active)return
         if(!rows.length)return choose('fail')
         if(rows.length>remaining()||rows.some(r=>keys.some(k=>r[k]?.length>320)))return choose('limit')
         review(rows)
       }catch{if(active)choose('fail')}
       finally{image?.close();if(canvas)canvas.width=0;gray?.fill(0);file=null;stop()}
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

