import type { LanguageCode } from "@/i18n/languages";

const order = ["en", "fr", "es", "de", "pt", "it"] as const;
type Texts = readonly [en: string, fr: string, es: string, de: string, pt: string, it: string];
const pick = (texts: Texts, language: LanguageCode) => texts[Math.max(0, order.indexOf(language as typeof order[number]))];

type Adventure = "past" | "people" | "world" | "wonders";

const tabs: Record<Adventure, readonly [Texts, Texts, Texts]> = {
  past: [
    ["Civilisations", "Civilisations", "Civilizaciones", "Kulturen", "Civilizações", "Civiltà"],
    ["Great moments", "Grands moments", "Grandes momentos", "Große Momente", "Grandes momentos", "Grandi momenti"],
    ["20th century", "XXe siècle", "Siglo XX", "20. Jh.", "Século XX", "Novecento"],
  ],
  people: [
    ["History", "Histoire", "Historia", "Geschichte", "História", "Storia"],
    ["Science", "Sciences", "Ciencia", "Wissenschaft", "Ciência", "Scienza"],
    ["Arts", "Arts", "Artes", "Kunst", "Artes", "Arti"],
  ],
  world: [
    ["Cities of old", "Villes d’hier", "Ciudades de ayer", "Städte von einst", "Cidades de ontem", "Città di ieri"],
    ["Today", "Aujourd’hui", "Hoy", "Heute", "Hoje", "Oggi"],
    ["Expeditions", "Expéditions", "Expediciones", "Expeditionen", "Expedições", "Spedizioni"],
  ],
  wonders: [
    ["Mysteries", "Mystères", "Misterios", "Rätsel", "Mistérios", "Misteri"],
    ["Inventions", "Inventions", "Inventos", "Erfindungen", "Invenções", "Invenzioni"],
    ["Masterpieces", "Chefs-d’œuvre", "Obras maestras", "Meisterwerke", "Obras-primas", "Capolavori"],
  ],
};

const notes: Record<string, readonly [tab: 0 | 1 | 2, ...Texts]> = {
  egypt: [0, "At the foot of the pyramids", "Au pied des pyramides", "Al pie de las pirámides", "Am Fuß der Pyramiden", "Ao pé das pirâmides", "Ai piedi delle piramidi"],
  athens: [0, "In ancient Greece", "Dans la Grèce antique", "En la antigua Grecia", "Im alten Griechenland", "Na Grécia antiga", "Nell’antica Grecia"],
  rome: [0, "Through the narrow streets", "Vers l’an 100, dans les ruelles", "Hacia el año 100, por las callejuelas", "Um das Jahr 100, in den Gassen", "Por volta do ano 100, nas ruelas", "Verso l’anno 100, nei vicoli"],
  china: [0, "Lanterns and storytellers by the canal", "Lanternes et conteurs au bord du canal", "Faroles y cuentacuentos junto al canal", "Laternen und Erzähler am Kanal", "Lanternas e contadores junto ao canal", "Lanterne e cantastorie lungo il canale"],
  pompeii: [1, "Before Vesuvius awoke", "En 79, avant le réveil du Vésuve", "En el 79, antes de que despertara el Vesubio", "Im Jahr 79, bevor der Vesuv erwachte", "Em 79, antes de o Vesúvio acordar", "Nel 79, prima del risveglio del Vesuvio"],
  vikings: [1, "Setting sail for America", "Vers l’an 1000, cap sur l’Amérique", "Hacia el año 1000, rumbo a América", "Um das Jahr 1000, Kurs auf Amerika", "Por volta do ano 1000, rumo à América", "Verso l’anno 1000, rotta per l’America"],
  columbus: [1, "The great departure", "En 1492, le grand départ", "En 1492, la gran partida", "1492, der große Aufbruch", "Em 1492, a grande partida", "Nel 1492, la grande partenza"],
  eiffel: [1, "Paris and the World’s Fair", "Paris en 1889, l’Exposition universelle", "París en 1889, la Exposición Universal", "Paris 1889, die Weltausstellung", "Paris em 1889, a Exposição Universal", "Parigi nel 1889, l’Esposizione universale"],
  paris_1920s: [2, "Cafés, music and bright lights", "Dans les années 20", "En los años 20", "In den 1920er-Jahren", "Nos anos 20", "Negli anni Venti"],
  berlin_1928: [2, "Trams and cinemas", "Vers 1928, tramways et cinémas", "Hacia 1928, tranvías y cines", "Um 1928, Straßenbahnen und Kinos", "Por volta de 1928, elétricos e cinemas", "Verso il 1928, tram e cinema"],
  london_1960s: [2, "Music, fashion and colour", "Dans les années 60", "En los años 60", "In den 1960er-Jahren", "Nos anos 60", "Negli anni Sessanta"],
  eighties: [2, "A time that still feels close", "Une époque encore toute proche", "Una época aún muy cercana", "Eine Zeit, die noch ganz nah ist", "Uma época ainda muito próxima", "Un’epoca ancora vicina"],

  cleopatra: [0, "Queen of Egypt", "Reine d’Égypte", "Reina de Egipto", "Königin von Ägypten", "Rainha do Egito", "Regina d’Egitto"],
  joan_of_arc: [0, "The heroine of Orléans", "L’héroïne d’Orléans", "La heroína de Orleans", "Die Heldin von Orléans", "A heroína de Orleães", "L’eroina di Orléans"],
  napoleon: [0, "Emperor of the French", "L’Empereur des Français", "Emperador de los franceses", "Kaiser der Franzosen", "Imperador dos Franceses", "Imperatore dei francesi"],
  gandhi: [0, "The strength of non-violence", "La force de la non-violence", "La fuerza de la no violencia", "Die Kraft der Gewaltlosigkeit", "A força da não-violência", "La forza della nonviolenza"],
  marie_curie: [1, "Pioneer of radioactivity", "Pionnière de la radioactivité", "Pionera de la radiactividad", "Pionierin der Radioaktivität", "Pioneira da radioatividade", "Pioniera della radioattività"],
  einstein: [1, "The father of relativity", "Le père de la relativité", "El padre de la relatividad", "Der Vater der Relativitätstheorie", "O pai da relatividade", "Il padre della relatività"],
  galileo: [1, "The sky through a telescope", "Le ciel vu par une lunette", "El cielo visto por un telescopio", "Der Himmel durch ein Fernrohr", "O céu visto por uma luneta", "Il cielo visto dal cannocchiale"],
  newton: [1, "The laws of gravity", "Les lois de la gravité", "Las leyes de la gravedad", "Die Gesetze der Schwerkraft", "As leis da gravidade", "Le leggi della gravità"],
  leonardo: [2, "Painter and inventor", "Peintre et inventeur", "Pintor e inventor", "Maler und Erfinder", "Pintor e inventor", "Pittore e inventore"],
  shakespeare: [2, "The Globe Theatre", "Le théâtre du Globe", "El teatro del Globo", "Das Globe Theatre", "O teatro Globe", "Il Globe Theatre"],
  van_gogh: [2, "Arles, summer 1888", "Arles, l’été 1888", "Arlés, verano de 1888", "Arles, Sommer 1888", "Arles, verão de 1888", "Arles, estate 1888"],
  kahlo: [2, "The Blue House, in Mexico City", "La Maison bleue, à Mexico", "La Casa Azul, en Ciudad de México", "Das Blaue Haus in Mexiko-Stadt", "A Casa Azul, na Cidade do México", "La Casa Azul, a Città del Messico"],

  florence: [0, "With Michelangelo", "En 1504, avec Michel-Ange", "En 1504, con Miguel Ángel", "1504, mit Michelangelo", "Em 1504, com Miguel Ângelo", "Nel 1504, con Michelangelo"],
  versailles: [0, "At the court of the Sun King", "Vers 1685, à la cour du Roi-Soleil", "Hacia 1685, en la corte del Rey Sol", "Um 1685, am Hof des Sonnenkönigs", "Por volta de 1685, na corte do Rei Sol", "Verso il 1685, alla corte del Re Sole"],
  constantinople: [0, "Beneath the dome of Hagia Sophia", "En 537, sous le dôme de Sainte-Sophie", "En 537, bajo la cúpula de Santa Sofía", "537, unter der Kuppel der Hagia Sophia", "Em 537, sob a cúpula de Santa Sofia", "Nel 537, sotto la cupola di Santa Sofia"],
  granada: [0, "In the palaces of the Alhambra", "Vers 1380, dans les palais de l’Alhambra", "Hacia 1380, en los palacios de la Alhambra", "Um 1380, in den Palästen der Alhambra", "Por volta de 1380, nos palácios de Alhambra", "Verso il 1380, nei palazzi dell’Alhambra"],
  kyoto: [1, "Tea and gardens in Japan", "Thé et jardins, au Japon", "Té y jardines, en Japón", "Tee und Gärten in Japan", "Chá e jardins, no Japão", "Tè e giardini, in Giappone"],
  istanbul: [1, "The ferry between two shores", "Le ferry entre deux rives", "El ferri entre dos orillas", "Die Fähre zwischen zwei Ufern", "O ferry entre duas margens", "Il traghetto tra due rive"],
  marrakesh: [1, "The storytellers in the square", "Les conteurs de la place", "Los cuentacuentos de la plaza", "Die Erzähler auf dem Platz", "Os contadores de histórias da praça", "I cantastorie della piazza"],
  buenos_aires: [1, "A breath of tango", "Un air de tango", "Un aire de tango", "Ein Hauch von Tango", "Um ar de tango", "Un’aria di tango"],
  marco_polo: [2, "Towards the East, from 1271", "Vers l’Orient, dès 1271", "Hacia Oriente, desde 1271", "Richtung Osten, ab 1271", "Rumo ao Oriente, a partir de 1271", "Verso l’Oriente, dal 1271"],
  magellan: [2, "Setting out in 1519", "Avec Magellan et Elcano, en 1519", "Con Magallanes y Elcano, en 1519", "Mit Magellan und Elcano, 1519", "Com Magalhães e Elcano, em 1519", "Con Magellano ed Elcano, nel 1519"],
  south_pole: [2, "Amundsen and Scott", "Amundsen et Scott, en 1911", "Amundsen y Scott, en 1911", "Amundsen und Scott, 1911", "Amundsen e Scott, em 1911", "Amundsen e Scott, nel 1911"],
  moon: [2, "The first steps", "Le 20 juillet 1969", "20 de julio de 1969", "20. Juli 1969", "20 de julho de 1969", "20 luglio 1969"],

  stonehenge: [0, "Who raised these stones, and why?", "Qui a dressé ces pierres, et pourquoi ?", "¿Quién levantó estas piedras y por qué?", "Wer hat diese Steine errichtet, und warum?", "Quem ergueu estas pedras, e porquê?", "Chi ha eretto queste pietre, e perché?"],
  nazca: [0, "Giant drawings in Peru", "Des dessins géants au Pérou", "Dibujos gigantes en Perú", "Riesige Zeichnungen in Peru", "Desenhos gigantes no Peru", "Disegni giganti in Perù"],
  mary_celeste: [0, "A deserted ship, in 1872", "Un navire désert, en 1872", "Un barco desierto, en 1872", "Ein verlassenes Schiff, 1872", "Um navio deserto, em 1872", "Una nave deserta, nel 1872"],
  voynich: [0, "A book no one can read", "Un livre que personne ne sait lire", "Un libro que nadie sabe leer", "Ein Buch, das niemand lesen kann", "Um livro que ninguém sabe ler", "Un libro che nessuno sa leggere"],
  printing: [1, "With Gutenberg, about 1455", "Chez Gutenberg, vers 1455", "Con Gutenberg, hacia 1455", "Bei Gutenberg, um 1455", "Com Gutenberg, por volta de 1455", "Da Gutenberg, verso il 1455"],
  rainhill: [1, "The great locomotive race", "Rainhill, en 1829", "Rainhill, en 1829", "Rainhill, 1829", "Rainhill, em 1829", "Rainhill, nel 1829"],
  cinema: [1, "The first picture shows", "En 1895", "En 1895", "Im Jahr 1895", "Em 1895", "Nel 1895"],
  first_flight: [1, "Kitty Hawk", "Kitty Hawk, en 1903", "Kitty Hawk, en 1903", "Kitty Hawk, 1903", "Kitty Hawk, em 1903", "Kitty Hawk, nel 1903"],
  mona_lisa: [2, "Leonardo da Vinci’s portrait", "Le portrait de Léonard de Vinci", "El retrato de Leonardo da Vinci", "Das Porträt von Leonardo da Vinci", "O retrato de Leonardo da Vinci", "Il ritratto di Leonardo da Vinci"],
  sunflowers: [2, "The story behind the bouquets", "Les bouquets de Van Gogh", "Los ramos de Van Gogh", "Van Goghs Blumensträuße", "Os ramos de Van Gogh", "I mazzi di Van Gogh"],
  cathedrals: [2, "The light of Gothic art", "La lumière de l’art gothique", "La luz del arte gótico", "Das Licht der Gotik", "A luz da arte gótica", "La luce dell’arte gotica"],
  impressionism: [2, "Paris and its painters", "Paris, en 1874", "París, en 1874", "Paris, 1874", "Paris, em 1874", "Parigi, nel 1874"],
};

export const journeyTabs = (adventure: string, language: LanguageCode) =>
  (adventure in tabs ? tabs[adventure as Adventure] : []).map((texts) => pick(texts, language));
export const journeyTab = (key: string) => notes[key]?.[0] ?? 0;
export function journeyNote(key: string, language: LanguageCode) {
  if (!Object.hasOwn(notes, key)) return "";
  const [, ...texts] = notes[key];
  return pick(texts, language);
}
