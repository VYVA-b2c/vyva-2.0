let tripFrame,afterTrip,chosenTrip
window.tripComplete=false
function openTrip(lang,big,after,edit=false){
 if(tripFrame)return
 afterTrip=after
 const frame=tripFrame=document.createElement('iframe')
 frame.title='VYVA · Extraordinary Journeys'
 frame.style.cssText='position:fixed;inset:0;width:100%;height:100%;border:0;z-index:11000;background:#fff5ee'
 window.tripInput={lang,big,previous:chosenTrip?.state,edit}
 frame.src='journeys.html'
 for(const el of document.querySelectorAll('.shell,#activities56,footer')){el.dataset.wasInert=String(el.inert);el.inert=true}
 document.documentElement.style.overflow='hidden'
 document.body.append(frame);frame.focus()
}
function leaveTrip(result){
 if(result){chosenTrip=structuredClone(result);window.tripComplete=true}
 const resume=afterTrip
 tripFrame.remove();tripFrame=null
 for(const el of document.querySelectorAll('[data-was-inert]')){el.inert=el.dataset.wasInert==='true';delete el.dataset.wasInert}
 const picker=document.getElementById('activities56')
 document.documentElement.style.overflow=picker.hidden?'':'hidden'
 if(resume){if(result)resume();else journey.home()}
 else {picker.focus();picker.contentWindow.tripReturn(!!result,chosenTrip?.summary)}
}
function tripReview(box,done){
 if(chosenTrip.settings.schedule?.time_zone){
  const plan=chosenTrip.settings.schedule
  chosenTrip.summary=chosenTrip.summary.replace('('+plan.time_zone+')','('+vyvaZone.id+')')
  plan.time_zone=vyvaZone.id
 }
 const item=document.createElement('article')
 for(const [tag,line] of [['h3',chosenTrip.title],['p',chosenTrip.summary]]){
  const node=document.createElement(tag);node.textContent=line;item.append(node)
 }
 const edit=document.createElement('button');edit.type='button';edit.textContent=chosenTrip.edit
 edit.onclick=()=>openTrip(window.onboardingLanguage,chosenTrip.state.zoom,done,true)
 item.append(edit);box.append(item)
}