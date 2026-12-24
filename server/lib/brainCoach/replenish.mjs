// Offline, server-only deterministic content generator. No user data.
export const locales = ['en-GB','es-ES','de-DE','fr-FR','pt-PT'];
const lex = [
['apple pear banana lemon cherry grape orange peach','dog cat rabbit horse sheep lion tiger bear','flute violin piano trumpet drum harp guitar cello','hammer saw drill spanner screwdriver axe pliers chisel','bus car train bicycle lorry boat plane tram','shirt coat hat sock scarf glove skirt jacket'],
['manzana pera plátano limón cereza uva naranja melocotón','perro gato conejo caballo oveja león tigre oso','flauta violín piano trompeta tambor arpa guitarra violonchelo','martillo sierra taladro llave destornillador hacha alicates cincel','autobús coche tren bicicleta camión barco avión tranvía','camisa abrigo sombrero calcetín bufanda guante falda chaqueta'],
['Apfel Birne Banane Zitrone Kirsche Traube Orange Pfirsich','Hund Katze Kaninchen Pferd Schaf Löwe Tiger Bär','Flöte Geige Klavier Trompete Trommel Harfe Gitarre Cello','Hammer Säge Bohrer Schraubenschlüssel Schraubendreher Axt Zange Meißel','Bus Auto Zug Fahrrad Lastwagen Boot Flugzeug Straßenbahn','Hemd Mantel Hut Socke Schal Handschuh Rock Jacke'],
['pomme poire banane citron cerise raisin orange pêche','chien chat lapin cheval mouton lion tigre ours','flûte violon piano trompette tambour harpe guitare violoncelle','marteau scie perceuse clé tournevis hache pince burin','bus voiture train vélo camion bateau avion tramway','chemise manteau chapeau chaussette écharpe gant jupe veste'],
['maçã pera banana limão cereja uva laranja pêssego','cão gato coelho cavalo ovelha leão tigre urso','flauta violino piano trompete tambor harpa guitarra violoncelo','martelo serra berbequim chave chave-de-fendas machado alicate cinzel','autocarro carro comboio bicicleta camião barco avião elétrico','camisa casaco chapéu meia cachecol luva saia blusão']
].map(groups=>groups.map(g=>g.split(' ')));
const icons=Array.from('🍎🍐🍌🍋🍒🍇🍊🍑🐶🐱🐰🐴🐑🦁🐯🐻').concat(['🎻','🎹','🎺','🥁','🎸','🔨','🪓','🚌','🚗','🚂','🚲','🚚','⛵','✈️','🚋','👕','🧥','🎩','🧦','🧣','🧤','👗']);
const pictureIds=[...Array.from({length:16},(_,i)=>i),17,18,19,20,22,24,29,32,33,34,35,36,37,38,39,40,41,42,43,44,45,46];
const names='Mia Leo Sofia Bruno Lara Hugo Nina Tom Sara Oscar Rosa David Clara Max Eva Paul Anna Luis Julia Noah'.split(' ');
const days=['Monday Tuesday Wednesday Thursday Friday Saturday Sunday','lunes martes miércoles jueves viernes sábado domingo','Montag Dienstag Mittwoch Donnerstag Freitag Samstag Sonntag','lundi mardi mercredi jeudi vendredi samedi dimanche','segunda-feira terça-feira quarta-feira quinta-feira sexta-feira sábado domingo'].map(s=>s.split(' '));
const places=[
['at the station','in the park','at the museum','at the market','in the library','at the beach','in the garden','at school','at the theatre','at the zoo'],
['en la estación','en el parque','en el museo','en el mercado','en la biblioteca','en la playa','en el jardín','en la escuela','en el teatro','en el zoológico'],
['am Bahnhof','im Park','im Museum','auf dem Markt','in der Bibliothek','am Strand','im Garten','in der Schule','im Theater','im Zoo'],
['à la gare','au parc','au musée','au marché','à la bibliothèque','à la plage','dans le jardin','à l’école','au théâtre','au zoo'],
['na estação','no parque','no museu','no mercado','na biblioteca','na praia','no jardim','na escola','no teatro','no jardim zoológico']];
const subjects=[
'boats apples flowers birds clouds trains stars trees bicycles cats mountains houses horses bridges candles butterflies books fish balloons dogs',
'barcos manzanas flores pájaros nubes trenes estrellas árboles bicicletas gatos montañas casas caballos puentes velas mariposas libros peces globos perros',
'Boote Äpfel Blumen Vögel Wolken Züge Sterne Bäume Fahrräder Katzen Berge Häuser Pferde Brücken Kerzen Schmetterlinge Bücher Fische Luftballons Hunde',
'bateaux pommes fleurs oiseaux nuages trains étoiles arbres vélos chats montagnes maisons chevaux ponts bougies papillons livres poissons ballons chiens',
'barcos maçãs flores pássaros nuvens comboios estrelas árvores bicicletas gatos montanhas casas cavalos pontes velas borboletas livros peixes balões cães'
].map(s=>s.split(' '));
const opposites=[
'hot cold high low fast slow wet dry full empty light heavy big small open closed early late old young clean dirty long short near far loud quiet hard soft smooth rough wide narrow rich poor happy sad deep shallow bright dark easy difficult strong weak thick thin sweet sour',
'caliente frío alto bajo rápido lento mojado seco lleno vacío ligero pesado grande pequeño abierto cerrado temprano tarde viejo joven limpio sucio largo corto cerca lejos ruidoso silencioso duro blando liso áspero ancho estrecho rico pobre feliz triste profundo superficial claro oscuro fácil difícil fuerte débil grueso delgado dulce ácido',
'heiß kalt hoch niedrig schnell langsam nass trocken voll leer leicht schwer groß klein offen geschlossen früh spät alt jung sauber schmutzig lang kurz nah fern laut leise hart weich glatt rau breit schmal reich arm glücklich traurig tief flach hell dunkel einfach schwierig stark schwach dick dünn süß sauer',
'chaud froid haut bas rapide lent mouillé sec plein vide léger lourd grand petit ouvert fermé tôt tard vieux jeune propre sale long court près loin bruyant silencieux dur mou lisse rugueux large étroit riche pauvre heureux triste profond superficiel clair sombre facile difficile fort faible épais mince doux acide',
'quente frio alto baixo rápido lento molhado seco cheio vazio leve pesado grande pequeno aberto fechado cedo tarde velho jovem limpo sujo longo curto perto longe barulhento silencioso duro mole liso áspero largo estreito rico pobre feliz triste profundo superficial claro escuro fácil difícil forte fraco grosso fino doce ácido'
].map(s=>s.split(' '));
const digits=['zero one two three four five six seven eight nine','cero uno dos tres cuatro cinco seis siete ocho nueve','null eins zwei drei vier fünf sechs sieben acht neun','zéro un deux trois quatre cinq six sept huit neuf','zero um dois três quatro cinco seis sete oito nove'].map(s=>s.split(' '));
function random(seed) {
 let n=2166136261;
 for(const c of seed)n=Math.imul(n^c.charCodeAt(0),16777619);
 return m=>{n=(Math.imul(n,1664525)+1013904223)>>>0;return Math.floor(n*m/4294967296)};
}
function shuffled(pool,r) {
 const a=[...pool];
 for(let i=a.length-1;i>0;i--){const j=r(i+1);[a[i],a[j]]=[a[j],a[i]]}
 return a;
}
export function generate(k,l,lang,index,assets={},expanded=false) {
 const j=locales.indexOf(lang),r=random(k+'/'+l+'/'+index), t=(...values)=>values[j];
 if(j<0||![1,2,3,4,5].includes(l))throw Error('unsupported bank');
 const pick=a=>a[r(a.length)],take=(a,n)=>shuffled(a,r).slice(0,n);
 const list=a=>a.join(', '),words=lex[j].flat(),w=take(words,14);
 const say=(prompt,key,identity=prompt)=>({prompt,key,identity});
 const phrase=(prompt,answer,reject=[],identity=prompt)=>say(prompt,{primary:answer,accept:[answer],reject},identity);
 const picture=i=>({id:'pic'+i,emoji:icons[i],label:words[pictureIds[i]]});
 const pics=take(icons.map((_,i)=>i),12).map(picture);
 if(k==='immediate_story_recall'){
   const [a,b,c]=take(names,3),[x,y]=take(subjects[j],2),p=pick(places[j]),d=pick(days[j]);
   const action=r(4);
   const v=t(['draws','paints','photographs','sketches'],['dibuja','pinta','fotografía','hace bocetos de'],['zeichnet','malt','fotografiert','skizziert'],['dessine','peint','photographie','croque'],['desenha','pinta','fotografa','faz esboços de'])[action];
   const lead=t(a+' '+v+' '+x+' '+p,a+' '+v+' '+x+' '+p,a+' '+v+' '+p+' '+x,a+' '+v+' des '+x+' '+p,a+' '+v+' '+x+' '+p);
   const tail=t(' on '+d,' el '+d,' am '+d,' le '+d,' '+(['sábado','domingo'].includes(d)?'no ':'na ')+d);
   const after=t(b+' chooses a picture of '+y+' for a postcard.',b+' elige una imagen de '+y+' para una postal.',b+' wählt ein Bild zum Thema „'+y+'“ für eine Postkarte.',b+' choisit une image sur les '+y+' pour une carte postale.',b+' escolhe uma imagem de '+y+' para um postal.');
   const end=t(c+' collects the finished cards.',c+' recoge las postales terminadas.',c+' holt die fertigen Karten ab.',c+' récupère les cartes terminées.',c+' recolhe os postais prontos.');
   const first=t('What does '+a+' '+['draw','paint','photograph','sketch'][action]+'?',action===3?'¿De qué hace bocetos '+a+'?':'¿Qué '+v+' '+a+'?','Was '+v+' '+a+'?','Que '+v+' '+a+'?',action===3?'De que faz esboços '+a+'?':'O que '+v+' '+a+'?');
   const qs=[[first,x],[t('Where is '+a+'?','¿Dónde está '+a+'?','Wo ist '+a+'?','Où est '+a+' ?','Onde está '+a+'?'),p],[t('On which day?','¿Qué día?','An welchem Tag?','Quel jour ?','Em que dia?'),d],[t('Who chooses the picture for a postcard?','¿Quién elige la imagen para una postal?','Wer wählt das Bild für die Postkarte?','Qui choisit l’image pour une carte postale ?','Quem escolhe a imagem para o postal?'),b],[t('Who collects the cards?','¿Quién recoge las postales?','Wer holt die Karten ab?','Qui récupère les cartes ?','Quem recolhe os postais?'),c]];
   const chosen=[[0],[0,1],[0,2],[0,3],[1,2,4]][l-1];
   const scene=r(4);
   const scenarios=[
    [lead,first],
    [t(a+' finds a book about '+x+' '+p,a+' encuentra un libro sobre '+x+' '+p,a+' findet '+p+' ein Buch über '+x,a+' trouve un livre sur les '+x+' '+p,a+' encontra um livro sobre '+x+' '+p),t('What is the book about?','¿De qué trata el libro?','Wovon handelt das Buch?','Quel est le sujet du livre ?','Qual é o tema do livro?')],
    [t(a+' tells a story about '+x+' '+p,a+' cuenta un cuento sobre '+x+' '+p,a+' erzählt '+p+' eine Geschichte über '+x,a+' raconte une histoire sur les '+x+' '+p,a+' conta uma história sobre '+x+' '+p),t('What is the story about?','¿De qué trata el cuento?','Wovon handelt die Geschichte?','Quel est le sujet de l’histoire ?','Qual é o tema da história?')],
    [t(a+' sees a poster showing '+x+' '+p,a+' ve un cartel con '+x+' '+p,a+' sieht '+p+' ein Plakat zum Thema „'+x+'“',a+' voit une affiche sur les '+x+' '+p,a+' vê um cartaz com '+x+' '+p),t('What is on the poster?','¿Qué aparece en el cartel?','Was zeigt das Plakat?','Que montre l’affiche ?','O que aparece no cartaz?')]];
   qs[0][0]=scenarios[scene][1];
   const prompt=scenarios[scene][0]+(l>=3?tail:'')+'.'+(l>=4?' '+after:'')+(l===5?' '+end:'');
   return say(prompt,{details:chosen.map((q,i)=>({id:'detail_'+(i+1),question:qs[q][0],variants:[...new Set([qs[q][1],...(q===1?[p.split(' ').slice(-1)[0].split('’').at(-1)]:[])])]}))},[scene,x,p,l>=3?d:'',l>=4?y:''].join('/'));
 }

 if(k==='reverse_digits'){
   const seq=take(digits[j],l+2);
   return say(t('Repeat these digits backwards. ','Repite estas cifras al revés. ','Nenne diese Ziffern rückwärts. ','Répétez ces chiffres à l’envers. ','Repita estes algarismos ao contrário. ')+list(seq)+'.',
    {sequence:[...seq].reverse().map(v=>String(digits[j].indexOf(v))),spoken_tokens:Object.fromEntries(digits[j].map((v,i)=>[v,String(i)]))},list(seq));
 }
 if(k==='target_count'){
   const target=w[0],n=2+r(l+2),seq=shuffled([...Array(n).fill(target),...w.slice(1,5+l*2)],r);
   return say(t('Count how often you hear ','Cuenta cuántas veces oyes ','Wie oft hörst du das Wort ','Combien de fois entendez-vous le mot ','Conte quantas vezes ouve a palavra ')+target+'. '+list(seq)+'.',{count:n});
 }
 if(k==='odd_one_out'){
   const [group,other]=take(lex[j],2),answer=pick(other),rest=take(group,l+2),seq=shuffled([...rest,answer],r);
   return phrase(t('Which does not belong? ','¿Qué palabra no encaja? ','Welches Wort passt nicht? ','Quel mot est intrus ? ','Qual é a palavra intrusa? ')+list(seq)+'.',answer,rest,list([...seq].sort()));
 }
 if(k==='word_order'||k==='instruction_follow'){
   const a=w.slice(0,l+2),idx=r(a.length),answer=a[idx];
   const text=k==='word_order'?t('Which word is in position ','¿Qué palabra ocupa la posición ','Welches Wort steht an Position ','Quel mot se trouve à la position ','Que palavra está na posição ')+(idx+1)+'?':
     t('Say only the word ','Di solo la palabra ','Nenne nur das Wort ','Dites seulement le mot ','Diga apenas a palavra ')+(idx===0?t('before ','antes de ','vor ','avant ','antes de ')+a[1]:t('after ','después de ','nach ','après ','após ')+a[idx-1])+'.';
   return phrase(list(a)+'. '+text,answer,a.filter(x=>x!==answer));
 }
 if(k==='opposites'){
   const pool=opposites[j],idx=r(pool.length),answer=pool[idx^1],target=pool[idx];
   const other=take(pool.filter(x=>x!==answer&&x!==target),l),options=shuffled([...other,answer],r);
   return phrase(t('Which word means the opposite of ','¿Qué palabra significa lo contrario de ','Welches Wort ist das Gegenteil von ','Quel est le contraire de ','Qual é o contrário de ')+target+'? '+list(options)+'?',answer,other,target+'/'+list([...options].sort()));
 }
 if(k==='number_sequence'){
   const start=1+r(20*l+(expanded?55:15)),step=1+r(l*3+3),change=l>3?1+r(l-2):0;
   const seq=Array.from({length:5+l},(_,i)=>start+i*step+change*i*(i-1)/2);
   const number=seq.pop();
   return say(t('What number comes next? ','¿Qué número sigue? ','Welche Zahl folgt? ','Quel nombre vient ensuite ? ','Que número vem a seguir? ')+list(seq)+'?',{number});
 }
 if(k==='remaining_items'){
   const start=6+r((expanded?[33,48,64,80,100]:[20,34,50,68,95])[l-1]),sub=1+r(start-3),more=l>2?1+r(start-sub-1):0;
   const prompt=t('There are '+start+' tickets. You sell '+sub,'Hay '+start+' entradas. Vendes '+sub,'Es gibt '+start+' Karten. Du verkaufst '+sub,'Il y a '+start+' billets. Vous en vendez '+sub,'Há '+start+' bilhetes. Vende '+sub)+(more?t(' and later another ',' y después otras ',' und später noch ',' puis encore ',' e depois mais ')+more:'')+t('. How many are left?','. ¿Cuántas quedan?','. Wie viele bleiben übrig?','. Combien en reste-t-il ?','. Quantos ficam?');
   return say(prompt,{number:start-sub-more});
 }
 if(k==='curious_minds'){
   const extra=t('at the harbour|at the town hall|at the castle|at the aquarium|in the courtyard|in the square|at the stadium|at the fair|at the hotel|in the gallery','en el puerto|en el ayuntamiento|en el castillo|en el acuario|en el patio|en la plaza|en el estadio|en la feria|en el hotel|en la galería','am Hafen|im Rathaus|im Schloss|im Aquarium|im Hof|auf dem Platz|im Stadion|auf der Messe|im Hotel|in der Galerie','au port|à la mairie|au château|à l’aquarium|dans la cour|sur la place|au stade|à la foire|à l’hôtel|dans la galerie','no porto|na câmara municipal|no castelo|no aquário|no pátio|na praça|no estádio|na feira|no hotel|na galeria').split('|');
   const a=pick(subjects[j]),b=pick(expanded?[...places[j],...extra]:places[j]);
   return say(t('Imagine an exhibition about '+a+' '+b+'. Suggest ','Imagina una exposición sobre '+a+' '+b+'. Propón ','Stell dir '+b+' eine Ausstellung zum Thema „'+a+'“ vor. Nenne ','Imaginez une exposition sur les '+a+' '+b+'. Proposez ','Imagine uma exposição sobre '+a+' '+b+'. Sugira ')+(l+1)+t(' things visitors could do.',' actividades para los visitantes.',' Aktivitäten für die Besucher.',' activités pour les visiteurs.',' atividades para os visitantes.'),{participation:true});
 }
 if(k==='spoken_riddles'){
   const a=take(names,l+2),i=1+r(a.length-2),order=shuffled(a.slice(1).map((v,z)=>t(a[z]+' is just ahead of '+v,a[z]+' está justo delante de '+v,a[z]+' steht direkt vor '+v,a[z]+' est juste devant '+v,a[z]+' está mesmo à frente de '+v)),r);
   return phrase(t('In a queue, ','En una fila, ','In einer Reihe gilt: ','Dans une file, ','Numa fila, ')+order.join('. ')+t('. Who is between ','. ¿Quién está entre ','. Wer steht zwischen ','. Qui est entre ','. Quem está entre ')+a[i-1]+t(' and ',' y ',' und ',' et ',' e ')+a[i+1]+'?',a[i],a.filter(x=>x!==a[i]),list(a));
 }

 const game=(payload,identity=JSON.stringify(payload))=>({payload,identity});
 if(k==='memory_match'){
   const pair_items=pics.slice(0,[4,5,6,7,8][l-1]);
   return game({pair_items,show_labels:l<3,source_variant_id:'pictures',preview_seconds:6-l,match_reveal_ms:400,mismatch_reveal_ms:950},
     list(pair_items.map(v=>v.id).sort()));
 }
 if(k==='word_recall'){
   const a=w.slice(0,Math.min(l+2,6)),challenge_kind=l<4?'recognition':'order';
   return game({words:a,distractors:w.slice(a.length,a.length+l+1),challenge_kind,source_variant_id:'words'},list([...a].sort()));
 }
 if(k==='sequence_memory'){
   const tiles=pics.slice(0,4+l).map((v,i)=>({...v,color:['#5946a0','#0b796d','#b14b20','#3365a9','#98376b','#166534','#934100','#5f4580','#a02036'][i]}));
   const sequence=take(tiles,l+3).map(v=>v.id);
   return game({tiles,sequence,reverse:l>=4,tempo_ms:1320-l*105,source_variant_id:'sequence'},list(sequence));
 }
 if(k==='number_trails'){
   const n=[7,11,15,18,25][l-1],cols=Math.ceil(Math.sqrt(n)),rows=Math.ceil(n/cols);
   const coords=shuffled(Array.from({length:n},(_,i)=>({x:0.09+0.82*(i%cols)/(cols-1),y:0.09+0.82*Math.floor(i/cols)/(rows-1)})),r);
   return game({nodes:coords.map((point,i)=>({...point,label:l<3?String(i+1):i%2?String.fromCharCode(65+(i-1)/2):String(1+i/2)}))});
 }
 if(k==='dual_task_walk'){
   const n=[12,16,20,24,30][l-1],symbols=Array.from('●▲■★♦').slice(0,Math.min(l+2,5));
   const start_number=60+l*30+r(35*l),match_indices=take(Array.from({length:n-1},(_,i)=>i+1),l+2).sort((a,b)=>a-b);
   const symbol_stream=[];
   for(let i=0;i<n;i++){
     const last=symbol_stream[i-1];
     symbol_stream.push(match_indices.includes(i)?last:pick(symbols.filter(x=>x!==last)));
   }
   return game({start_number,symbol_stream,match_indices,expected_answers:Array.from({length:l+3},(_,i)=>start_number-7*(i+1))});
 }
 if(k==='face_name_match'||k==='category_sort'){
   const faces=k==='face_name_match',pool=assets[k],n=faces?l+3:8+4*l;
   if(!pool||pool.length<n)throw Error('Missing reviewed assets');
   const ids=take(pool,n);
   if(faces)return game({persona_ids:ids},list([...ids].sort()));
   const rules=[],span=[4,4,3,2,2][l-1];
   const options=shuffled(['color','shape','size'],r);
   for(let i=0;i<n;i+=span){
     const rule=options[rules.length%3];
     const labels={color:['Colour','Color','Farbe','Couleur','Cor'],shape:['Shape','Forma','Form','Forme','Forma'],size:['Size','Tamaño','Größe','Taille','Tamanho']}[rule];
     rules.push({rule,switch_after:Math.min(span,n-i),...Object.fromEntries(locales.map((loc,z)=>['label_'+loc.slice(0,2),labels[z]]))});
   }
   return game({rules,card_ids:ids},list([...ids].sort()));
 }
 if(k==='remember_later'){
   const n=[18,29,42,58,70][l-1],odd=r(2),colors=['red','blue','yellow'],shapes=['circle','square','triangle'];
   const kind=pick(['number','shape','color']),pool=kind==='color'?colors:kind==='shape'?shapes:[1,2,3,4,5,6,7,8,9];
   const target=kind==='number'?odd?'odd':'even':pick(pool);
   const indices=l<3?[4+r(n-9)]:[5+r(Math.floor(n/3)),Math.floor(n*0.62)+r(Math.floor(n*0.22))];
   const intentions=take(['bell','moon','key','leaf','heart','sparkle','flag','music'],indices.length).map((cue_icon,i)=>({type:'event',cue_icon,cue_position_index:indices[i],response_window_items:l<3?3:l<5?2:1}));
   const filler_stream=Array.from({length:n},(_,i)=>{
     if(indices.includes(i))return {type:'icon',value:'cue',icon:'cue',cue:true,matches_rule:false};
     const value=pick(pool);
     return {type:kind,value,matches_rule:kind==='number'?value%2===odd:value===target};
   });
   if(filler_stream.filter(v=>v.matches_rule).length<3)return null;
   return game({intentions,ongoing_task_rule:kind+'_'+target,filler_stream});
 }
 if(k==='listen_closely'){
   const [target_sound_character,distractor]=take(['chime','click','ring','tap','drip','chirp','whoosh'],2);
   const n=l+3,duration=[18,24,30,34,38][l-1]*1000;
   const targets=take(Array.from({length:2*n},(_,i)=>i),n);
   const target_event_times=[],distractor_events=[];
   for(let i=0;i<2*n;i++){
     const time_ms=1000+Math.floor(i*(duration-3000)/(2*n-1));
     if(targets.includes(i))target_event_times.push(time_ms);
     else distractor_events.push({time_ms,sound_character:distractor});
   }
   return game({mode:'find_it',ambient_layer:{type:'soft_room',intensity:l<3?'low':'busy'},target_event_times,target_sound_character,distractor_events});
 }
 throw Error('Unsupported activity');
}


// Prefixes are scoped to this generator revision; retries reuse the same IDs.
export const voiceKeys='immediate_story_recall reverse_digits word_order target_count opposites instruction_follow odd_one_out number_sequence remaining_items spoken_riddles curious_minds'.split(' ');
export const touchKeys='face_name_match remember_later memory_match word_recall sequence_memory dual_task_walk listen_closely number_trails category_sort'.split(' ');
export const neutral=['remember_later','listen_closely','number_trails','dual_task_walk','face_name_match','category_sort'];
const tokens=value=>' '+value.normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]+/gu,' ').trim()+' ';
export function build(k,locale,assets,amount=110,start=0,levels=[1,2,3,4,5]){
 if(![...voiceKeys,...touchKeys].includes(k)||!locales.includes(locale)||!Number.isInteger(start)||start<0||!Number.isSafeInteger(start+9000)||!Number.isInteger(amount)||amount<1||amount>1000) throw Error('Invalid release');
 const seen=new Set(),rows=[];
 // Interleave levels so expanding the bank never shifts earlier selections.
 const next=new Map(levels.map(l=>[l,start]));
 for(let round=0;round<amount;round++)for(const l of levels){
   let i=next.get(l);
   for(;i<start+9000;i++){
     const x=generate(k,l,locale,i,assets,round>=140);
     if(!x||seen.has(x.identity))continue;
     // The phrase scorer tokenizes punctuation before checking distractors.
     // Reject collisions such as Portuguese chave vs chave-de-fendas.
     if(x.key?.reject?.some(v=>tokens(x.key.primary).includes(tokens(v))))continue;
     seen.add(x.identity);
     rows.push({l,i,p:x.prompt,b:x.key??x.payload});
     next.set(l,i+1);
     break;
   }
   if(i===start+9000)throw Error('Insufficient material '+k+' '+l);
 }
 return rows;
}
export function sqlFor(k,locale,rows,dry=true){
 if(![...voiceKeys,...touchKeys].includes(k)||!locales.includes(locale)||!rows.length)throw Error('Invalid cohort');
 const lang=neutral.includes(k)?'null':"'"+locale.slice(0,2)+"'";
 const data=JSON.stringify(rows).replaceAll("'","''");
 if(data.includes('$bank$')||data.includes('\\u0000'))throw Error('Invalid data');
 const source="select *,md5('bank19/"+k+"/"+(neutral.includes(k)?'shared':locale)+"/'||l||'/'||i)::uuid uid from jsonb_to_recordset('"+data+"'::jsonb) r(l int,i bigint,p text,b jsonb)";
 const flag='automatic_bank19_validated';
 const insert="insert into public.bc_content_items(id,activity_key,level,language,payload,is_active,content_version,reviewed_at,reviewed_by) ";
 const voice=voiceKeys.includes(k);
 const load=voice?`
 with src as (${source}), model as (
  select distinct on (engine_level) engine_level,version,seed_code,scorer_key,scorer_version,max_points
  from bc_editorial.voice_practice_items i join public.bc_content_items c
  on c.payload->>'editorial_item_id'=i.id::text and c.is_active and i.version=c.content_version
  where i.locale='${locale}' and i.activity_key='${k}' and c.level=i.engine_level
  order by engine_level,version desc,i.id
 )
 insert into bc_editorial.voice_practice_items(id,version,seed_code,locale,activity_key,delivery_mode,engine_level,prompt,scorer_key,scorer_version,max_points,answer_key,review_status,variant)
 select uid,version,seed_code,'${locale}','${k}','voice',l,p,scorer_key,scorer_version,max_points,b,'editorial_prototype',(select coalesce(max(variant),0) from bc_editorial.voice_practice_items where locale='${locale}' and activity_key='${k}')+row_number() over(order by l,i)
 from src join model on engine_level=l
 where not exists(select from bc_editorial.voice_practice_items old where old.locale='${locale}' and old.activity_key='${k}' and lower(old.prompt)=lower(p))
 on conflict do nothing;
 with src as (${source})
 ${insert}
 select md5('public/'||uid)::uuid,'${k}',l,${lang},jsonb_build_object('editorial_item_id',uid),true,version,now(),'${flag}'
 from src join bc_editorial.voice_practice_items m on m.id=src.uid and m.prompt=src.p and m.answer_key=src.b and m.engine_level=src.l
 on conflict(id) do nothing;
 `:`
 with src as (${source})
 ${insert}
 select uid,'${k}',l,${lang},b,true,'bank19-v1',now(),'${flag}' from src
 where not exists(select from public.bc_content_items old where old.activity_key='${k}' and old.payload=src.b and (old.language is null or old.language='${locale.slice(0,2)}'))
 on conflict(id) do nothing;
 `;
 const scores=voice&&k!=='curious_minds'?`
 with targets as materialized (
 select i.id,i.scorer_key,i.answer_key,i.max_points from bc_editorial.voice_practice_items i join public.bc_content_items c on c.payload->>'editorial_item_id'=i.id::text
 where c.reviewed_by='${flag}' and c.is_active and i.activity_key='${k}' and i.locale='${locale}' and c.activity_key=i.activity_key)
 select count(*) into bad from targets i where (
 bc_editorial.voice_rehearsal_score(i.id,case i.scorer_key
 when 'role_responses' then (select jsonb_object_agg(d->>'id',d#>>'{variants,0}')::text from jsonb_array_elements(i.answer_key->'details') d)
 when 'ordered_tokens' then (select string_agg(x,'' order by n) from jsonb_array_elements_text(i.answer_key->'sequence') with ordinality u(x,n))
 else coalesce(i.answer_key->>'primary',i.answer_key->>'number',i.answer_key->>'count') end)
 is distinct from i.max_points);
 if bad>0 then raise exception 'Scorer failed for % items',bad; end if;
 `:'';
 return `begin;
 do $bank$ declare bad int; begin
 ${load}
 ${scores}
 end $bank$;
 select level,count(*) n from public.bc_content_items where activity_key='${k}' and is_active and reviewed_by='${flag}' and language is not distinct from ${lang} group by level order by level;
 ${dry?'rollback':'commit'};`;
}

export function demandSize(remaining,stock,current){
  if(![remaining,stock,current].every(n=>Number.isSafeInteger(n)&&n>=0)||remaining>stock||
     remaining>=100||current!==stock)return 0;
  return 100;
}

function stable(x){
 if(Array.isArray(x))return x.map(stable);
 if(x&&typeof x==='object')return Object.fromEntries(Object.keys(x).sort().map(k=>[k,stable(x[k])]));
 return x;
}
export function signature(k,p,b){
 if(p)return p.normalize('NFKC').toLowerCase().replace(/[\s!?.;“”‘’]+/gu,'');
 if(k==='memory_match'&&Array.isArray(b.pair_items))return JSON.stringify(b.pair_items.map(x=>x.visual??x.emoji??x.id).sort());
 if(k==='sequence_memory')return JSON.stringify([b.sequence,!!b.reverse]);
 if(k==='word_recall'&&Array.isArray(b.words))return JSON.stringify([...b.words].sort());
 if(k==='face_name_match'||k==='category_sort')return JSON.stringify([...(b.persona_ids??b.card_ids??[])].sort());
 if(k==='dual_task_walk')return JSON.stringify([b.start_number,b.symbol_stream]);
 return JSON.stringify(stable(b));
}

// A bounded search per invocation. New batches have no cumulative inventory ceiling.
export function freshBatch(k,locale,assets,l,existing,amount,seed){
 const seen=new Set(existing.map(({p,b})=>signature(k,p,b)));
 const rows=[],tasks=new Set();
 for(let i=seed;i<seed+6000&&rows.length<amount;i++){
   const x=generate(k,l,locale,i,assets,true);
   if(!x||tasks.has(x.identity)||x.key?.reject?.some(v=>tokens(x.key.primary).includes(tokens(v))))continue;
   const p=x.prompt,b=x.key??x.payload,id=signature(k,p,b);
   if(seen.has(id))continue;
   seen.add(id);tasks.add(x.identity);rows.push({l,i,p,b});
 }
 return rows;
}

// Shared word lists and seeded helpers for spokenCalls.mjs.
export {lex,names,days,places,subjects,opposites,digits,random,shuffled};
