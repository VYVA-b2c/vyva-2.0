// Read only printed text. Keep the image and OCR text out of storage and network requests.
const medicineScan=(()=>{
 const words={
 point:'Use AI on this device to read the box? Your photo stays here. Check the result before saving.|Utiliser l’IA sur cet appareil pour lire la boîte ? La photo reste ici. Vérifiez le résultat avant de valider.|¿Usar la IA de este dispositivo para leer la caja? La foto se queda aquí. Revise el resultado antes de guardar.|Packung mit KI auf diesem Gerät lesen? Das Foto bleibt hier. Bitte vor dem Speichern prüfen.|Usar IA neste dispositivo para ler a caixa? A foto fica aqui. Confira antes de guardar.',
 aiPhoto:'Take a photo with AI|Prendre une photo avec l’IA|Hacer foto con IA|Foto mit KI aufnehmen|Tirar foto com IA',
 aiFile:'Read a photo with AI|Lire une photo avec l’IA|Leer una foto con IA|Foto mit KI lesen|Ler uma foto com IA',
 manual:'Type it myself|Saisir moi-même|Escribir a mano|Selbst eingeben|Escrever à mão',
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
 // On-device glyph classifier. Synthetic type only, 12x16 mask + aspect ratio,
 // 80 ReLU units, 37 classes. Signed int8 weights scaled by 64.
 function visualBrand(gray,w,h){
   const [alphabet,...params]=["0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ\u00ae", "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"]
   const [a,b,c,d]=params.map(x=>new Int8Array(Uint8Array.from(atob(x),v=>v.charCodeAt(0)).buffer))
   const stride=w+1, integral=new Uint32Array(stride*(h+1))
   for(let y=0;y<h;y++){
     let sum=0
     for(let x=0;x<w;x++){
       sum+=gray[y*w+x]
       const k=(y+1)*stride+x+1
       integral[k]=integral[k-stride]+sum
     }
   }
   const ink=new Uint8Array(gray.length),r=Math.max(15,Math.round(Math.min(w,h)/22))
   for(let y=1;y<h-1;y++){
     const top=Math.max(0,y-r),bottom=Math.min(h,y+r)
     for(let x=1;x<w-1;x++){
       const l=Math.max(0,x-r),u=Math.min(w,x+r)
       const mean=(integral[bottom*stride+u]-integral[top*stride+u]-integral[bottom*stride+l]+integral[top*stride+l])/((u-l)*(bottom-top))
       if(gray[y*w+x]<mean-40)ink[y*w+x]=1
     }
   }
   const queue=new Int32Array(ink.length),rects=[]
   for(let p=0;p<ink.length;p++){
     if(ink[p]!==1)continue
     let l=w,t=h,u=0,v=0,n=1
     queue[0]=p;ink[p]=2
     for(let j=0;j<n;j++){
       const q=queue[j],x=q%w,y=Math.floor(q/w)
       l=Math.min(l,x);u=Math.max(u,x);t=Math.min(t,y);v=Math.max(v,y)
       for(let s=q-w;s<=q+w;s+=w)for(let k=s-1;k<=s+1;k++)if(ink[k]===1){ink[k]=2;queue[n++]=k}
     }
     const height=v-t+1,width=u-l+1
     if(height>=12&&width>=2&&width<height*1.65&&height<h*.55&&n>height*width*.08)rects.push({l,t,u,v,height,width,mid:(v+t)/2})
     if(rects.length>1200)return
   }
   function classify(g){
     const x=new Float32Array(193),count=new Uint32Array(192)
     for(let j=0;j<g.height;j++)for(let i=0;i<g.width;i++){
       const k=Math.floor(j*16/g.height)*12+Math.floor(i*12/g.width)
       x[k]+=ink[(g.t+j)*w+g.l+i]?1:0;count[k]++
     }
     for(let i=0;i<192;i++)x[i]/=count[i]||1
     x[192]=Math.min(1,.7*g.width/g.height)
     const logits=Float32Array.from(d)
     for(let i=0;i<80;i++){
       let z=b[i]
       for(let k=0;k<193;k++)z+=x[k]*a[k*80+i]
       if(z>0)for(let j=0;j<alphabet.length;j++)logits[j]+=z*c[i*alphabet.length+j]/64
     }
     return alphabet[logits.indexOf(Math.max(...logits))]
   }
   const candidates=[]
   for(const seed of rects.sort((x,y)=>y.height-x.height).slice(0,40)){
     if(seed.height<18)break
     const line=rects.filter(g=>Math.abs(g.mid-seed.mid)<.38*seed.height&&g.height>=seed.height*.51&&g.height<=seed.height*1.45).sort((x,y)=>x.l-y.l)
     if(line.length<4||line.length>28||line.some((g,i)=>i&&g.l-line[i-1].u>seed.height*.65))continue
     const left=line[0].l,right=line.at(-1).u,top=Math.min(...line.map(g=>g.t)),bottom=Math.max(...line.map(g=>g.v))
     if(candidates.some(g=>Math.abs(g.top-top)<seed.height*.4))continue
     const glyphs=line.map(classify)
     const mark=glyphs.indexOf('®')
     const word=glyphs.slice(0,mark<0?line.length:mark).join('').replace(/0/g,'O')
     if(mark>=4)candidates.push({left,right:line[mark-1].u,top,bottom,word,height:seed.height})
     if(mark!==-1)continue
     candidates.push({left,right,top,bottom,word,height:seed.height})
   }
   const best=candidates[0]
   if(!best||best.word.length<4||best.word.length>25)return
   const pad=Math.ceil(best.height*.18)
   const left=Math.max(0,best.left-pad),right=Math.min(w,best.right+pad)
   const top=Math.max(0,best.top-pad),bottom=Math.min(h,best.bottom+pad)
   const width=right-left,height=bottom-top,data=new Uint8Array(width*height)
   for(let y=0;y<height;y++)data.set(gray.subarray((top+y)*w+left,(top+y)*w+right),y*width)
   return {word:best.word,data,width,height}
 }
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
     let active=true,reader,timeout,failed=false,manual=false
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
       el(dialog,'p',t(box?'point':'privacy'))
       if(msg==='fail')failed=true
       if(failed&&!box){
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
         button(dialog,t(box?(key==='camera'?'aiPhoto':'aiFile'):key),()=>input.click(),key==='camera'?'rxUse':'')
       }
       button(dialog,t(box?'manual':'cancel'),close,'rxCancel')
     }
     async function scan(file){
       section('reading')
       button(dialog,t('cancel'),close,'rxCancel')
       let image,canvas,gray,area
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
         ctx.drawImage(image,0,0,w,h);image.close?.();image=null
         const pixels=ctx.getImageData(0,0,w,h).data
         gray=new Uint8Array(w*h)
         for(let i=0;i<gray.length;i++)gray[i]=(pixels[4*i]*77+pixels[4*i+1]*150+pixels[4*i+2]*29)>>8
         pixels.fill(0);canvas.width=0
         const recognize=async (language,sparse,area)=>{
         stop()
         reader=document.createElement('iframe');reader.hidden=true;reader.title='OCR'
         reader.src='reader/index.html'
         const read=new Promise((resolve,reject)=>{
           reader.onload=async()=>{
             if(!active)return
             try{resolve(await reader.contentWindow.readPrint(language,area?.data||gray,area?.width||w,area?.height||h,sparse))}
             catch{reject(Error())}
           }
           reader.onerror=reject
           timeout=setTimeout(reject,60000)
           dialog.append(reader)
         })
         return await read
         }
         area=box?visualBrand(gray,w,h):null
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
             rows=parse(second,true,conflict)
             if(rows.length)rows[0].weak=true
             lang=detected
           }catch{if(!active)return}
         }
         if(box&&area&&!conflict.multiple){
           const key=s=>s.toUpperCase().replace(/[®™]/g,'').trim()
           const matches=s=>s.length>=4&&s===area.word
           if(!rows.length||!matches(key(rows[0].name))){
             const isolated=await recognize('en',false,area)
             if(!active)return
             const hit=parse(isolated,true)
             if(hit.length===1&&matches(key(hit[0].name))&&!hit[0].strength){
               if(rows.length&&rows[0].strength&&key(rows[0].name)!==key(hit[0].name))rows=[]
               else rows=[{name:hit[0].name,weak:true}]
             }else if(!rows[0]?.strength)rows=[]
           }
           area.data.fill(0)
         }
         if(!rows.length||conflict.multiple)return choose('fail')
         if(rows.length>remaining()||rows.some(r=>keys.some(k=>r[k]?.length>320)))return choose('limit')
         review(rows)
       }catch{if(active)choose('fail')}
       finally{area?.data.fill(0);image?.close?.();if(canvas)canvas.width=0;gray?.fill(0);file=null;stop()}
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
