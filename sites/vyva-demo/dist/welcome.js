const words={"en":["What shall we do today?","Talk to VYVA","Choose my activities","Language","Large text"],"fr":["On fait quoi aujourd’hui ?","Parler à VYVA","Choisir mes activités","Langue","Grands caractères"],"es":["¿Qué hacemos hoy?","Hablar con VYVA","Elegir mis actividades","Idioma","Texto grande"],"de":["Was machen wir heute?","Mit VYVA sprechen","Aktivitäten auswählen","Sprache","Große Schrift"],"pt":["O que vamos fazer hoje?","Falar com a VYVA","Escolher as minhas atividades","Idioma","Texto grande"]}
const el=id=>document.getElementById(id),select=el('lang'),size=el('size')
const supported=k=>Object.hasOwn(words,k)
select.value=[new URLSearchParams(parent.location.search).get('lang'),navigator.language.slice(0,2),'en'].find(supported)
function translate(){
 const w=words[select.value]
 document.documentElement.lang=select.value
 document.title='VYVA · '+w[0]
 ;['hello','voice','manual'].forEach((key,i)=>el(key).textContent=w[i])
 const emphasis=document.createElement('em')
 const split=w[0].lastIndexOf(' ',w[0].length-3)+1
 emphasis.textContent=w[0].slice(split)
 el('hello').replaceChildren(w[0].slice(0,split),emphasis)
 select.setAttribute('aria-label',w[3])
 size.setAttribute('aria-label',w[4])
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
