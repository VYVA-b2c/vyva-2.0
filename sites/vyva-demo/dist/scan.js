const medicineScan=(()=>{
 const words={
 terms:'Terms|Conditions|Condiciones|Bedingungen|Termos',
 policy:'OpenAI data policy|Politique de données d’OpenAI|Política de datos de OpenAI|OpenAI-Datenrichtlinie|Política de dados da OpenAI',
 shortEdit:'Edit photo|Modifier la photo|Editar foto|Foto bearbeiten|Editar foto',
 shortPrivacy:'OpenAI may keep this photo for safety checks. VYVA won’t save it.|OpenAI peut conserver la photo pour des contrôles de sécurité. VYVA ne la conserve pas.|OpenAI puede conservar la foto por seguridad. VYVA no la guarda.|OpenAI kann das Foto für Sicherheitsprüfungen speichern. VYVA speichert es nicht.|A OpenAI pode guardar a foto por segurança. A VYVA não a guarda.',
 compareBox:'Check against the box|Vérifiez sur la boîte|Compare con la caja|Mit der Packung abgleichen|Confira na embalagem',
 verifiedBox:'Matches the box|Conforme à la boîte|Coincide con la caja|Stimmt mit der Packung überein|Corresponde à embalagem',
 doneBox:'Done|Terminé|Listo|Fertig|Concluir',
 sendBox:'Scan with OpenAI|Scanner avec OpenAI|Escanear con OpenAI|Mit OpenAI scannen|Ler com OpenAI',

 clearBox:'No personal details are visible.|Aucune donnée personnelle n’est visible.|No se ven datos personales.|Keine persönlichen Daten sind sichtbar.|Não há dados pessoais visíveis.',


 select:'Drag a rectangle or adjust the edges|Tracez un rectangle ou ajustez les bords|Dibuje un rectángulo o ajuste los bordes|Rechteck ziehen oder Ränder anpassen|Desenhe um retângulo ou ajuste as margens',
 left:'Left|Gauche|Izquierda|Links|Esquerda',
 right:'Right|Droite|Derecha|Rechts|Direita',
 top:'Top|Haut|Arriba|Oben|Topo',
 bottom:'Bottom|Bas|Abajo|Unten|Base',
 cover:'Hide selection|Masquer la sélection|Ocultar selección|Auswahl schwärzen|Ocultar seleção',
 crop:'Keep only selection|Garder la sélection|Conservar selección|Auf Auswahl zuschneiden|Manter só a seleção',
 undo:'Undo|Annuler la modification|Deshacer|Rückgängig|Desfazer',
 next:'Review before sending|Vérifier avant l’envoi|Revisar antes de enviar|Vor dem Senden prüfen|Rever antes de enviar',
 private:'I have hidden all personal details.|J’ai masqué toutes les données personnelles.|He ocultado todos los datos personales.|Ich habe alle persönlichen Daten verdeckt.|Ocultei todos os dados pessoais.',

 prep:'Show only the printed medicine details. Cover names, addresses and codes.|Montrez uniquement les médicaments imprimés. Masquez noms, adresses et codes.|Muestre solo los datos impresos del medicamento. Tape nombres, direcciones y códigos.|Nur gedruckte Medikamentendaten zeigen. Namen, Adressen und Codes abdecken.|Mostre só os dados impressos do medicamento. Oculte nomes, moradas e códigos.',
 send:'I agree — send this photo|J’accepte et j’envoie cette photo|Acepto enviar esta foto|Ich stimme zu und sende das Foto|Aceito enviar esta foto',
 consent:'Send this photo via VYVA to OpenAI to read the medicine details? It may contain health information. AI can make mistakes.|Envoyer cette photo via VYVA à OpenAI pour lire les médicaments ? Elle peut contenir des données de santé. L’IA peut se tromper.|¿Enviar esta foto a OpenAI a través de VYVA para leer los medicamentos? Puede incluir datos de salud. La IA puede equivocarse.|Dieses Foto über VYVA an OpenAI senden, um die Medikamentendaten zu lesen? Es kann Gesundheitsdaten enthalten. KI kann sich irren.|Enviar esta foto através da VYVA à OpenAI para ler os medicamentos? Pode conter dados de saúde. A IA pode errar.',
 retain:'VYVA does not save the photo. OpenAI may retain it for safety checks.|VYVA ne conserve pas la photo. OpenAI peut la conserver à des fins de sécurité.|VYVA no guarda la foto. OpenAI puede conservarla por seguridad.|VYVA speichert das Foto nicht. OpenAI kann es für Sicherheitsprüfungen aufbewahren.|A VYVA não guarda a foto. A OpenAI pode guardá-la por segurança.',
 offline:'Scan unavailable. Please type the details.|Lecture indisponible. Saisissez les informations.|Escaneo no disponible. Escriba los datos.|Scan nicht verfügbar. Bitte Daten eingeben.|Leitura indisponível. Introduza os dados.',
 change:'Choose again|Choisir à nouveau|Elegir otra vez|Neu auswählen|Escolher novamente',
 local:'You will see the photo before sending.|Vous verrez la photo avant l’envoi.|Verá la foto antes de enviarla.|Sie sehen das Foto vor dem Senden.|Verá a foto antes do envio.',

 manual:'Type it myself|Saisir moi-même|Escribir a mano|Selbst eingeben|Escrever à mão',
 required:'Check each name and enter each prescribed dose before adding multiple medicines.|Vérifiez les noms et saisissez les doses prescrites avant d’ajouter plusieurs médicaments.|Revise cada nombre e introduzca cada dosis prescrita para añadir varios medicamentos.|Bei mehreren Medikamenten bitte jeden Namen prüfen und die verordnete Dosis angeben.|Confira cada nome e introduza cada dose prescrita para adicionar vários medicamentos.',
 box:'Scan box|Scanner la boîte|Escanear caja|Packung scannen|Ler caixa',
 rx:'Scan prescription|Scanner l’ordonnance|Escanear receta|Rezept scannen|Ler receita',
 reading:'Reading photo…|Lecture de la photo…|Leyendo la foto…|Foto wird gelesen…|A ler a foto…',
 cancel:'Cancel|Annuler|Cancelar|Abbrechen|Cancelar',
 check:'Check each medicine|Vérifiez chaque médicament|Revise cada medicamento|Jedes Medikament prüfen|Confira cada medicamento',
 guide:'Check for missing medicines or errors.|Vérifiez les oublis et les erreurs.|Compruebe si faltan medicamentos o hay errores.|Prüfen Sie, ob Medikamente fehlen oder Angaben falsch sind.|Verifique se faltam medicamentos ou se há erros.',
 strength:'Strength|Dosage du produit|Concentración|Wirkstärke|Concentração',
 dose:'Prescribed dose|Dose prescrite|Dosis prescrita|Verordnete Dosis|Dose prescrita',
 freq:'Frequency|Fréquence|Frecuencia|Häufigkeit|Frequência',
 instructions:'Instructions|Consignes|Instrucciones|Anweisungen|Instruções',
 name:'Medicine name|Nom du médicament|Nombre del medicamento|Medikamentenname|Nome do medicamento',
 missing:'Not read — check original|Non lu — vérifiez l’original|Sin leer — revise el original|Nicht erkannt – Original prüfen|Não lido — confira o original',
 confirm:'Matches the prescription|Conforme à l’ordonnance|Coincide con la receta|Stimmt mit dem Rezept überein|Corresponde à receita',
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
 let close=()=>{}
 function attach(panel,{translate,button,el,canStart,remaining,accept}){
   const t=k=>translate(words[k])
   if(location.origin!=='https://start.vyva.life')return
   const tools=el(panel,'div','','rxScan')
   const note=el(panel,'small','','rxHint')
   note.setAttribute('role','status')
   button(tools,t('box'),()=>start(true))
   button(tools,t('rx'),()=>start(false))
   function manual(){
     close()
     panel.querySelector('[data-rx="name"]')?.focus()
   }
   function start(box){
     if(!canStart()){note.textContent=t('save');return}
     close()
     let active=true,controller,photo
     const dialog=el(document.body,'dialog','','rxDialog')
     dialog.dataset.verbatim=''
     dialog.setAttribute('aria-label',t(box?'box':'rx'))
     const discard=()=>{if(photo)photo.width=0;photo=null}
     close=()=>{
       if(!active)return
       active=false;controller?.abort();discard()
       window.removeEventListener('pagehide',close)
       dialog.close();dialog.replaceChildren();dialog.remove()
       close=()=>{}
     }
     window.addEventListener('pagehide',close)
     dialog.oncancel=e=>{e.preventDefault();close()}
     dialog.showModal()
     function section(key){
       dialog.classList.remove('brief')
       dialog.replaceChildren()
       const h=el(dialog,'h2',t(key));h.tabIndex=-1;h.focus()
       dialog.scrollTop=0
     }
     function choose(msg){
       discard();section(box?'box':'rx')
       if(msg)el(dialog,'p',t(msg),'warning').setAttribute('role','alert')
       if(!box)el(dialog,'p',t('prep'))
       {
         el(dialog,'p',t('local'))
         for(const key of ['camera','upload']){
           const input=el(dialog,'input');input.type='file';input.hidden=true
           input.accept='image/*'
           if(key==='camera')input.setAttribute('capture','environment')
           input.onchange=()=>{
             const file=input.files[0];input.value=''
             if(file&&active)prepare(file)
           }
           button(dialog,t(key),()=>input.click(),key==='camera'?'rxUse':'')
         }
       }
       button(dialog,t('manual'),manual,'rxCancel')
     }
     async function prepare(file){
       section(box?'box':'rx')
       button(dialog,t('cancel'),close,'rxCancel')
       let image
       try{
         if(file.size>20*1024*1024||!/^image\/(?:jpeg|png|webp|heic|heif|avif)$/i.test(file.type))throw Error()
         image=await createImageBitmap(file)
         if(!active)return
         const scale=Math.min(1,1800/Math.max(image.width,image.height))
         photo=document.createElement('canvas')
         photo.width=Math.round(image.width*scale);photo.height=Math.round(image.height*scale)
         if(Math.min(photo.width,photo.height)<80)throw Error()
         const ctx=photo.getContext('2d',{alpha:false})
         ctx.fillStyle='white';ctx.fillRect(0,0,photo.width,photo.height)
         ctx.drawImage(image,0,0,photo.width,photo.height)
         await encodePhoto(photo)
       }catch{if(active)choose('fail')}
       finally{image?.close()}
     }
     async function encodePhoto(canvas){
       const blob=await new Promise(ok=>canvas.toBlob(ok,'image/jpeg',.9))
       if(!active||photo!==canvas)return
       if(!blob||blob.size>2800000)return choose('fail')
       consent(blob)
     }
     function edit(){
       section(box?'box':'rx')
       const original=photo
       const steps=[]
       el(dialog,'p',t('prep'))
       const canvas=el(dialog,'canvas')
       canvas.style.cssText='display:block;width:100%;height:auto;touch-action:none;cursor:crosshair'
       canvas.setAttribute('aria-label',t('select'))
       const ctx=canvas.getContext('2d',{alpha:false})
       const limits=el(dialog,'details')
       el(limits,'summary',t('select'))
       const sliders=['left','top','right','bottom'].map(key=>{
         const label=el(limits,'label',t(key))
         const input=el(label,'input')
         input.type='range';input.min=0;input.max=100;input.style.width='100%'
         input.oninput=draw
         return input
       })
       const crop=button(dialog,t('crop'),()=>apply(true))
       const cover=button(dialog,t('cover'),()=>apply(false))
       const undo=button(dialog,t('undo'),()=>{if(!changed)steps.pop();reset()})
       const next=button(dialog,t('next'),finish,'rxUse')
       button(dialog,t('manual'),manual,'rxCancel')
       button(dialog,t('cancel'),close,'rxCancel')
       let width,height,drag=null,changed=false
       function rect(){
         const [x,y,r,b]=sliders.map((s,i)=>Math.round(+s.value*(i%2?height:width)/100))
         return [Math.min(x,r),Math.min(y,b),Math.abs(x-r),Math.abs(y-b)]
       }
       function paint(){
         canvas.width=original.width;canvas.height=original.height
         ctx.drawImage(original,0,0)
         for(const op of steps){
           if(op.crop){
             const block=ctx.getImageData(...op.rect)
             canvas.width=block.width;canvas.height=block.height
             ctx.putImageData(block,0,0)
           }else{
             ctx.fillStyle='#000';ctx.fillRect(...op.rect)
           }
         }
         width=canvas.width;height=canvas.height
       }
       function reset(){
         sliders.forEach((s,i)=>s.value=i<2?0:100)
         drag=null;draw()
       }
       function draw(){
         paint()
         const [x,y,w,h]=rect()
         changed=w!==width||h!==height
         crop.disabled=!changed||w<80||h<80
         cover.disabled=!changed||!w||!h
         undo.disabled=!steps.length&&!changed
         next.disabled=changed
         if(changed){
           ctx.strokeStyle='#8623ef';ctx.lineWidth=Math.max(3,width/100)
           ctx.strokeRect(x,y,w,h)
         }
       }
       function apply(crop){
         steps.push({crop,rect:rect()});reset()
       }
       function move(e){
         const b=canvas.getBoundingClientRect()
         if(drag!==e.pointerId)return
         sliders[2].value=(e.clientX-b.left)*100/b.width
         sliders[3].value=(e.clientY-b.top)*100/b.height
         draw()
       }
       canvas.onpointerdown=e=>{
         if(!e.isPrimary||drag!==null)return
         drag=e.pointerId;canvas.setPointerCapture(drag)
         move(e);sliders[0].value=sliders[2].value;sliders[1].value=sliders[3].value;draw()
       }
       canvas.onpointermove=move
       canvas.onpointerup=e=>{move(e);drag=null}
       canvas.onpointercancel=reset
       async function finish(){
         if(changed||!active||photo!==original)return
         paint()
         canvas.onpointerdown=canvas.onpointermove=canvas.onpointerup=canvas.onpointercancel=null
         original.width=0;photo=canvas
         section(box?'box':'rx')
         button(dialog,t('cancel'),close,'rxCancel')
         try{
           await encodePhoto(canvas)
         }catch{if(active)choose('fail')}
       }
       reset()
     }
     function consent(blob){
       section(box?'box':'rx')
       {
         dialog.classList.add('brief')
         const strip=el(dialog,'div','','strip')
         photo.style.cssText='max-width:42%;max-height:17dvh;display:block'
         strip.append(photo)
         button(strip,t('shortEdit'),edit,'rxAdjust')
         const terms=el(dialog,'details','','boxTerms')
         el(terms,'summary',t('terms'))
         el(terms,'small',t('shortPrivacy'))
         const policy=el(terms,'a',t('policy'))
         policy.href='https://developers.openai.com/api/docs/guides/your-data'
         policy.target='_blank';policy.rel='noopener noreferrer'
       }
       const label=el(dialog,'label','','rxCheck')
       const checked=el(label,'input');checked.type='checkbox'
       el(label,'span',t(box?'clearBox':'private'))
       const submit=button(dialog,t('sendBox'),()=>{if(checked.checked)send(blob)},'rxUse')
       submit.disabled=true;checked.onchange=()=>{submit.disabled=!checked.checked}
       button(dialog,t('cancel'),close,'rxCancel')
     }
     async function send(blob){
       if(!active||!blob||controller||location.origin!=='https://start.vyva.life')return
       section('reading')
       button(dialog,t('cancel'),close,'rxCancel')
       controller=new AbortController()
       const timer=setTimeout(()=>controller.abort(),35000)
       try{
         const r=await fetch('https://v2.vyva.life/api/public/med/scan',{
           method:'POST',credentials:'omit',cache:'no-store',redirect:'error',referrerPolicy:'no-referrer',
           headers:{'Content-Type':'image/jpeg','X-Med-Consent':'cloud-v2','X-Med-Request':crypto.randomUUID(),'X-Med-Source':box?'box':'prescription','X-Med-Language':window.onboardingLanguage||'fr'},
           signal:controller.signal,body:blob
         })
         if(!active)return
         if(!r.ok)return choose(r.status===422?'fail':'offline')
         const {medicines}=await r.json()
         if(!active)return
         if(!Array.isArray(medicines)||!medicines.length||box&&medicines.length!==1||
            medicines.some(row=>!row||keys.some(k=>typeof row[k]!=='string'||row[k].length>320)||!row.name.trim()||box&&(row.dose||row.freq||row.instructions)))return choose('fail')
         if(medicines.length>remaining())return choose('limit')
         review(medicines)
       }catch{if(active)choose('offline')}
       finally{clearTimeout(timer);controller=null}
     }
     function review(rows){
       section(box?'compareBox':'check')
       dialog.classList.add('brief')
       if(!box)el(dialog,'p',t('guide'))
       if(photo)dialog.append(photo)
       const cards=[]
       const refresh=()=>{
         const over=cards.some(c=>c.value().name.length>180||c.value().instructions.length>320||c.value().dosage.length>100)
         warning.textContent=over?t('limit'):cards.length>1&&cards.some(c=>!c.value().dosage)?t('required'):''
         use.disabled=over||!cards.length||cards.some(c=>!c.checked.checked||!c.fields.name.value.trim()||(!box&&cards.length>1&&!c.fields.dose.value.trim()))
       }
       for(const row of rows){
         const card=el(dialog,'section','','rxRead')
         
         const fields={}
         if(!box&&rows.length>1)el(card,'strong',String(cards.length+1)+' / '+rows.length,'count')
         for(const key of (box?['name','strength']:keys)){
           const label=el(card,'label',t(key))
           const input=el(label,'input')
           input.type='text';input.autocomplete='off';input.spellcheck=false
           input.value=row[key]||'';input.placeholder=t('missing')
           if(!input.value)input.className='rxFlag'
           input.oninput=()=>{checked.checked=false;input.classList.toggle('rxFlag',!input.value.trim());refresh()}
           fields[key]=input
         }
         const label=el(card,'label','','rxCheck')
         const checked=el(label,'input');checked.type='checkbox'
         el(label,'span',t(box?'verifiedBox':'confirm'));checked.onchange=refresh
         const entry={fields,checked,value:()=>({
           name:[fields.name.value.trim(),fields.strength.value.trim()].filter(Boolean).join(' '),
           dosage:box?'':fields.dose.value.trim(),
           instructions:box?'':[fields.freq.value.trim(),fields.instructions.value.trim()].filter(Boolean).join(' · ')
         })}
         cards.push(entry)
         if(!box)button(card,t('remove'),()=>{cards.splice(cards.indexOf(entry),1);card.remove();if(!cards.length)return choose();dialog.querySelectorAll('.count').forEach((n,i)=>n.textContent=cards.length>1?(i+1)+' / '+cards.length:'');refresh()},'rxCancel')
       }
       const warning=el(dialog,'p','','warning')
       warning.setAttribute('role','alert')
       const use=button(dialog,t('use'),()=>{
         refresh()
         if(use.disabled||!active||!canStart())return
         const values=cards.map(c=>c.value())
         close();accept(values)
       },'rxUse')
       button(dialog,t('cancel'),close,'rxCancel')
       refresh()
     }
     choose()
   }
 }
 return {attach,clear:()=>close()}
})()


