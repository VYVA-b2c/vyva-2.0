(()=>{
 const main=document.querySelector('main'), aside=document.querySelector('aside'), media=matchMedia('(max-width: 600px)');
 if(!main||!aside||!document.querySelector('.topics')||location.hash||location.search.includes('invite'))return;
 const intro=document.createElement('div');
 intro.id='mobileWelcome';
 intro.innerHTML='<img src="vyva.png" alt="VYVA"><h1>Bonjour,<br>c’est VYVA !</h1><div class="helloPhoto"></div><div class="helloActions"><button type="button" id="mobileStart">Choisir mes activités <span aria-hidden="true">→</span></button><button type="button" id="mobileSpeak">Parler à VYVA</button></div>';
 aside.before(intro);
 const size=document.getElementById('size'),sizeHome=size.cloneNode(true);
 sizeHome.id='homeSize';intro.prepend(sizeHome);
 sizeHome.onclick=()=>{size.click();sizeHome.textContent=size.textContent;for(const k of ['aria-label','aria-pressed','title'])sizeHome.setAttribute(k,size.getAttribute(k))};
 let welcome=media.matches;
 const sync=()=>document.body.classList.toggle('mobileHome',welcome&&media.matches);
 media.addEventListener('change',()=>{welcome=false;sync()});sync();
 intro.querySelector('#mobileSpeak').prepend(document.querySelector('#speak svg').cloneNode(true));
 intro.onclick=e=>{
 const b=e.target.closest('button');
 if(!b||b===sizeHome)return;
 welcome=false;sync();window.scrollTo(0,0);
 if(b.id==='mobileSpeak')document.getElementById('speak').click();
 else {const h=main.querySelector('h1');if(h){h.tabIndex=-1;h.focus({preventScroll:true})}}
 };
})();
