const medicineScan=(()=>{
 const words={
 prep:'Show only the printed medicine details. Cover names, addresses and codes.|Montrez uniquement les médicaments imprimés. Masquez noms, adresses et codes.|Muestre solo los datos impresos del medicamento. Tape nombres, direcciones y códigos.|Nur gedruckte Medikamentendaten zeigen. Namen, Adressen und Codes abdecken.|Mostre só os dados impressos do medicamento. Oculte nomes, moradas e códigos.',
 demo:'Private demo · Sample only. No photo is sent.|Démo privée · Exemple uniquement. Aucune photo envoyée.|Demo privada · Solo un ejemplo. No se envían fotos.|Private Demo · Nur ein Beispiel. Kein Foto wird gesendet.|Demonstração privada · Só um exemplo. Nenhuma foto é enviada.',
 sample:'See an example|Voir un exemple|Ver un ejemplo|Beispiel ansehen|Ver um exemplo',
 send:'I agree — send this photo|J’accepte et j’envoie cette photo|Acepto enviar esta foto|Ich stimme zu und sende das Foto|Aceito enviar esta foto',
 consent:'Send this photo via VYVA to OpenAI to read the medicine details? It may contain health information. AI can make mistakes.|Envoyer cette photo via VYVA à OpenAI pour lire les médicaments ? Elle peut contenir des données de santé. L’IA peut se tromper.|¿Enviar esta foto a OpenAI a través de VYVA para leer los medicamentos? Puede incluir datos de salud. La IA puede equivocarse.|Dieses Foto über VYVA an OpenAI senden, um die Medikamentendaten zu lesen? Es kann Gesundheitsdaten enthalten. KI kann sich irren.|Enviar esta foto através da VYVA à OpenAI para ler os medicamentos? Pode conter dados de saúde. A IA pode errar.',
 retain:'VYVA does not save the photo. OpenAI may retain it for safety checks.|VYVA ne conserve pas la photo. OpenAI peut la conserver à des fins de sécurité.|VYVA no guarda la foto. OpenAI puede conservarla por seguridad.|VYVA speichert das Foto nicht. OpenAI kann es für Sicherheitsprüfungen aufbewahren.|A VYVA não guarda a foto. A OpenAI pode guardá-la por segurança.',
 proceed:'Review sample|Vérifier l’exemple|Revisar ejemplo|Beispiel prüfen|Rever exemplo',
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
 guide:'Compare every field with the original. Some medicines may be missing. Set reminder days and times yourself next.|Comparez chaque champ à l’original. Des médicaments peuvent manquer. Choisissez ensuite les jours et heures de rappel.|Compare cada campo con el original. Pueden faltar medicamentos. Elija después los días y las horas de aviso.|Vergleichen Sie alle Angaben mit dem Original. Medikamente können fehlen. Legen Sie danach Tage und Uhrzeiten selbst fest.|Compare cada campo com o original. Podem faltar medicamentos. Escolha depois os dias e as horas dos lembretes.',
 strength:'Strength|Dosage du produit|Concentración|Wirkstärke|Concentração',
 dose:'Prescribed dose|Dose prescrite|Dosis prescrita|Verordnete Dosis|Dose prescrita',
 freq:'Frequency|Fréquence|Frecuencia|Häufigkeit|Frequência',
 instructions:'Instructions|Consignes|Instrucciones|Anweisungen|Instruções',
 name:'Medicine name|Nom du médicament|Nombre del medicamento|Medikamentenname|Nome do medicamento',
 missing:'Not read — check original|Non lu — vérifiez l’original|Sin leer — revise el original|Nicht erkannt – Original prüfen|Não lido — confira o original',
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
 let close=()=>{}
 // Only the production wizard may post. All review copies are isolated demos.
 const demo=location.origin!=='https://start.vyva.life'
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
       dialog.replaceChildren()
       const h=el(dialog,'h2',t(key));h.tabIndex=-1;h.focus()
       if(demo)el(dialog,'p',t('demo'),'warning')
       dialog.scrollTop=0
     }
     function choose(msg){
       discard();section(box?'box':'rx')
       if(msg)el(dialog,'p',t(msg),'warning').setAttribute('role','alert')
       el(dialog,'p',t('prep'))
       if(demo)button(dialog,t('sample'),()=>consent(null),'rxUse')
       else{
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
       button(dialog,t('manual'),close,'rxCancel')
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
         const jpeg=await new Promise(ok=>photo.toBlob(ok,'image/jpeg',.88))
         if(!active)return
         if(!jpeg||jpeg.size>2800000)throw Error()
         consent(jpeg)
       }catch{if(active)choose('fail')}
       finally{image?.close()}
     }
     function examples(){
       const sample=name=>({name,strength:'',dose:'',freq:'',instructions:''})
       return box?[sample('EXAMPLE A')]:[sample('EXAMPLE A'),sample('EXAMPLE B')]
     }
     function consent(blob){
       section(box?'box':'rx')
       if(photo){
         photo.style.cssText='max-width:100%;max-height:24dvh;display:block;margin:auto'
         dialog.append(photo)
       }else el(dialog,'p',examples().map(r=>r.name).join(' · '),'rxRead')
       el(dialog,'p',t('consent'))
       el(dialog,'small',t('retain'))
       button(dialog,t(demo?'proceed':'send'),()=>demo?review(examples()):send(blob),'rxUse')
       button(dialog,t('change'),()=>choose())
       button(dialog,t('cancel'),close,'rxCancel')
     }
     async function send(blob){
       if(!active||demo||!blob||controller)return
       section('reading')
       button(dialog,t('cancel'),close,'rxCancel')
       controller=new AbortController()
       const timer=setTimeout(()=>controller.abort(),35000)
       try{
         const r=await fetch('https://v2.vyva.life/api/public/med/scan',{
           method:'POST',credentials:'omit',cache:'no-store',redirect:'error',referrerPolicy:'no-referrer',
           headers:{'Content-Type':'image/jpeg','X-Med-Consent':'cloud-v1','X-Med-Source':box?'box':'prescription','X-Med-Language':window.onboardingLanguage||'fr'},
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
       section('check')
       el(dialog,'p',t('guide'))
       if(photo)dialog.append(photo)
       const cards=[]
       const refresh=()=>{
         const over=cards.some(c=>c.value().name.length>180||c.value().instructions.length>320||c.value().dosage.length>100)
         warning.textContent=over?t('limit'):cards.length>1&&cards.some(c=>!c.value().dosage)?t('required'):''
         use.disabled=demo||over||!cards.length||cards.some(c=>!c.checked.checked||!c.fields.name.value.trim()||(!c.fields.dose.value.trim()&&cards.length>1))
       }
       for(const row of rows){
         const card=el(dialog,'section','','rxRead')
         
         const fields={}
         for(const key of keys){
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
         if(demo||use.disabled||!active||!canStart())return
         const values=cards.map(c=>c.value())
         close();accept(values)
       },'rxUse')
       button(dialog,t(demo?'change':'retry'),()=>choose())
       button(dialog,t('cancel'),close,'rxCancel')
       refresh()
     }
     choose()
   }
 }
 return {attach,clear:()=>close()}
})()
