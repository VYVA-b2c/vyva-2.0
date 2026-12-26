const words={"en": ["What shall we do today?", "Discover what VYVA can do for you.\nChoose your activities and decide how and when we stay in touch.", "Talk to VYVA", "Tell me what you enjoy and I’ll guide you step by step.", "Choose my activities", "Browse the activities and choose at your own pace.", "Language", "Large text"], "fr": ["On fait quoi aujourd’hui ?", "Découvrez ce que VYVA peut faire pour vous.\nChoisissez vos activités et décidez comment et quand nous restons en contact.", "Parler à VYVA", "Dites-moi ce que vous aimez et je vous guiderai pas à pas.", "Choisir mes activités", "Parcourez les activités et faites votre choix à l’écran.", "Langue", "Grands caractères"], "es": ["¿Qué hacemos hoy?", "Descubre lo que VYVA puede hacer por ti.\nElige tus actividades y decide cómo y cuándo seguimos en contacto.", "Hablar con VYVA", "Cuéntame qué te gusta y te guiaré paso a paso.", "Elegir mis actividades", "Consulta las actividades y elige a tu ritmo.", "Idioma", "Texto grande"], "de": ["Was machen wir heute?", "Entdecken Sie, was VYVA für Sie tun kann.\nWählen Sie Ihre Aktivitäten und entscheiden Sie, wie und wann wir in Kontakt bleiben.", "Mit VYVA sprechen", "Erzählen Sie mir, was Ihnen gefällt. Ich begleite Sie Schritt für Schritt.", "Aktivitäten auswählen", "Sehen Sie sich die Aktivitäten an und wählen Sie in Ruhe aus.", "Sprache", "Große Schrift"], "pt": ["O que vamos fazer hoje?", "Descubra o que a VYVA pode fazer por si.\nEscolha as suas atividades e decida como e quando mantemos o contacto.", "Falar com a VYVA", "Diga-me do que gosta e vou acompanhar cada passo.", "Escolher as minhas atividades", "Veja as atividades e escolha com calma.", "Idioma", "Texto grande"]}
const el=id=>document.getElementById(id),select=el('lang'),size=el('size')
const supported=k=>Object.hasOwn(words,k)
select.value=[new URLSearchParams(parent.location.search).get('lang'),navigator.language.slice(0,2),'en'].find(supported)
function translate(){
 const w=words[select.value]
 document.documentElement.lang=select.value
 document.title='VYVA · '+w[0]
 ;['hello','intro','voice','guide','manual','browse'].forEach((key,i)=>el(key).textContent=w[i])
 const emphasis=document.createElement('em')
 const split=w[0].lastIndexOf(' ',w[0].length-3)+1
 emphasis.textContent=w[0].slice(split)
 el('hello').replaceChildren(w[0].slice(0,split),emphasis)
 select.setAttribute('aria-label',w[6])
 size.setAttribute('aria-label',w[7])
}
translate()
select.onchange=translate
size.onclick=()=>{
 const large=document.body.classList.toggle('big')
 size.setAttribute('aria-pressed',String(large))
 size.textContent=large?'A−':'A+'
}

if(parent===window) location.replace('./?lang='+select.value)
window.showWelcome=(lang,large)=>{
 if(supported(lang))select.value=lang
 if(document.body.classList.contains('big')!==large)size.click()
 translate()
 scrollTo(0,0)
 select.focus({preventScroll:true})
}
window.enableWelcome=enter=>{
 for(const id of ['talk','explore']){
  el(id).onclick=()=>enter(select.value,document.body.classList.contains('big'),id==='talk')
  el(id).disabled=false
 }
}
