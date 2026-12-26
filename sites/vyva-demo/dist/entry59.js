;(()=>{
 const welcome=document.getElementById('welcome59')
 const picker=document.getElementById('activities56')
 if(!picker){welcome.hidden=true;return}
 picker.inert=true
 function init(){
  const view=welcome.contentWindow
  if(!view.enableWelcome||!picker.contentWindow.enter59)return
  window.returnHome59=(lang,large)=>{
   if(picker.hidden||!document.getElementById('dialogue').hidden)return
   picker.inert=true
   welcome.hidden=false
   view.showWelcome(lang,large)
  }
  view.enableWelcome((lang,large,voice)=>{
   if(welcome.hidden)return
   welcome.hidden=true
   picker.inert=false
   picker.contentWindow.enter59(lang,large,voice)
  })
 }
 picker.addEventListener('load',init)
 welcome.addEventListener('load',init)
 init()
})()
