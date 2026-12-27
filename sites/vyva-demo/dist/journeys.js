// Shared by the signed-in wizard and the server. Never import the hidden catalogue here.
const names = Object.freeze({
  en: "Extraordinary Journeys", fr: "Voyages extraordinaires",
  es: "Viajes extraordinarios", de: "Außergewöhnliche Reisen", pt: "Viagens extraordinárias",
});
const adventures = Object.freeze(["past", "people", "world", "wonders"]);
const topics = ["war", "illness", "death", "religion", "politics"];
const days = [1, 2, 3, 4, 5, 6, 7];

function requireValue(ok) {
  if (!ok) throw new RangeError("invalid_request");
}
function fields(value, keys) {
  requireValue(value && typeof value === "object" && !Array.isArray(value)
    && Object.keys(value).length === keys.length && keys.every(k => Object.hasOwn(value, k)));
}
function subset(values, options) {
  return Array.isArray(values) && values.length <= options.length &&
    new Set(values).size === values.length && values.every(v => options.includes(v));
}
function localClock(ms, zone) {
  requireValue(typeof zone === "string" && zone.length > 0 && Number.isFinite(ms));
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: zone, year: "numeric", month: "2-digit", day: "2-digit",
    hourCycle: "h23", hour: "2-digit", minute: "2-digit",
  }).formatToParts(ms);
  const p = Object.fromEntries(parts.map(({type, value}) => [type, value]));
  return {date: [p.year, p.month, p.day].join("-"), time: p.hour + ":" + p.minute};
}
function shiftDay(day, offset) {
  const d = new Date(day + "T00:00:00Z");
  d.setUTCDate(d.getUTCDate() + offset);
  return d.toISOString().slice(0, 10);
}
function validDay(day) {
  return typeof day === "string" && /^\d{4}-\d{2}-\d{2}$/.test(day)
    && Number.isFinite(Date.parse(day)) && shiftDay(day, 0) === day;
}
function scheduledDays(preset, profile, now, time, chosen = []) {
  const options = {daily: days, weekdays: days.slice(0, 5), weekend: [6, 7], custom: chosen};
  requireValue(Object.hasOwn(options, preset));
  return {days: [...options[preset]], time, time_zone: profile.time_zone,
    start_date: shiftDay(localClock(now, profile.time_zone).date, 1), end_date: null};
}
function initialAnswers(profile) {
  requireValue(Object.hasOwn(names, profile.language));
  return {mode_policy: null, language: profile.language, adventure: null, first_journey: null,
    avoid_topics: [], duration_minutes: 15, detail_level: "light", playful_questions: true,
    schedule: "on_demand", call_retries: 0, start_channel: null};
}
function wizardSteps(answers) {
  return ["mode_policy", "adventure", ...(answers.adventure === "surprise" ? [] : ["first_journey"]),
    "schedule", "start_channel", "review"];
}
function answer(previous, key, value) {
  requireValue(Object.hasOwn(previous, key));
  const next = {...previous, [key]: value};
  if (next.adventure !== previous.adventure || next.adventure === "surprise") next.first_journey = null;
  if (next.schedule === "on_demand" || next.start_channel !== "phone") next.call_retries = 0;
  return next;
}
function journeyGroups(options, adventure) {
  return Object.groupBy(options.filter(item => item.adventure === adventure), item => item.group);
}

// Options are projected from approved entries on the server, never from a submitted form.
function settings(input, profile, options, offered = adventures) {
  fields(input, Object.keys(initialAnswers(profile)));
  const {mode_policy, adventure, first_journey, language, start_channel, schedule, call_retries} = input;
  requireValue(["voice", "touch", "dual"].includes(mode_policy)
    && typeof language === "string" && Object.hasOwn(names, language)
    && ["phone", "whatsapp", "app"].includes(start_channel)
    && [10, 15, 20].includes(input.duration_minutes)
    && ["light", "rich"].includes(input.detail_level)
    && typeof input.playful_questions === "boolean" && subset(input.avoid_topics, topics));
  requireValue(subset(offered, adventures) && offered.length > 0);
  if (adventure === "surprise") requireValue(first_journey === null);
  else requireValue(offered.includes(adventure) && (first_journey === "surprise"
    || options.some(item => item.adventure === adventure && item.key === first_journey)));
  requireValue([0, 1, 2, 3].includes(call_retries) &&
    (!call_retries || (start_channel === "phone" && schedule !== "on_demand")));
  if (schedule !== "on_demand") {
    fields(schedule, ["days", "time", "time_zone", "start_date", "end_date"]);
    const {days: selected, time, time_zone, start_date, end_date} = schedule;
    requireValue(subset(selected, days) && selected.length && typeof time === "string"
      && /^([01]\d|2[0-3]):[0-5]\d$/.test(time) && time_zone === profile.time_zone
      && validDay(start_date) && (end_date === null || (validDay(end_date) && start_date <= end_date)));
    localClock(0, time_zone);
  }
  return structuredClone(input);
}


const languages = ["en","fr","es","de","pt"];
const copy = {
  mode_policy: ["How would you like to travel?","Comment aimeriez-vous voyager ?","¿Cómo le gustaría viajar?","Wie möchten Sie reisen?","Como gostaria de viajar?"],
  voice: ["By talking to VYVA","En parlant avec VYVA","Hablando con VYVA","Im Gespräch mit VYVA","A conversar com a VYVA"],
  touch: ["On screen","Sur écran","En pantalla","Am Bildschirm","No ecrã"],
  dual: ["Both together","Les deux ensemble","Ambas a la vez","Beides zusammen","Ambas em simultâneo"],
  adventure: ["Which adventure appeals to you?","Quelle aventure vous tente ?","¿Qué aventura le apetece?","Auf welches Abenteuer haben Sie Lust?","Que aventura lhe apetece?"],
  past: ["Travel back in time","Remonter le temps","Viajar al pasado","In die Vergangenheit reisen","Viajar ao passado"],
  people: ["Meet someone from history","Rencontrer quelqu’un","Conocer a un personaje histórico","Eine historische Persönlichkeit treffen","Conhecer uma figura histórica"],
  world: ["Explore the world","Explorer le monde","Explorar el mundo","Die Welt entdecken","Explorar o mundo"],
  wonders: ["Discover wonders","S’émerveiller","Descubrir maravillas","Ins Staunen kommen","Descobrir maravilhas"],
  surprise: ["Surprise me, VYVA","VYVA me surprend","Sorpréndeme, VYVA","VYVA, überrasche mich","Surpreende-me, VYVA"],
  first_journey: ["Where shall we go first?","Où partons-nous en premier ?","¿Adónde vamos primero?","Wohin geht es zuerst?","Para onde vamos primeiro?"],
  meet: ["Who would you like to meet?","Qui aimeriez-vous rencontrer ?","¿A quién le gustaría conocer?","Wen möchten Sie treffen?","Quem gostaria de conhecer?"],
  imagination: ["VYVA imagines the replies based on the person’s life and work.","VYVA imagine les réponses en s’inspirant de la vie et des œuvres de cette personne.","VYVA imagina las respuestas a partir de la vida y la obra de esa persona.","VYVA erfindet die Antworten anhand des Lebens und Werks dieser Person.","A VYVA imagina as respostas com base na vida e na obra dessa pessoa."],
  discover: ["What would you like to discover first?","Que souhaitez-vous découvrir en premier ?","¿Qué le gustaría descubrir primero?","Was möchten Sie zuerst entdecken?","O que gostaria de descobrir primeiro?"],
  schedule: ["When would you like to set off?","Quand aimeriez-vous partir ?","¿Cuándo le gustaría salir?","Wann möchten Sie aufbrechen?","Quando gostaria de partir?"],
  on_demand: ["Whenever I like","Quand j’en ai envie","Cuando me apetezca","Wann ich möchte","Quando me apetecer"],
  daily: ["Every day","Tous les jours","Todos los días","Jeden Tag","Todos os dias"],
  weekdays: ["Monday to Friday","Du lundi au vendredi","De lunes a viernes","Montag bis Freitag","De segunda a sexta-feira"],
  weekend: ["Weekends","Le week-end","Los fines de semana","Am Wochenende","Ao fim de semana"],
  custom: ["Choose days","Choisir mes jours","Elegir los días","Tage auswählen","Escolher os dias"],
  time: ["Local time","Heure locale","Hora local","Ortszeit","Hora local"],
  start_channel: ["How shall we start?","Où nous retrouvons-nous pour partir ?","¿Cómo empezamos?","Wie möchten Sie starten?","Como começamos?"],
  phone: ["By phone","Par téléphone","Por teléfono","Per Telefon","Por telefone"],
  app: ["In the VYVA app","Dans l’application VYVA","En la aplicación VYVA","In der VYVA-App","Na aplicação VYVA"],
  whatsapp: ["WhatsApp","WhatsApp","WhatsApp","WhatsApp","WhatsApp"],
  call_retries: ["Extra attempts if I miss the call","Nouveaux essais en cas d’absence","Intentos adicionales si no contesto","Weitere Versuche, falls ich nicht abhebe","Novas tentativas se não atender"],
  sms: ["We’ll send the picture link by text message.","Le lien vers les images vous sera envoyé par SMS.","Recibirá el enlace a las imágenes por SMS.","Den Bilderlink erhalten Sie per SMS.","Receberá a ligação para as imagens por SMS."],
  review: ["Does everything look right?","Tout vous convient ?","¿Le parece bien?","Passt alles für Sie?","Está tudo como deseja?"],
  options: ["More options","Autres options","Más opciones","Weitere Optionen","Mais opções"],
  duration_minutes: ["Minutes per journey","Minutes par voyage","Minutos por viaje","Minuten pro Reise","Minutos por viagem"],
  detail_level: ["Storytelling","Récit","Narración","Erzählweise","Narração"],
  light: ["Short and simple","Court et simple","Breve y sencilla","Kurz und einfach","Breve e simples"],
  rich: ["More detail","Plus de détails","Más detalles","Ausführlich","Mais pormenores"],
  playful_questions: ["Include playful questions","Inclure des questions ludiques","Incluir preguntas divertidas","Spielerische Fragen einbauen","Incluir perguntas divertidas"],
  avoid_topics: ["Topics to avoid","Sujets à éviter","Temas que evitar","Themen auslassen","Temas a evitar"],
  war: ["War","Guerre","Guerra","Krieg","Guerra"],
  illness: ["Illness","Maladie","Enfermedad","Krankheit","Doença"],
  death: ["Death","Mort","Muerte","Tod","Morte"],
  religion: ["Religion","Religion","Religión","Religion","Religião"],
  politics: ["Politics","Politique","Política","Politik","Política"],
  start_date: ["First day","Date de début","Fecha de inicio","Startdatum","Data de início"],
  end_date: ["Last day","Date de fin","Fecha de fin","Enddatum","Data de fim"],
  indefinite: ["Until I stop","Jusqu’à ce que j’arrête","Hasta que decida parar","Bis ich aufhöre","Até decidir parar"],
  language: ["Language","Langue","Idioma","Sprache","Idioma"],
  back: ["Back","Retour","Atrás","Zurück","Voltar"],
  next: ["Continue","Continuer","Continuar","Weiter","Continuar"],
  edit: ["Edit","Modifier","Cambiar","Ändern","Alterar"],
  save: ["Save my choices","Enregistrer mes choix","Guardar mis preferencias","Auswahl speichern","Guardar as minhas escolhas"],
  saved: ["Choices saved","Choix enregistrés","Preferencias guardadas","Auswahl gespeichert","Escolhas guardadas"],
  conflict: ["Your choices changed. Reload before saving.","Vos choix ont changé. Rechargez la page avant d’enregistrer.","Sus preferencias han cambiado. Recargue la página antes de guardar.","Ihre Auswahl wurde geändert. Laden Sie die Seite vor dem Speichern neu.","As suas escolhas mudaram. Recarregue a página antes de guardar."],
  unavailable: ["This service is currently unavailable.","Ce service est indisponible pour le moment.","Este servicio no está disponible en este momento.","Dieser Dienst ist derzeit nicht verfügbar.","Este serviço está de momento indisponível."],
  invalid_request: ["Please check your choices.","Vérifiez vos choix.","Revise sus preferencias.","Bitte überprüfen Sie Ihre Auswahl.","Verifique as suas escolhas."],
  no_matching_date: ["Choose another day or time.","Choisissez un autre jour ou une autre heure.","Elija otro día u otra hora.","Wählen Sie einen anderen Tag oder eine andere Uhrzeit.","Escolha outro dia ou outra hora."],
  offerMinutes: ["Add minutes to start a journey.","Ajoutez des minutes pour commencer un voyage.","Añada minutos para empezar un viaje.","Fügen Sie Minuten hinzu, um eine Reise zu starten.","Adicione minutos para começar uma viagem."],
  civilisations: ["Ancient civilisations","Civilisations anciennes","Civilizaciones antiguas","Frühe Hochkulturen","Civilizações antigas"],
  great_moments: ["Great moments","Grands moments","Grandes momentos","Große Momente","Grandes momentos"],
  twentieth_century: ["20th century","XXᵉ siècle","Siglo XX","20. Jahrhundert","Século XX"],
  history: ["History","Histoire","Historia","Geschichte","História"],
  sciences: ["Science","Sciences","Ciencia","Wissenschaft","Ciência"],
  arts: ["Arts","Arts","Artes","Kunst","Artes"],
  cities_of_the_past: ["Cities of the past","Villes d’autrefois","Ciudades del pasado","Städte von damals","Cidades do passado"],
  today: ["Today’s world","Le monde aujourd’hui","El mundo actual","Die Welt heute","O mundo atual"],
  expeditions: ["Great expeditions","Grandes expéditions","Grandes expediciones","Große Expeditionen","Grandes expedições"],
  mysteries: ["Mysteries","Mystères","Misterios","Rätsel","Mistérios"],
  inventions: ["Inventions","Inventions","Inventos","Erfindungen","Invenções"],
  masterpieces: ["Masterpieces","Chefs-d’œuvre","Obras maestras","Meisterwerke","Obras-primas"],
};
const titles = {
  egypt: ["Egypt with Merer’s crew","L’Égypte","Egipto","Ägypten","Egito"],
  athens: ["Ancient Athens","Athènes","Atenas","Athen","Atenas"],
  rome: ["Rome by night, about AD 100","Rome, la nuit","Roma de noche","Rom bei Nacht","Roma à noite"],
  china: ["Imperial China","La Chine","La China imperial","Das kaiserliche China","A China imperial"],
  pompeii: ["Pompeii, AD 79","Pompéi","Pompeya","Pompeji","Pompeia"],
  vikings: ["The Vikings, about 1000","Les Vikings","Los vikingos","Die Wikinger","Os Vikings"],
  columbus: ["Columbus, 1492","Christophe Colomb","Cristóbal Colón","Christoph Kolumbus","Cristóvão Colombo"],
  eiffel: ["The Eiffel Tower, 1889","La tour Eiffel","La Torre Eiffel","Der Eiffelturm","A Torre Eiffel"],
  paris_1920s: ["Paris in the 1920s","Paris","París en los años 20","Paris in den 1920ern","Paris nos anos 20"],
  berlin_1928: ["Berlin, about 1928","Berlin","Berlín en 1928","Berlin um 1928","Berlim em 1928"],
  london_1960s: ["London in the 1960s","Londres","Londres en los años 60","London in den 1960ern","Londres nos anos 60"],
  eighties: ["The 1980s","Les années 80","Los años 80","Die 1980er","Os anos 80"],
  cleopatra: ["Cleopatra","Cléopâtre","Cleopatra","Kleopatra","Cleópatra"],
  joan_of_arc: ["Joan of Arc","Jeanne d’Arc","Juana de Arco","Jeanne d’Arc","Joana d’Arc"],
  napoleon: ["Napoleon Bonaparte","Napoléon","Napoleón","Napoleon","Napoleão"],
  gandhi: ["Mahatma Gandhi","Gandhi","Mahatma Gandhi","Mahatma Gandhi","Mahatma Gandhi"],
  marie_curie: ["Marie Curie","Marie Curie","Marie Curie","Marie Curie","Marie Curie"],
  einstein: ["Albert Einstein","Albert Einstein","Albert Einstein","Albert Einstein","Albert Einstein"],
  galileo: ["Galileo Galilei","Galilée","Galileo Galilei","Galileo Galilei","Galileu Galilei"],
  newton: ["Isaac Newton","Isaac Newton","Isaac Newton","Isaac Newton","Isaac Newton"],
  leonardo: ["Leonardo da Vinci","Léonard de Vinci","Leonardo da Vinci","Leonardo da Vinci","Leonardo da Vinci"],
  shakespeare: ["William Shakespeare","William Shakespeare","William Shakespeare","William Shakespeare","William Shakespeare"],
  van_gogh: ["Vincent van Gogh","Vincent van Gogh","Vincent van Gogh","Vincent van Gogh","Vincent van Gogh"],
  kahlo: ["Frida Kahlo","Frida Kahlo","Frida Kahlo","Frida Kahlo","Frida Kahlo"],
  florence: ["Florence, 1504","Florence","Florencia","Florenz","Florença"],
  versailles: ["Versailles, about 1685","Versailles","Versalles","Versailles","Versalhes"],
  constantinople: ["Constantinople, 537","Constantinople","Constantinopla","Konstantinopel","Constantinopla"],
  granada: ["Granada and the Alhambra, about 1380","Grenade","Granada y la Alhambra","Granada und die Alhambra","Granada e a Alhambra"],
  kyoto: ["Kyoto today","Kyoto","Kioto","Kyoto","Quioto"],
  istanbul: ["Istanbul today","Istanbul","Estambul","Istanbul","Istambul"],
  marrakesh: ["Marrakesh today","Marrakech","Marrakech","Marrakesch","Marraquexe"],
  buenos_aires: ["Buenos Aires today","Buenos Aires","Buenos Aires","Buenos Aires","Buenos Aires"],
  marco_polo: ["The road of Marco Polo","La route de Marco Polo","La ruta de Marco Polo","Marco Polos Reise","A rota de Marco Polo"],
  magellan: ["Magellan and Elcano around the world","Le tour du monde","La vuelta al mundo","Die Weltumsegelung","A volta ao mundo"],
  south_pole: ["The South Pole, 1911","Le pôle Sud","El Polo Sur","Der Südpol","O Polo Sul"],
  moon: ["The Moon, 20 July 1969","La Lune","La Luna","Der Mond","A Lua"],
  stonehenge: ["Stonehenge","Stonehenge","Stonehenge","Stonehenge","Stonehenge"],
  nazca: ["The Nazca lines","Les lignes de Nazca","Las líneas de Nazca","Die Nazca-Linien","As linhas de Nazca"],
  mary_celeste: ["The Mary Celeste","La Mary Celeste","El Mary Celeste","Die Mary Celeste","O Mary Celeste"],
  voynich: ["The Voynich manuscript","Le manuscrit de Voynich","El manuscrito Voynich","Das Voynich-Manuskript","O manuscrito de Voynich"],
  printing: ["The first printed books","L’imprimerie","La imprenta","Der Buchdruck","A imprensa"],
  rainhill: ["The Rainhill trials, 1829","La course des trains","La carrera de trenes","Das Lokomotivrennen","A corrida de comboios"],
  cinema: ["The first days of cinema, 1895","Les débuts du cinéma","Los inicios del cine","Die Anfänge des Kinos","Os primórdios do cinema"],
  first_flight: ["The first flight, 1903","Le premier vol","El primer vuelo","Der erste Flug","O primeiro voo"],
  mona_lisa: ["The Mona Lisa","La Joconde","La Gioconda","Die Mona Lisa","A Mona Lisa"],
  sunflowers: ["Van Gogh’s Sunflowers","Les Tournesols","Los girasoles","Die Sonnenblumen","Os Girassóis"],
  cathedrals: ["Gothic cathedrals","Les cathédrales","Las catedrales","Die Kathedralen","As catedrais"],
  impressionism: ["The Impressionists, 1874","L’impressionnisme","El impresionismo","Der Impressionismus","O impressionismo"],
};

// Translate only the public options returned by the authorized settings service.
function journeyCopy(language, options) {
  const index = languages.indexOf(language);
  if (index < 0) throw new RangeError("invalid_request");
  const labels = Object.fromEntries(Object.entries(copy).map(([key, row]) => [key, row[index]]));
  const weekday = new Intl.DateTimeFormat(language === "pt" ? "pt-PT" : language,
    {timeZone:"UTC",weekday:"long"});
  return {
    name: names[language], labels,
    weekdays: Array.from({length:7}, (_, i) => weekday.format(Date.UTC(2026,0,5+i))),
    cards: options.map(({key, adventure, group}) => {
      if (!Object.hasOwn(titles, key)) throw new RangeError("unknown_journey");
      return {key, adventure, group, title: titles[key][index]};
    }),
  };
}

const list=[{"key": "egypt", "label_fr": "L’Égypte", "adventure": "past", "group": "civilisations"}, {"key": "athens", "label_fr": "Athènes", "adventure": "past", "group": "civilisations"}, {"key": "rome", "label_fr": "Rome, la nuit", "adventure": "past", "group": "civilisations"}, {"key": "china", "label_fr": "La Chine", "adventure": "past", "group": "civilisations"}, {"key": "pompeii", "label_fr": "Pompéi", "adventure": "past", "group": "great_moments"}, {"key": "vikings", "label_fr": "Les Vikings", "adventure": "past", "group": "great_moments"}, {"key": "columbus", "label_fr": "Christophe Colomb", "adventure": "past", "group": "great_moments"}, {"key": "eiffel", "label_fr": "La tour Eiffel", "adventure": "past", "group": "great_moments"}, {"key": "paris_1920s", "label_fr": "Paris", "adventure": "past", "group": "twentieth_century"}, {"key": "berlin_1928", "label_fr": "Berlin", "adventure": "past", "group": "twentieth_century"}, {"key": "london_1960s", "label_fr": "Londres", "adventure": "past", "group": "twentieth_century"}, {"key": "eighties", "label_fr": "Les années 80", "adventure": "past", "group": "twentieth_century"}, {"key": "cleopatra", "label_fr": "Cléopâtre", "adventure": "people", "group": "history"}, {"key": "joan_of_arc", "label_fr": "Jeanne d’Arc", "adventure": "people", "group": "history"}, {"key": "napoleon", "label_fr": "Napoléon", "adventure": "people", "group": "history"}, {"key": "gandhi", "label_fr": "Gandhi", "adventure": "people", "group": "history"}, {"key": "marie_curie", "label_fr": "Marie Curie", "adventure": "people", "group": "sciences"}, {"key": "einstein", "label_fr": "Albert Einstein", "adventure": "people", "group": "sciences"}, {"key": "galileo", "label_fr": "Galilée", "adventure": "people", "group": "sciences"}, {"key": "newton", "label_fr": "Isaac Newton", "adventure": "people", "group": "sciences"}, {"key": "leonardo", "label_fr": "Léonard de Vinci", "adventure": "people", "group": "arts"}, {"key": "shakespeare", "label_fr": "William Shakespeare", "adventure": "people", "group": "arts"}, {"key": "van_gogh", "label_fr": "Vincent van Gogh", "adventure": "people", "group": "arts"}, {"key": "kahlo", "label_fr": "Frida Kahlo", "adventure": "people", "group": "arts"}, {"key": "florence", "label_fr": "Florence", "adventure": "world", "group": "cities_of_the_past"}, {"key": "versailles", "label_fr": "Versailles", "adventure": "world", "group": "cities_of_the_past"}, {"key": "constantinople", "label_fr": "Constantinople", "adventure": "world", "group": "cities_of_the_past"}, {"key": "granada", "label_fr": "Grenade", "adventure": "world", "group": "cities_of_the_past"}, {"key": "kyoto", "label_fr": "Kyoto", "adventure": "world", "group": "today"}, {"key": "istanbul", "label_fr": "Istanbul", "adventure": "world", "group": "today"}, {"key": "marrakesh", "label_fr": "Marrakech", "adventure": "world", "group": "today"}, {"key": "buenos_aires", "label_fr": "Buenos Aires", "adventure": "world", "group": "today"}, {"key": "marco_polo", "label_fr": "La route de Marco Polo", "adventure": "world", "group": "expeditions"}, {"key": "magellan", "label_fr": "Le tour du monde", "adventure": "world", "group": "expeditions"}, {"key": "south_pole", "label_fr": "Le pôle Sud", "adventure": "world", "group": "expeditions"}, {"key": "moon", "label_fr": "La Lune", "adventure": "world", "group": "expeditions"}, {"key": "stonehenge", "label_fr": "Stonehenge", "adventure": "wonders", "group": "mysteries"}, {"key": "nazca", "label_fr": "Les lignes de Nazca", "adventure": "wonders", "group": "mysteries"}, {"key": "mary_celeste", "label_fr": "La Mary Celeste", "adventure": "wonders", "group": "mysteries"}, {"key": "voynich", "label_fr": "Le manuscrit de Voynich", "adventure": "wonders", "group": "mysteries"}, {"key": "printing", "label_fr": "L’imprimerie", "adventure": "wonders", "group": "inventions"}, {"key": "rainhill", "label_fr": "La course des trains", "adventure": "wonders", "group": "inventions"}, {"key": "cinema", "label_fr": "Les débuts du cinéma", "adventure": "wonders", "group": "inventions"}, {"key": "first_flight", "label_fr": "Le premier vol", "adventure": "wonders", "group": "inventions"}, {"key": "mona_lisa", "label_fr": "La Joconde", "adventure": "wonders", "group": "masterpieces"}, {"key": "sunflowers", "label_fr": "Les Tournesols", "adventure": "wonders", "group": "masterpieces"}, {"key": "cathedrals", "label_fr": "Les cathédrales", "adventure": "wonders", "group": "masterpieces"}, {"key": "impressionism", "label_fr": "L’impressionnisme", "adventure": "wonders", "group": "masterpieces"}];
class DCLogic{constructor(props){this.props=props}setState(delta){Object.assign(this.state,delta);render()}}
class Component extends DCLogic {
  constructor(props) {
    super(props);
    const at = props.start || 'mode';
    const blank = { at: 'mode', editing: false, saved: false, told: false, zoom: false, mic: false, hint: '', mode: '', langue: 'fr', sujet: '', lieu: '', onglet: 0, eviter: [], recit: 'court', questions: 'oui', quand: '', jours: '', heure: '', autreHeure: false, debut: this.plus(this.today(), 1), autreDebut: false, fin: 'sans_fin', canal: '', rappels: '2' };
    this.state = at === 'mode' ? blank : { ...blank, at: at === 'done' ? 'ok' : at, saved: at === 'done', editing: ['eviter', 'seance', 'periode', 'langue'].includes(at), mode: 'duo', sujet: props.monde || 'monde', onglet: props.monde === 'temps' ? 1 : 0, lieu: props.monde ? '' : 'Florence', quand: 'choix', jours: '13', heure: '15:00', canal: 'appel' };
  }
  today() { return vyvaZone.day(new Date()); }
  plus(d, n) { return new Date(Date.parse(d) + 86400000 * n).toISOString().slice(0, 10); }
  renderVals() {
    const s = this.state, plus = this.plus, demain = plus(this.today(), 1);
    const up = (o) => this.setState({ hint: '', saved: false, told: false, ...o });
    const go = (at, more) => { this.setState({ at, hint: '', told: false, ...(more || {}) }); if (typeof window !== 'undefined') window.scrollTo(0, 0); };
    const nice = (d, o) => new Date(d + 'T12:00:00Z').toLocaleDateString('fr-FR', { timeZone: 'UTC', ...(o || { weekday: 'long', day: 'numeric', month: 'long' }) });
    const opt = (on, label, note, pick) => ({ on, label, note, hasNote: !!note, pick, bg: on ? '#f2e8fc' : '#ffffff', line: on ? '#6926b1' : '#d9cde6', dot: on ? '#6926b1' : '#ffffff', dotline: on ? '#6926b1' : '#8c7a9b', tick: on ? '1' : '0' });
    const one = (key, list) => list.map(([id, label, note]) => opt(s[key] === id, label, note, () => up({ [key]: id })));
    const flip = (l, x) => l.includes(x) ? l.filter((y) => y !== x) : [...l, x];
    const many = (key, list) => list.map((n) => opt(s[key].includes(n), n, '', () => up({ [key]: flip(s[key], n) })));
    const name = (list, id) => (list.find((o) => o[0] === id) || ['', ''])[1];
    const MODES = [['voix', 'En parlant avec VYVA', 'Vous écoutez, répondez et posez vos questions.'], ['ecran', 'Sur écran', 'Vous lisez, regardez et touchez l’écran.'], ['duo', 'Les deux', 'VYVA vous parle pendant que vous suivez sur l’écran.']];
    const LANGUES = [['fr', 'Français'], ['en', 'English'], ['es', 'Español'], ['de', 'Deutsch'], ['pt', 'Português']];
    const SURPRISE = ['surprise', 'VYVA me surprend', 'Un voyage secret, à découvrir au départ.'];
    const SUJETS = [
      ['temps', 'Remonter le temps', 'La Rome antique, les Vikings, les années 60…', 'M7 3h10M7 21h10M8 3c0 5 8 5 8 9s-8 4-8 9M16 3c0 5-8 5-8 9s8 4 8 9'],
      ['gens', 'Rencontrer quelqu’un', 'Léonard de Vinci, Marie Curie, Cléopâtre…', 'M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8M4 21c0-4.500 3.500-7 8-7s8 2.500 8 7'],
      ['monde', 'Explorer le monde', 'Kyoto aujourd’hui, Florence en 1504, la Lune…', 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18M3 12h18M12 3c5 5 5 13 0 18M12 3c-5 5-5 13 0 18'],
      ['merveilles', 'S’émerveiller', 'Stonehenge, la Joconde, les débuts du cinéma…', 'M12 3l2.400 6.600L21 12l-6.600 2.400L12 21l-2.400-6.600L3 12l6.600-2.400z']];
    const LIEUX = {
      temps: [
        ['Civilisations', [['L’Égypte', 'Au pied des pyramides'], ['Athènes', 'Dans la Grèce antique'], ['Rome, la nuit', 'Vers l’an 100, dans les ruelles'], ['La Chine', 'Lanternes et conteurs au bord du canal']]],
        ['Grands moments', [['Pompéi', 'En 79, avant le réveil du Vésuve'], ['Les Vikings', 'Vers l’an 1000, cap sur l’Amérique'], ['Christophe Colomb', 'En 1492, le grand départ'], ['La tour Eiffel', 'Paris en 1889, l’Exposition universelle']]],
        ['XXe siècle', [['Paris', 'Dans les années 20'], ['Berlin', 'Vers 1928, tramways et cinémas'], ['Londres', 'Dans les années 60'], ['Les années 80', 'Une époque encore toute proche']]]],
      gens: [
        ['Histoire', [['Cléopâtre', 'Reine d’Égypte'], ['Jeanne d’Arc', 'L’héroïne d’Orléans'], ['Napoléon', 'L’Empereur des Français'], ['Gandhi', 'La force de la non-violence']]],
        ['Sciences', [['Marie Curie', 'Pionnière de la radioactivité'], ['Albert Einstein', 'Le père de la relativité'], ['Galilée', 'Le ciel vu par une lunette'], ['Isaac Newton', 'Les lois de la gravité']]],
        ['Arts', [['Léonard de Vinci', 'Peintre et inventeur'], ['William Shakespeare', 'Le théâtre du Globe'], ['Vincent van Gogh', 'Arles, l’été 1888'], ['Frida Kahlo', 'La Maison bleue, à Mexico']]]],
      monde: [
        ['Villes d’hier', [['Florence', 'En 1504, avec Michel-Ange'], ['Versailles', 'Vers 1685, à la cour du Roi-Soleil'], ['Constantinople', 'En 537, sous le dôme de Sainte-Sophie'], ['Grenade', 'Vers 1380, dans les palais de l’Alhambra']]],
        ['Aujourd’hui', [['Kyoto', 'Thé et jardins, au Japon'], ['Istanbul', 'Le ferry entre deux rives'], ['Marrakech', 'Les conteurs de la place'], ['Buenos Aires', 'Un air de tango']]],
        ['Expéditions', [['La route de Marco Polo', 'Vers l’Orient, dès 1271'], ['Le tour du monde', 'Avec Magellan et Elcano, en 1519'], ['Le pôle Sud', 'Amundsen et Scott, en 1911'], ['La Lune', 'Le 20 juillet 1969']]]],
      merveilles: [
        ['Mystères', [['Stonehenge', 'Qui a dressé ces pierres, et pourquoi ?'], ['Les lignes de Nazca', 'Des dessins géants au Pérou'], ['La Mary Celeste', 'Un navire désert, en 1872'], ['Le manuscrit de Voynich', 'Un livre que personne ne sait lire']]],
        ['Inventions', [['L’imprimerie', 'Chez Gutenberg, vers 1455'], ['La course des trains', 'Rainhill, en 1829'], ['Les débuts du cinéma', 'En 1895'], ['Le premier vol', 'Kitty Hawk, en 1903']]],
        ['Chefs-d’œuvre', [['La Joconde', 'Le portrait de Léonard de Vinci'], ['Les Tournesols', 'Les bouquets de Van Gogh'], ['Les cathédrales', 'La lumière de l’art gothique'], ['L’impressionnisme', 'Paris, en 1874']]]] };
    const IMAGES = {"L’Égypte": "url(pictures/egypt.jpg)", "Athènes": "url(pictures/athens.jpg)", "Rome, la nuit": "url(pictures/rome.jpg)", "La Chine": "url(pictures/china.jpg)", "Pompéi": "url(pictures/pompeii.jpg)", "Les Vikings": "url(pictures/vikings.jpg)", "Christophe Colomb": "url(pictures/columbus.jpg)", "La tour Eiffel": "url(pictures/eiffel.jpg)", "Paris": "url(pictures/paris_1920s.jpg)", "Berlin": "url(pictures/berlin_1928.jpg)", "Londres": "url(pictures/london_1960s.jpg)", "Les années 80": "url(pictures/eighties.jpg)", "Cléopâtre": "url(pictures/cleopatra.jpg)", "Jeanne d’Arc": "url(pictures/joan_of_arc.jpg)", "Napoléon": "url(pictures/napoleon.jpg)", "Gandhi": "url(pictures/gandhi.jpg)", "Marie Curie": "url(pictures/marie_curie.jpg)", "Albert Einstein": "url(pictures/einstein.jpg)", "Galilée": "url(pictures/galileo.jpg)", "Isaac Newton": "url(pictures/newton.jpg)", "Léonard de Vinci": "url(pictures/leonardo.png)", "William Shakespeare": "url(pictures/shakespeare.jpg)", "Vincent van Gogh": "url(pictures/van_gogh.jpg)", "Frida Kahlo": "url(pictures/kahlo.jpg)", "Florence": "url(pictures/florence.jpg)", "Versailles": "url(pictures/versailles.jpg)", "Constantinople": "url(pictures/constantinople.jpg)", "Grenade": "url(pictures/granada.jpg)", "Kyoto": "url(pictures/kyoto.jpg)", "Istanbul": "url(pictures/istanbul.jpg)", "Marrakech": "url(pictures/marrakesh.jpg)", "Buenos Aires": "url(pictures/buenos_aires.jpg)", "La route de Marco Polo": "url(pictures/marco_polo.jpg)", "Le tour du monde": "url(pictures/magellan.png)", "Le pôle Sud": "url(pictures/south_pole.jpg)", "La Lune": "url(pictures/moon.jpg)", "Stonehenge": "url(pictures/stonehenge.jpg)", "Les lignes de Nazca": "url(pictures/nazca.jpg)", "La Mary Celeste": "url(pictures/mary_celeste.jpg)", "Le manuscrit de Voynich": "url(pictures/voynich.jpg)", "L’imprimerie": "url(pictures/printing.png)", "La course des trains": "url(pictures/rainhill.jpg)", "Les débuts du cinéma": "url(pictures/cinema.jpg)", "Le premier vol": "url(pictures/first_flight.jpg)", "La Joconde": "url(pictures/mona_lisa.jpg)", "Les Tournesols": "url(pictures/sunflowers.jpg)", "Les cathédrales": "url(pictures/cathedrals.jpg)", "L’impressionnisme": "url(pictures/impressionism.jpg)", "@temps": "url(pictures/egypt.jpg)", "@gens": "url(pictures/marie_curie.jpg)", "@monde": "url(pictures/kyoto.jpg)", "@merveilles": "url(pictures/stonehenge.jpg)"};
    const TEINTES = { temps: '#ffecc7', gens: '#ffdfd0', monde: '#d8edf2', merveilles: '#e9dbf9', surprise: '#ffe5d9' };
    const libreSujet = s.sujet === 'surprise', groupes = LIEUX[s.sujet] || [], perso = s.sujet === 'gens';
    const lieux = [...groupes.flatMap((g) => g[1]), ['surprise']];
    const choisirSujet = ([id, label, note, icon]) => ({ ...opt(s.sujet === id, label, note, () => up({ sujet: id, lieu: s.sujet === id ? s.lieu : '', onglet: s.sujet === id ? s.onglet : 0 })), icon: icon || 'M4 9h16v11H4zM12 9v11M12 9c-6 0-6-6-3-6 2 0 3 3 3 6 0-3 1-6 3-6 3 0 3 6-3 6', trait: IMAGES['@' + id] ? '0' : '1', init: '', tint: TEINTES[id], photo: IMAGES['@' + id] || 'none' });
    const icone = (SUJETS.find((x) => x[0] === s.sujet) || [])[3] || 'M0 0';
    const choisirLieu = ([label, note]) => ({ original:label, ...opt(s.lieu === label, label, note, () => up({ lieu: label })), icon: icone, trait: perso ? '0' : '1', init: perso ? label.split(' ').filter((m) => /^[A-ZÉ]/.test(m)).map((m) => m[0]).slice(0, 2).join('') : '', tint: TEINTES[s.sujet], ...(IMAGES[label] ? { photo: IMAGES[label], trait: '0', init: '' } : { photo: 'none' }) });
    const RECITS = [['court', 'Court et léger'], ['riche', 'Riche en détails']];
    const JOURS = ['lundi', 'mardi', 'mercredi', 'jeudi', 'vendredi', 'samedi', 'dimanche'];
    const PRE = { 1234567: 'Tous les jours', 12345: 'Du lundi au vendredi', 67: 'Le week-end' };
    const FINS = [['sans_fin', 'Jusqu’à ce que j’arrête'], ['7', '1 semaine'], ['14', '2 semaines'], ['28', '4 semaines']];
    const planned = !!s.quand && s.quand !== 'libre', isDuo = s.mode === 'duo', hasV = s.mode !== 'ecran';
    const CANAUX = [
      planned && ['appel', 'Au téléphone', { voix: 'VYVA vous appelle et le voyage commence.', ecran: 'VYVA vous appelle, puis vous envoie par SMS le lien à ouvrir sur votre écran.', duo: 'VYVA vous appelle et vous envoie par SMS le lien des images.' }[s.mode]],
      !planned && ['tel', 'Au téléphone', s.mode === 'voix' ? 'Vous appelez VYVA quand vous le souhaitez.' : 'Vous appelez VYVA quand vous le souhaitez. Un SMS vous donne le lien des images.'],
      ['whatsapp', 'Sur WhatsApp', !planned ? 'Vous écrivez à VYVA quand vous le souhaitez.' : s.mode === 'voix' ? 'VYVA vous écrit. Vous touchez « Appelez-moi ».' : 'VYVA vous envoie le lien du voyage.'],
      ['appli', 'Dans l’application VYVA', planned ? 'Votre voyage vous attend dans l’application.' : 'Vous ouvrez l’application quand vous le souhaitez.']].filter(Boolean);
    const RAPPELS = [['0', 'Ne pas rappeler'], ['1', 'Réessayer 1 fois'], ['2', 'Réessayer 2 fois'], ['3', 'Réessayer 3 fois']];
    const canalOk = CANAUX.some((c) => c[0] === s.canal);
    const hits = () => s.fin === 'sans_fin' || [...Array(7).keys()].some((i) => i < Number(s.fin) && s.jours.includes(String(new Date(plus(s.debut, i) + 'T12:00:00Z').getUTCDay() || 7)));
    const bad = { mode: () => !s.mode && 'Choisissez une façon de voyager.', 
      sujet: () => !s.sujet && 'Choisissez une aventure.',
      lieu: () => !libreSujet && !lieux.some((l) => l[0] === s.lieu) && (perso ? 'Choisissez une personne.' : 'Choisissez une destination.'),
      quand: () => !s.quand ? 'Choisissez vos jours.' : planned && !s.jours ? 'Choisissez au moins un jour.' : planned && !s.heure && 'Choisissez une heure.',
      periode: () => !s.debut ? 'Choisissez la date du premier voyage.' : s.debut < demain ? 'La première date possible est le ' + nice(demain) + '.' : !hits() && 'Aucun voyage sur ces dates. Prolongez un peu la période.',
      contact: () => !canalOk && 'Choisissez une option.' };
    const problem = (k) => (bad[k] && bad[k]()) || '';
    const steps = ['mode', 'sujet', ...(libreSujet ? [] : ['lieu']), 'quand', 'contact'], extra = ['eviter', 'seance', 'periode', 'langue'];
    const keys = [...steps, ...(planned ? ['periode'] : [])];
    const all = [...steps, 'ok'], i = extra.includes(s.at) ? all.length - 1 : all.indexOf(s.at);
    const noMin = hasV && this.props.noMinutes === true;
    const next = () => {
      if(s.at==='ok'){const missing=keys.find(k=>problem(k));if(missing)go(missing,{editing:true});else finish();return;}
      const p = problem(s.at); if (p) { this.setState({ hint: p }); return; }
      if (s.editing) { const b = keys.find((k) => problem(k)); go(b || 'ok', { editing: !!b }); return; }
      go(all[i + 1]);
    };
    const joursText = PRE[s.jours] || [...s.jours].map((n) => 'le ' + JOURS[n - 1]).join(', ').replace(/, (?=[^,]*$)/, ' et ').replace(/^l/, 'L');
    const heureText = s.heure.replace(':00', ' h').replace(':', ' h ') + ' (' + vyvaZone.id + ')';
    const premier = planned && s.debut && s.jours ? [0, 1, 2, 3, 4, 5, 6].map((n) => plus(s.debut, n)).find((d) => s.jours.includes(String(new Date(d + 'T12:00:00Z').getUTCDay() || 7))) : '';
    const depart = s.canal === 'tel' ? (s.mode === 'voix' ? 'Vous appelez VYVA.' : 'Vous appelez VYVA et recevez le lien des images par SMS.') : s.canal === 'appel' ? (s.mode === 'voix' ? 'VYVA vous appelle.' : 'VYVA vous appelle et vous envoie le lien des images par SMS.') : s.canal === 'whatsapp' ? (!planned ? 'Vous écrivez à VYVA sur WhatsApp.' : s.mode === 'voix' ? 'VYVA vous écrit sur WhatsApp. Vous touchez « Appelez-moi ».' : 'VYVA vous envoie le lien sur WhatsApp.') : 'Vous ouvrez l’application VYVA.';
    const detail = (lieux.find((l) => l[0] === s.lieu) || [])[1], auHasard = s.lieu === 'surprise';
    const lieuText = auHasard ? 'VYVA me surprend' : s.lieu + (detail ? '. ' + detail : '');
    const lieuCourt = auHasard ? 'VYVA me surprend' : s.lieu;
    const dest = libreSujet || auHasard ? (perso ? 'Vous rencontrez une personne surprise, dans une conversation imaginée.' : 'Votre voyage reste secret jusqu’au départ.') : perso ? 'Vous rencontrez ' + s.lieu + ', dans une conversation imaginée.' : 'Votre voyage : ' + s.lieu + '.';
    const suite = 'À la fin, VYVA vous propose un prochain voyage. Vous décidez.';
    const row = (k, v, to) => ({ k, v, aria: 'Modifier : ' + k, go: () => go(to, { editing: true, saved: false }) });
    const pre = (id, label) => opt(s.quand === id, label, '', () => up({ quand: id, jours: id === 'libre' ? '' : id === 'choix' ? (s.quand === 'choix' ? s.jours : '') : id }));
    const Q = { mode: 'Comment aimeriez-vous voyager ?', langue: 'Dans quelle langue ?', sujet: 'Quelle aventure vous tente ?', lieu: { temps: 'Quel moment vous attire ?', gens: 'Qui aimeriez-vous rencontrer ?', merveilles: 'Qu’est-ce qui vous intrigue ?' }[s.sujet] || 'Où partons-nous en premier ?', eviter: 'Que préférez-vous éviter ?', seance: 'Quel voyage vous convient ?', quand: 'Quand aimeriez-vous partir ?', periode: 'Quand commençons-nous ?', contact: 'Où nous retrouvons-nous pour partir ?', ok: s.saved ? 'C’est noté !' : 'Tout vous convient ?' };
    const out = { firstDate:premier, q: Q[s.at], hint: s.hint, z: s.zoom ? '1.2' : '1', zoomOn: s.zoom, zoomText: s.zoom ? 'A−' : 'A+', zoom: () => this.setState({ zoom: !s.zoom }), mic: () => this.setState({ mic: !s.mic }), micOn: s.mic,
      now: String(i + 1), total: String(all.length), stepText: 'Étape ' + (i + 1) + ' sur ' + all.length,
      bars: all.map((k, j) => ({ bg: j === i ? '#6926b1' : j < i ? '#a071d3' : '#e6deef' })),
      modes: one('mode', MODES), langues: one('langue', LANGUES),
      noteLieu: perso ? 'Faites connaissance ! Chaque conversation s’inspire de biographies approuvées et de réalisations reconnues. VYVA imagine les réponses.' : 'C’est votre premier voyage. Ensuite, vous pourrez toujours demander autre chose à VYVA.',
      sujets: [...SUJETS, SURPRISE].map(choisirSujet), hasard: [opt(auHasard, 'VYVA me surprend', '', () => up({ lieu: 'surprise' }))],
      onglets: groupes.map((g, n) => { const on = s.onglet === n; return { on, label: g[0], pick: () => this.setState({ onglet: n, hint: '' }), bg: on ? '#6926b1' : 'transparent', ink: on ? '#ffffff' : '#4c158d' }; }),
      lieuxVus: ((groupes[s.onglet] || [])[1] || []).map(choisirLieu), choisi: s.at === 'lieu' && !!s.lieu, choisiText: lieuCourt,
      eviter: many('eviter', ['Guerre', 'Maladie', 'Mort', 'Religion', 'Politique']),
      recits: one('recit', RECITS), questions: one('questions', [['oui', 'Oui'], ['non', 'Non']]),
      jpre: [pre('libre', 'Quand j’en ai envie'), ...['1234567', '12345', '67'].map((k) => pre(k, PRE[k])), pre('choix', 'Choisir mes jours')],
      custom: s.quand === 'choix', planned, jours: JOURS.map((d, j) => opt(s.jours.includes(String(j + 1)), d[0].toUpperCase() + d.slice(1), '', () => up({ jours: flip([...s.jours], String(j + 1)).sort().join('') }))),
      heures: [...[['10:00', '10 h'], ['15:00', '15 h'], ['18:00', '18 h']].map(([k, t]) => opt(!s.autreHeure && s.heure === k, t, '', () => up({ heure: k, autreHeure: false }))), opt(s.autreHeure, 'Autre heure', '', () => up({ autreHeure: true }))],
      autreHeure: s.autreHeure, heure: s.heure, setHeure: (e) => up({ heure: e.target.value }),
      debuts: [...[[0, 'Demain'], [1, 'Après-demain'], [6, 'Dans une semaine']].map(([k, t]) => opt(!s.autreDebut && s.debut === plus(demain, k), t, nice(plus(demain, k), { weekday: 'short', day: 'numeric', month: 'long' }), () => up({ debut: plus(demain, k), autreDebut: false }))), opt(s.autreDebut, 'Autre date', 'À choisir', () => up({ autreDebut: true }))],
      autreDebut: s.autreDebut, debut: s.debut, min: demain, setDebut: (e) => up({ debut: e.target.value }), fins: one('fin', FINS),
      canaux: one('canal', CANAUX), isAppel: s.canal === 'appel' && canalOk, rappels: one('rappels', RAPPELS),
      voyageTitre: planned ? (premier ? 'Votre premier voyage : ' + nice(premier) + ', ' + heureText : '') : 'Votre voyage, quand vous en avez envie', voyageEtapes: [depart, dest, 'Vous vous arrêtez quand vous voulez.', suite].map((t, j) => ({ n: String(j + 1), t })),
      recap: s.at !== 'ok' ? [] : [
        row('Façon de voyager', name(MODES, s.mode), 'mode'),
        row('Aventure', name([...SUJETS, SURPRISE], s.sujet), 'sujet'),
        ...(libreSujet ? [] : [row(perso ? 'Première rencontre' : 'Premier voyage', lieuText, 'lieu')]),
        row('Jours et heure', planned ? joursText + ', à ' + heureText : 'Quand vous en avez envie', 'quand'),
        row('Point de départ', name(CANAUX, s.canal) + (s.canal === 'appel' ? '. ' + name(RAPPELS, s.rappels) : ''), 'contact')],
      reglages: s.at !== 'ok' ? [] : [
        row('Sujets à éviter', s.eviter.join(', ') || 'Aucun', 'eviter'),
        row('Façon de raconter', name(RECITS, s.recit) + (s.questions === 'oui' ? ', avec des questions' : ', sans questions'), 'seance'),
        ...(planned ? [row('Dates', 'Dès le ' + nice(s.debut) + ', ' + (s.fin === 'sans_fin' ? 'jusqu’à ce que vous arrêtiez' : 'pendant ' + name(FINS, s.fin)), 'periode')] : []),
        row('Langue', name(LANGUES, s.langue), 'langue')],
      saved: s.saved, savedBg: noMin ? '#fff0d6' : '#dff3e8', savedInk: noMin ? '#4f3208' : '#17452c', savedTitle: s.told ? 'Ceci est une maquette.' : 'Vos choix sont enregistrés.',
      savedText: s.told ? 'Le bouton n’ouvre rien pour le moment.' : noMin ? 'Il ne vous reste plus de minutes. Ajoutez-en pour commencer votre premier voyage.' : planned ? 'Votre premier voyage est prévu. Vous pouvez aussi partir maintenant.' : 'Vous pouvez partir maintenant.',
      back: () => { if (s.editing) { const b = keys.find((k) => problem(k)); if (b === s.at) this.setState({ hint: problem(b) }); else go(b || 'ok', { editing: !!b }); } else if (i > 0) go(all[i - 1], { saved: false }); else parent.leaveTrip(false); },
      backText: s.editing ? '← Récapitulatif' : i === 0 ? '← Activités' : '← Retour', next, nextText: s.at === 'ok' ? (!s.saved ? 'Enregistrer mes choix' : noMin ? 'Ajouter des minutes' : 'Commencer un voyage') : s.editing ? 'Enregistrer' : 'Continuer →' };
    for (const k of [...all, ...extra]) out['is_' + k] = s.at === k;
    return out;
  }
}
const input=parent.tripInput, lang=input.lang||'fr', idx=languages.indexOf(lang)
document.documentElement.lang=lang
vyvaZone.set(parent.vyvaZone.id)
const {name:title,labels:L,weekdays,cards}=journeyCopy(lang,list)
document.title=title
const pick=(...args)=>args[idx]
const ui=new Component({})
if(input.previous)Object.assign(ui.state,input.previous,{at:input.edit?'ok':'mode',editing:false,hint:'',saved:false})
else ui.state.langue=lang
ui.state.zoom=input.big
const s=ui.state
const template=document.querySelector('#layout'), mount=document.querySelector('#mount')
const activity=pick("Activities","Activités","Actividades","Aktivitäten","Atividades")
const notice=parent.offlineText||pick('Preview only. Nothing will be sent or scheduled.','Aperçu uniquement. Aucun envoi ni aucune programmation.','Solo vista previa. No se enviará ni programará nada.','Nur Vorschau. Es wird nichts gesendet oder geplant.','Apenas pré-visualização. Nada será enviado ou agendado.')
const staticWords={
 'La voix n’est pas active dans cette maquette.':notice,
 'Votre choix :':pick('Selected','Votre choix','Selección','Auswahl','Escolha')+' · ',
 'Facultatif. Vous pouvez continuer sans choisir.':pick('Optional. You can leave this blank.','Facultatif. Vous pouvez continuer sans choisir.','Opcional. Puede continuar sin elegir.','Optional. Sie können ohne Auswahl fortfahren.','Opcional. Pode continuar sem escolher.'),
 'Façon de raconter':L.detail_level,'Des questions amusantes en chemin ?':L.playful_questions,
 'Les questions sont là pour le plaisir. Il n’y a pas de score.':pick('Just for fun. No score.','Les questions sont là pour le plaisir. Il n’y a pas de score.','Solo por diversión. Sin puntuación.','Nur zum Spaß, ohne Punkte.','Só por diversão. Sem pontuação.'),
 'Votre heure':L.time,'Autre heure':pick('Another time','Autre heure','Otra hora','Andere Uhrzeit','Outra hora'),
 'Premier voyage':L.start_date,'Autre date':pick('Another date','Autre date','Otra fecha','Anderes Datum','Outra data'),
 'Pendant combien de temps ?':L.end_date,'Si vous ne répondez pas':L.call_retries,'Modifier':L.edit,'Réglages facultatifs':L.options,
 'VYVA ne remplace pas les services d’urgence.':pick('VYVA does not replace emergency services.','VYVA ne remplace pas les services d’urgence.','VYVA no sustituye a los servicios de emergencia.','VYVA ersetzt keinen Notdienst.','A VYVA não substitui os serviços de emergência.'),
 'Agrandir le texte':pick('Text size','Taille du texte','Tamaño del texto','Schriftgröße','Tamanho do texto'),'Parler à VYVA':notice,
 'Étape':activity,'Jours':L.schedule,'Vos jours':L.custom,'À éviter':L.avoid_topics,'Thèmes':L.adventure,'Heure':L.time,'Durée du programme':L.end_date
}
const subject={temps:'past',gens:'people',monde:'world',merveilles:'wonders',surprise:'surprise'}
const topicsFR=['Guerre','Maladie','Mort','Religion','Politique'],topicsEN=['war','illness','death','religion','politics']
const trip=()=>list.find(x=>x.label_fr===s.lieu)
const mode=()=>({voix:'voice',ecran:'touch',duo:'dual'})[s.mode]
const channel=()=>({appel:'phone',tel:'phone',appli:'app',whatsapp:'whatsapp'})[s.canal]
const planned=()=>s.quand&&s.quand!=='libre'
const fmt=d=>new Intl.DateTimeFormat(lang==='pt'?'pt-PT':lang,{weekday:'short',day:'numeric',month:'long',year:'numeric',timeZone:'UTC'}).format(new Date(d))
const say=(entries,words)=>entries.forEach((v,i)=>{v.label=words[i];v.note='';v.hasNote=false})
function values(){
 const o=ui.renderVals()
 o.title=title;o.disclaimer=notice;o.welcome=pick('What shall we do today?','On fait quoi aujourd’hui ?','¿Qué hacemos hoy?','Was machen wir heute?','O que vamos fazer hoje?')
 o.nextText=s.at==='ok'?L.save:s.editing?L.save:L.next+' →'
 o.backText='← '+(s.editing?L.review:s.at==='mode'?activity:L.back)
 if(lang==='fr'){
  if(s.sujet==='gens')o.noteLieu=L.imagination
  return o
 }
 const a=subject[s.sujet]
 const first=s.sujet==='gens'?L.meet:s.sujet==='merveilles'?L.discover:L.first_journey
 o.q=({mode:L.mode_policy,sujet:L.adventure,lieu:first,quand:L.schedule,contact:L.start_channel,ok:L.review,langue:L.language,eviter:L.avoid_topics,seance:L.detail_level,periode:L.start_date})[s.at]
 if(o.hint)o.hint=L.invalid_request
 o.stepText=o.now+' / '+o.total
 say(o.modes,[L.voice,L.touch,L.dual])
 const modeNotes=pick(['Listen, respond and ask questions.','Read, look and tap the screen.','Listen while you follow along on screen.'],[],['Escuche, responda y haga preguntas.','Lea, observe y toque la pantalla.','Escuche mientras sigue el viaje en pantalla.'],['Zuhören, antworten und Fragen stellen.','Lesen, anschauen und antippen.','Zuhören und gleichzeitig am Bildschirm mitlesen.'],['Ouça, responda e faça perguntas.','Leia, veja e toque no ecrã.','Ouça enquanto acompanha no ecrã.'])
 o.modes.forEach((v,i)=>{v.note=modeNotes[i];v.hasNote=true})
 say(o.sujets,[L.past,L.people,L.world,L.wonders,L.surprise])
 o.sujets.slice(0,4).forEach((v,i)=>{v.note=[0,5,10].map(n=>cards[i*12+n].title).join(' · ');v.hasNote=true})
 o.noteLieu=a==='people'?L.imagination:L.first_journey
 say(o.hasard,[L.surprise])
 const subset=cards.filter(x=>x.adventure===a)
 o.onglets.forEach((v,i)=>v.label=L[subset[i*4].group])
 const dest=cards.find(x=>x.key===trip()?.key)?.title||L.surprise
 say(o.lieuxVus,subset.slice(s.onglet*4,s.onglet*4+4).map(x=>x.title))
 o.choisiText=dest
 say(o.eviter,topicsEN.map(k=>L[k]));say(o.recits,[L.light,L.rich])
 say(o.questions,pick(['Yes','No'],[],['Sí','No'],['Ja','Nein'],['Sim','Não']))
 say(o.jpre,[L.on_demand,L.daily,L.weekdays,L.weekend,L.custom]);say(o.jours,weekdays)
 say(o.heures,['10:00','15:00','18:00',staticWords['Autre heure']])
 say(o.debuts,[1,2,7].map(n=>fmt(ui.plus(ui.today(),n))).concat(staticWords['Autre date']))
 const weeks=pick(['1 week','2 weeks','4 weeks'],[],['1 semana','2 semanas','4 semanas'],['1 Woche','2 Wochen','4 Wochen'],['1 semana','2 semanas','4 semanas'])
 say(o.fins,[L.indefinite,...weeks])
 say(o.canaux,[L.phone,L.whatsapp,L.app]);say(o.rappels,['0','1','2','3'])
 const call=planned()?pick('VYVA calls you.',null,'VYVA le llama.','VYVA ruft Sie an.','A VYVA liga-lhe.'):pick('You call VYVA whenever you like.',null,'Llame a VYVA cuando quiera.','Sie rufen VYVA an, wann Sie möchten.','Ligue à VYVA quando quiser.')
 o.canaux[0].note=call+(s.mode!=='voix'?' '+L.sms:'');o.canaux[0].hasNote=true
 o.canaux[1].note=planned()?(s.mode==='voix'?pick('Tap “Call me” in WhatsApp.',null,'Pulse «Llámame» en WhatsApp.','Tippen Sie in WhatsApp auf „Ruf mich an“.','Toque em «Ligue-me» no WhatsApp.'):pick('Receive the journey link in WhatsApp.',null,'Reciba el enlace en WhatsApp.','Sie erhalten den Link per WhatsApp.','Receba a ligação no WhatsApp.')):pick('Message VYVA whenever you like.',null,'Escriba a VYVA cuando quiera.','Schreiben Sie VYVA, wann Sie möchten.','Escreva à VYVA quando quiser.')
 o.canaux[1].hasNote=true
 if(s.at==='ok'){
  const daysText=({'12345':L.weekdays,'1234567':L.daily,'67':L.weekend})[s.jours]||[...s.jours].map(n=>weekdays[+n-1]).join(', ')
  const dateText=planned()?daysText+' · '+s.heure+' ('+vyvaZone.id+')':L.on_demand
  const channelText=L[channel()]+(s.canal==='appel'?' · '+L.call_retries+' '+s.rappels:'')
  const rows=[[L.mode_policy,L[mode()]],[L.adventure,L[a]],...(a==='surprise'?[]:[[first,dest]]),[L.schedule,dateText],[L.start_channel,channelText]]
  const extra=[[L.avoid_topics,s.eviter.map(v=>L[topicsEN[topicsFR.indexOf(v)]]).join(', ')||'—'],[L.detail_level,L[s.recit==='court'?'light':'rich']+' · '+L.playful_questions+' · '+o.questions[s.questions==='oui'?0:1].label],...(planned()?[[L.start_date,fmt(s.debut)+' · '+o.fins.find(v=>v.on).label]]:[]),[L.language,o.langues.find(v=>v.on).label]]
  for(const [items,data] of [[o.recap,rows],[o.reglages,extra]])items.forEach((v,i)=>{[v.k,v.v]=data[i];v.aria=L.edit+' · '+v.k})
  o.voyageTitre=planned()&&o.firstDate?fmt(o.firstDate)+' · '+s.heure+' ('+vyvaZone.id+')':L.on_demand
  const story=[o.canaux.find(v=>v.on).note||L.app,dest,
   pick('Stop whenever you like.',null,'Puede parar cuando quiera.','Sie können jederzeit aufhören.','Pode parar quando quiser.'),
   pick('VYVA suggests the next journey. You decide.',null,'VYVA propone el próximo viaje. Usted decide.','VYVA schlägt die nächste Reise vor. Sie entscheiden.','A VYVA sugere a próxima viagem. A decisão é sua.')]
  o.voyageEtapes.forEach((v,i)=>v.t=story[i])
 }
 return o
}
function finish(){
 const o=values()
 const result={mode_policy:mode(),language:s.langue,adventure:subject[s.sujet],
  first_journey:s.sujet==='surprise'?null:s.lieu==='surprise'?'surprise':trip()?.key,
  avoid_topics:s.eviter.map(v=>topicsEN[topicsFR.indexOf(v)]),detail_level:s.recit==='court'?'light':'rich',
  playful_questions:s.questions==='oui',schedule:planned()?{days:[...s.jours].map(Number),time:s.heure,time_zone:vyvaZone.id,start_date:s.debut,end_date:s.fin==='sans_fin'?null:ui.plus(s.debut,Number(s.fin)-1)}:'on_demand',
  call_retries:s.canal==='appel'?Number(s.rappels):0,start_channel:channel()}
 if(result.first_journey===undefined){ui.setState({hint:L.invalid_request});return}
 parent.leaveTrip({state:{...s},settings:result,title,summary:o.recap.map(r=>r.v).join(' · '),edit:L.edit})
}

let last=''
function render(){
 const old=[...mount.querySelectorAll('button,input')].indexOf(document.activeElement)
 const o=values()
 const fragment=template.content.cloneNode(true)
 function expand(node,ctx){
  const read=k=>k.trim().split('.').reduce((v,key)=>v?.[key],ctx)
  const replace=str=>str.replace(/{{\s*([\w.]+)\s*}}/g,(_,k)=>read(k)??'')
  const translate=str=>staticWords[str.replace(/\s+/g,' ').trim()]??str
  if(node.nodeType===3){node.nodeValue=replace(translate(node.nodeValue));return}
  if(node.nodeType===1){
   if(node.localName==='sc-for'||node.localName==='sc-if'){
    const loop=node.localName==='sc-for'
    const value=read(node.getAttribute(loop?'list':'value').slice(2,-2))
    const part=document.createDocumentFragment()
    for(const entry of loop?value||[]:value?[true]:[]){
     const local=loop?{...ctx,[node.getAttribute('as')]:entry}:ctx
     for(const child of node.childNodes){const clone=child.cloneNode(true);part.append(clone);expand(clone,local)}
    }
    node.replaceWith(part);return
   }
   for(const a of [...node.attributes]){
    if(a.name.startsWith('sc-camel-on-')){
     node.addEventListener(a.name.endsWith('click')?'click':'change',read(a.value.slice(2,-2)));node.removeAttribute(a.name)
    }else if(a.value.includes('{{'))node.setAttribute(a.name,replace(a.value))
    else if(a.name==='aria-label')node.setAttribute(a.name,translate(a.value))
   }
  }
  for(const child of [...node.childNodes])expand(child,ctx)
 }
 expand(fragment,o);mount.replaceChildren(fragment)
 const heading=mount.querySelector('[data-trip-time]')
 if(heading)vyvaZone.picker(heading.nextElementSibling)
 const credit=mount.querySelector('.credits')
 if(credit){credit.href='pictures'+(lang==='en'?'':'-'+lang)+'.html';credit.textContent=pick(...["Picture credits", "Cr\u00e9dits photos", "Cr\u00e9ditos de las im\u00e1genes", "Bildnachweise", "Cr\u00e9ditos das imagens"])}
 const h=mount.querySelector('h1')
 if(last!==s.at){h.tabIndex=-1;h.focus({preventScroll:true});scrollTo(0,0)}
 else mount.querySelectorAll('button,input')[old]?.focus({preventScroll:true})
 if(s.hint)mount.querySelector('[role=alert]')?.scrollIntoView({block:'center'})
 last=s.at
}
render()
