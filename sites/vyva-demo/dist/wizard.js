const wizard=(()=>{
 function top(el){
  const h=el.querySelector('h2')
  if(h){h.tabIndex=-1;h.focus({preventScroll:true})}
  window.scrollTo(0,0)
 }
 function progress(el,index,total){
  let bar=el.querySelector('.wizprogress')
  if(!bar){
   bar=document.createElement('div');bar.className='wizprogress'
   el.querySelector('h2').before(bar)
  }
  const current=Math.min(total,Math.max(1,index+1))
  bar.setAttribute('role','progressbar')
  bar.setAttribute('aria-label','Progression')
  bar.setAttribute('aria-valuemin','1')
  bar.setAttribute('aria-valuemax',total)
  bar.setAttribute('aria-valuenow',current)
  bar.setAttribute('aria-valuetext','Étape '+current+' sur '+total)
  bar.replaceChildren(...Array.from({length:total},(_,i)=>{
   const part=document.createElement('span')
   part.className=i+1===current?'here':i+1<current?'past':''
   part.setAttribute('aria-hidden','true')
   return part
  }))
 }
 function control(parent,title,fn,cls=''){
  const b=document.createElement('button')
  b.type='button';b.textContent=title;b.className=cls
  b.onclick=e=>{e.stopPropagation();fn()}
  parent.append(b);return b
 }
 function pages(el,sel,size=4){
  const items=[...el.querySelectorAll(sel)]
  if(items.length<=size)return
  let i=Math.floor(Math.max(0,items.findIndex(b=>b.getAttribute('aria-pressed')==='true'))/size)
  const n=Math.ceil(items.length/size)
  const holder=el.closest('.medrow')?.parentNode
  const id=holder?.id+'-'+(holder?.querySelector('h2')?.textContent||'')+'-'+(el.querySelector('b')?.textContent||'')
  if(holder?.choicePage?.[id]<n)i=holder.choicePage[id]
  const group=items[0].parentNode
  const nav=document.createElement('div');nav.className='moreChoices'
  const prev=control(nav,'‹',()=>show(i-1))
  prev.setAttribute('aria-label','Choix précédents')
  const count=document.createElement('span');nav.append(count)
  const more=control(nav,'Autres choix ›',()=>show((i+1)%n))
  function show(k){
   if(holder){holder.choicePage??={};holder.choicePage[id]=k}
   i=k;items.forEach((v,j)=>v.hidden=Math.floor(j/size)!==i)
   prev.disabled=i===0;count.textContent=(i+1)+' / '+n
   more.textContent=i===n-1?'Premiers choix':'Autres choix ›'
  }
  group.after(nav);show(i)
 }
 function days(box,row){
  const custom=[...row.querySelectorAll('[data-key=day],[data-v]')].filter(n=>n.dataset.key==='day'||/^\d$/.test(n.dataset.v))
  const presets=[...row.querySelectorAll('[data-key=jours],[data-v]')].filter(n=>!custom.includes(n))
  if(!custom.length||!presets.length||row.querySelector('.chooseDays'))return
  const swap=control(row,'Choisir mes jours',()=>render(!customMode),'chooseDays')
  const active=a=>a.some(n=>n.getAttribute('aria-pressed')==='true')
  let customMode
  function render(customOn){
   customMode=customOn
   custom.forEach(n=>n.hidden=!customOn)
   presets.forEach(n=>n.hidden=customOn)
   swap.textContent=customOn?'Voir les rythmes habituels':'Choisir mes jours'
   row.querySelectorAll('hr,small').forEach(n=>n.hidden=true)
   box.dataset.customDays=customOn?'yes':'no'
  }
  render(box.dataset.customDays==='yes'||!active(presets)&&active(custom))
 }
 function timeChoices(box){
  const anchor=box.querySelector('.callTimes,.timeChoices,input[type=time]')
  if(anchor)window.vyvaZone?.picker(anchor,()=>{
   const field=box.querySelector('input[type=time]')
   if(field?.value)field.dispatchEvent(new Event('change',{bubbles:true}))
  })
  if(box.id==='check')return // Companion already renders its own shortcuts.
  for(const input of box.querySelectorAll('input[type="time"]')){
   if(input.previousElementSibling?.classList.contains('timeChoices'))continue
   const group=document.createElement('div')
   group.className='timeChoices'
   group.setAttribute('role','group')
   group.setAttribute('aria-label','Horaires proposés')
   const sync=()=>{
    for(const button of group.children)button.setAttribute('aria-pressed',String(input.value===button.value))
   }
   for(const time of ['09:00','11:00','14:00','17:00']){
    const button=document.createElement('button')
    button.type='button'
    button.value=button.textContent=time
    button.onclick=e=>{
     e.stopPropagation()
     if(input.disabled||input.readOnly)return
     input.value=time
     input.dispatchEvent(new Event('change',{bubbles:true}))
    }
    group.append(button)
   }
   input.before(group)
   input.addEventListener('change',sync)
   input.addEventListener('input',sync)
   sync()
  }
 }
 function rows(box,key,follow,beforeReview){
  timeChoices(box)
  const rows=[...box.querySelectorAll('.medrow')],ok=box.querySelector('[data-ok]')
  if(!ok||!rows.length)return
  const names=rows.map(r=>r.id.split('-')[1]).concat('confirmation')
  if(box.id==='check')days(box,box.querySelector('#ci-jours'))
  const area=ok.parentNode
  if(!follow&&area.wizardRefresh){
   area.wizardRefresh(key);return
  }
  const back=control(area,'← Retour',()=>display(idx-1,true),'wiznav')
  const next=control(area,'Continuer →',()=>{
   if(idx+1===rows.length&&beforeReview?.())return
   display(idx+1,true)
  },'wiznav primary')
  area.prepend(back)
  const summary=box.querySelector('.medsummary')
  let idx
  function display(i,move){
   idx=i;box.dataset.screen=names[i]
   const review=i===rows.length
   rows.forEach((row,j)=>{row.hidden=j!==i;row.classList.toggle('current',i===j)})
   summary.hidden=!review
   box.querySelector('h2').textContent=review?'Tout vous convient ?':rows[i].querySelector('b').textContent
   back.hidden=i===0;ok.hidden=!review;next.hidden=review
   next.disabled=i>=names.indexOf(key)
   const exit=area.querySelector('[data-return]')
   if(exit){exit.hidden=i!==0;exit.textContent='← Activités'}
   progress(box,i,names.length)
   if(move)top(box)
  }
  area.wizardRefresh=k=>{key=k;display(idx,false)}
  const pos=names.indexOf(box.dataset.screen)
  display(follow||pos<0?names.indexOf(key):Math.min(pos,names.indexOf(key)),follow)
 }
 function single(box,current,keys){
  timeChoices(box)
  const edit=box.querySelector('.bcReview'),ok=box.querySelector('[data-next]')
  if(!ok)return
  const idx=keys.includes(current)?keys.indexOf(current):keys.length
  progress(box,idx,keys.length+1)
  const exit=box.querySelector('[data-exit]')
  if(exit)exit.hidden=idx>0
  if(idx){
   const b=control(box,'← Retour',()=>edit.querySelector('[data-edit="'+keys[idx-1]+'"]')?.click(),'wizback')
   ok.before(b)
  }
  if(edit)edit.hidden=current!=='ok'
  if(edit&&!edit.hidden&&edit.children.length){
   const details=document.createElement('details')
   details.className='prior'
   details.innerHTML='<summary>Revoir mes réponses</summary>'
   const anchor=box.querySelector('.wizback')||ok
   anchor.before(details);details.append(edit)
   details.open=true
  }
  const actions=document.createElement('div')
  actions.className='stepActions'
  const previous=box.querySelector('.wizback')
  ok.before(actions)
  if(previous)actions.append(previous)
  else if(exit){exit.textContent='← Activités';actions.append(exit)}
  actions.append(ok)
  const row=box.querySelector('.medrow')
  if(row){
   if(current==='jours')days(box,row)
   if(current!=='jeux'&&current!=='jours'&&row.querySelectorAll('button').length>6){
    const group=document.createElement('div')
    for(const b of row.querySelectorAll('button'))group.append(b)
    row.append(group);pages(group,'button',4)
   }
  }
  if(box.dataset.screen!==(current||'ok')){box.dataset.screen=current||'ok';top(box)}
 }
 function fold(node,label){
  const wrap=document.createElement('details')
  wrap.className='fold'
  const title=document.createElement('summary');title.textContent=label
  node.before(wrap);wrap.append(title,node)
 }
 return {rows,top,progress,single,control,pages,fold}
})()
