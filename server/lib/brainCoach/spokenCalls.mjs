// Spoken exercises for scheduled Brain Coach calls. The wording is
// formal and the lengths suit listening. The WhatsApp screen and the stored
// exercise bank keep using generate() in replenish.mjs.
import { createHash } from "node:crypto";
import {
  locales, voiceKeys, lex, names, days, places, subjects, opposites, digits,
  random, shuffled,
} from "./replenish.mjs";

// Minutes the booking wizard shows for each spoken game
// (sites/vyva-demo/brain.js). Keep both lists the same.
export const voiceMinutes = {
  immediate_story_recall: 4,
  reverse_digits: 3,
  word_order: 2,
  target_count: 2,
  opposites: 2,
  instruction_follow: 3,
  odd_one_out: 2,
  number_sequence: 3,
  remaining_items: 3,
  spoken_riddles: 3,
  curious_minds: 3,
};

// Words that are easy to confuse on a phone line, by locale.
export const soundAlike = [
  "pear bear|cat hat|train tram|train plane|shirt skirt|coat boat",
  "pera perro|limón león|limón camión|camión avión|violín violonchelo",
  "Hut Hund|Hemd Hund|Schaf Schal|Socke Rock",
  "manteau marteau|manteau bateau|marteau bateau|chapeau bateau|chapeau manteau|camion avion|lion avion|lion camion|cerise chemise|violon violoncelle|lion violon",
  "leão limão|leão camião|leão avião|limão camião|camião avião|autocarro carro|violino violoncelo|chave chave-de-fendas",
].map((s) => s.split("|").map((p) => p.split(" ")));
const nameAlike = [
  "Lara Clara", "Lara Sara", "Clara Sara", "Anna Nina", "Mia Nina",
  "Mia Max", "Luis Julia", "Hugo Bruno",
].map((p) => p.split(" "));
const clash = (pairs, a, b) =>
  pairs.some(([x, y]) => (x === a && y === b) || (x === b && y === a));
function distinct(pool, n, r, pairs) {
  const out = [];
  for (const v of shuffled(pool, r)) {
    if (out.length === n) break;
    if (!out.some((o) => clash(pairs, o, v))) out.push(v);
  }
  return out;
}

// Pairs in the opposites list, by position, whose words overlap in meaning in
// at least one language ("dark" against both "bright" and "light"). They are
// never offered as wrong choices for each other.
export const relatedOpposites = [
  [1, 6, 11, 16, 19, 23], // high, big, long, wide, deep, thick
  [5, 14, 20, 21, 22, 23], // light, hard, bright, easy, strong, thick
  [13, 14, 15, 22, 24], // loud, hard, smooth, strong, sweet
  [2, 8], // fast, early
  [1, 13, 22], // high, loud, strong
  [3, 24], // wet, sweet
];

// More pairs for calls only, so generate() and the stored bank do not change.
// Each kind of word is offered only with words of the same kind.
const pairs = (...lines) => lines.map((s) => s.split("|").flatMap((p) => p.split("/")));
const moreAdjectives = pairs(
  "safe/dangerous|polite/rude|cheap/expensive|healthy/ill|beautiful/ugly|brave/cowardly|generous/stingy|hard-working/lazy|straight/curved|awake/asleep|guilty/innocent|true/false|interesting/boring|calm/nervous|tidy/untidy|famous/unknown|public/private|first/last|absent/present|single/married",
  "seguro/peligroso|educado/maleducado|barato/caro|sano/enfermo|bonito/feo|valiente/cobarde|generoso/tacaño|trabajador/perezoso|recto/curvo|despierto/dormido|culpable/inocente|verdadero/falso|interesante/aburrido|tranquilo/nervioso|ordenado/desordenado|famoso/desconocido|público/privado|primero/último|ausente/presente|soltero/casado",
  "sicher/gefährlich|höflich/unhöflich|billig/teuer|gesund/krank|schön/hässlich|mutig/feige|großzügig/geizig|fleißig/faul|gerade/krumm|wach/schlafend|schuldig/unschuldig|wahr/falsch|interessant/langweilig|ruhig/nervös|ordentlich/unordentlich|berühmt/unbekannt|öffentlich/privat|erster/letzter|abwesend/anwesend|ledig/verheiratet",
  "sûr/dangereux|poli/impoli|bon marché/cher|en bonne santé/malade|beau/laid|courageux/lâche|généreux/avare|travailleur/paresseux|droit/courbe|éveillé/endormi|coupable/innocent|vrai/faux|intéressant/ennuyeux|calme/nerveux|rangé/en désordre|célèbre/inconnu|public/privé|premier/dernier|absent/présent|célibataire/marié",
  "seguro/perigoso|educado/mal-educado|barato/caro|saudável/doente|bonito/feio|corajoso/cobarde|generoso/avarento|trabalhador/preguiçoso|reto/curvo|acordado/adormecido|culpado/inocente|verdadeiro/falso|interessante/aborrecido|calmo/nervoso|arrumado/desarrumado|famoso/desconhecido|público/privado|primeiro/último|ausente/presente|solteiro/casado",
);
const verbs = pairs(
  "buy/sell|start/finish|laugh/cry|give/take|win/lose|remember/forget|ask/answer|push/pull|arrive/leave|rise/fall|go in/go out|build/destroy|love/hate|fall asleep/wake up|sit down/stand up|accept/refuse|save/spend|allow/forbid|whisper/shout|turn on/turn off|fill/empty out|add/subtract|show/hide|break/repair|increase/decrease|praise/criticise",
  "comprar/vender|empezar/terminar|reír/llorar|dar/recibir|ganar/perder|recordar/olvidar|preguntar/responder|empujar/tirar|llegar/partir|subir/bajar|entrar/salir|construir/destruir|amar/odiar|dormirse/despertarse|sentarse/levantarse|aceptar/rechazar|ahorrar/gastar|permitir/prohibir|susurrar/gritar|encender/apagar|llenar/vaciar|sumar/restar|mostrar/esconder|romper/reparar|aumentar/disminuir|elogiar/criticar",
  "kaufen/verkaufen|anfangen/aufhören|lachen/weinen|geben/nehmen|gewinnen/verlieren|sich erinnern/vergessen|fragen/antworten|drücken/ziehen|ankommen/abfahren|steigen/fallen|hineingehen/hinausgehen|bauen/zerstören|lieben/hassen|einschlafen/aufwachen|sich hinsetzen/aufstehen|annehmen/ablehnen|sparen/ausgeben|erlauben/verbieten|flüstern/schreien|einschalten/ausschalten|füllen/leeren|addieren/subtrahieren|zeigen/verstecken|zerbrechen/reparieren|vergrößern/verkleinern|loben/kritisieren",
  "acheter/vendre|commencer/finir|rire/pleurer|donner/recevoir|gagner/perdre|se souvenir/oublier|demander/répondre|pousser/tirer|arriver/partir|monter/descendre|entrer/sortir|construire/détruire|aimer/détester|s’endormir/se réveiller|s’asseoir/se lever|accepter/refuser|économiser/dépenser|permettre/interdire|chuchoter/crier|allumer/éteindre|remplir/vider|additionner/soustraire|montrer/cacher|casser/réparer|augmenter/diminuer|féliciter/critiquer",
  "comprar/vender|começar/acabar|rir/chorar|dar/receber|ganhar/perder|lembrar/esquecer|perguntar/responder|empurrar/puxar|chegar/partir|subir/descer|entrar/sair|construir/destruir|amar/odiar|adormecer/acordar|sentar-se/levantar-se|aceitar/recusar|poupar/gastar|permitir/proibir|sussurrar/gritar|acender/apagar|encher/esvaziar|somar/subtrair|mostrar/esconder|estragar/reparar|aumentar/diminuir|elogiar/criticar",
);
const nouns = pairs(
  "day/night|summer/winter|north/south|east/west|beginning/end|friend/enemy|victory/defeat|success/failure|truth/lie|joy/sadness|advantage/disadvantage|entrance/exit|sunrise/sunset|city/countryside|minimum/maximum",
  "día/noche|verano/invierno|norte/sur|este/oeste|principio/final|amigo/enemigo|victoria/derrota|éxito/fracaso|verdad/mentira|alegría/tristeza|ventaja/desventaja|entrada/salida|amanecer/atardecer|ciudad/campo|mínimo/máximo",
  "Tag/Nacht|Sommer/Winter|Norden/Süden|Osten/Westen|Anfang/Ende|Freund/Feind|Sieg/Niederlage|Erfolg/Misserfolg|Wahrheit/Lüge|Freude/Traurigkeit|Vorteil/Nachteil|Eingang/Ausgang|Sonnenaufgang/Sonnenuntergang|Stadt/Land|Minimum/Maximum",
  "jour/nuit|été/hiver|nord/sud|est/ouest|début/fin|ami/ennemi|victoire/défaite|succès/échec|vérité/mensonge|joie/tristesse|avantage/inconvénient|entrée/sortie|lever du soleil/coucher du soleil|ville/campagne|minimum/maximum",
  "dia/noite|verão/inverno|norte/sul|este/oeste|princípio/fim|amigo/inimigo|vitória/derrota|sucesso/fracasso|verdade/mentira|alegria/tristeza|vantagem/desvantagem|entrada/saída|nascer do sol/pôr do sol|cidade/campo|mínimo/máximo",
);
const adverbs = pairs(
  "left/right|up/down|inside/outside|before/after|always/never|everything/nothing|more/less|with/without|yesterday/tomorrow|in front/behind",
  "izquierda/derecha|arriba/abajo|dentro/fuera|antes/después|siempre/nunca|todo/nada|más/menos|con/sin|ayer/mañana|delante/detrás",
  "links/rechts|oben/unten|drinnen/draußen|vorher/nachher|immer/nie|alles/nichts|mehr/weniger|mit/ohne|gestern/morgen|vorne/hinten",
  "gauche/droite|en haut/en bas|dedans/dehors|avant/après|toujours/jamais|tout/rien|plus/moins|avec/sans|hier/demain|devant/derrière",
  "esquerda/direita|em cima/em baixo|dentro/fora|antes/depois|sempre/nunca|tudo/nada|mais/menos|com/sem|ontem/amanhã|à frente/atrás",
);
export const callOpposites = locales.map((_, j) => [
  [...opposites[j], ...moreAdjectives[j]], verbs[j], nouns[j], adverbs[j],
]);
// As relatedOpposites, for the longer lists: pairs whose words could also
// answer each other. Positions count within each kind of word.
export const relatedPairs = [
  [
    ...relatedOpposites,
    [17, 27, 31], // rich, cheap, generous
    [22, 28, 30, 32], // strong, healthy, brave, hard-working
    [14, 21, 32], // hard, easy, hard-working
    [13, 25, 38], // loud, safe, calm
    [10, 29, 39], // clean, beautiful, tidy
    [18, 29, 37, 38], // happy, beautiful, interesting, calm
    [35, 36], // guilty, true
    [26, 31], // polite, generous
    [8, 42], // early, first
    [9, 42], // old, first
  ],
  [
    [0, 3, 4, 16], // buy, give, win, save
    [1, 8, 19], // start, arrive, turn on
    [2, 18, 25], // laugh, whisper, praise
    [8, 9, 10], // arrive, rise, go in
    [9, 21, 24], // rise, add, increase
    [11, 23], // build, break
    [12, 15, 17, 25], // love, accept, allow, praise
    [13, 14, 9], // fall asleep, sit down, rise
    [3, 15], // give, accept
    [20, 24], // fill, increase
  ],
  [
    [0, 12], // day, sunrise
    [2, 3], // north, east
    [6, 7, 10], // victory, success, advantage
    [4, 11, 12], // beginning, entrance, sunrise
  ],
  [
    [3, 8, 9], // before, yesterday, in front
    [4, 5], // always, everything
    [5, 6, 7], // everything, more, with
  ],
];

const ordinals = [
  "first second third fourth fifth sixth seventh",
  "primera segunda tercera cuarta quinta sexta séptima",
  "erste zweite dritte vierte fünfte sechste siebte",
  "premier deuxième troisième quatrième cinquième sixième septième",
  "primeira segunda terceira quarta quinta sexta sétima",
].map((s) => s.split(" "));

// Open questions for Curious Minds: {a} topic, {b} place, {n} how many ideas.
const ideas = [
  [
    "Imagine an exhibition about {a} {b}. Suggest {n} things visitors could do.",
    "Imagine una exposición sobre {a} {b}. Proponga {n} actividades para los visitantes.",
    "Stellen Sie sich {b} eine Ausstellung zum Thema „{a}“ vor. Nennen Sie {n} Aktivitäten für die Besucher.",
    "Imaginez une exposition sur les {a} {b}. Proposez {n} activités pour les visiteurs.",
    "Imagine uma exposição sobre {a} {b}. Sugira {n} atividades para os visitantes.",
  ],
  [
    "Imagine a children’s book about {a}. Suggest {n} titles.",
    "Imagine un libro infantil sobre {a}. Proponga {n} títulos.",
    "Stellen Sie sich ein Kinderbuch zum Thema „{a}“ vor. Nennen Sie {n} mögliche Titel.",
    "Imaginez un livre pour enfants sur les {a}. Proposez {n} titres.",
    "Imagine um livro infantil sobre {a}. Sugira {n} títulos.",
  ],
  [
    "Imagine a party with {a} as its theme. Suggest {n} decorations.",
    "Imagine una fiesta temática sobre {a}. Proponga {n} adornos.",
    "Stellen Sie sich ein Fest zum Thema „{a}“ vor. Nennen Sie {n} passende Dekorationen.",
    "Imaginez une fête sur le thème des {a}. Proposez {n} décorations.",
    "Imagine uma festa temática sobre {a}. Sugira {n} decorações.",
  ],
  [
    "Imagine a set of postcards about {a}. Describe {n} pictures.",
    "Imagine una colección de postales sobre {a}. Describa {n} imágenes.",
    "Stellen Sie sich eine Postkartenserie zum Thema „{a}“ vor. Beschreiben Sie {n} Bilder.",
    "Imaginez une série de cartes postales sur les {a}. Décrivez {n} images.",
    "Imagine uma coleção de postais sobre {a}. Descreva {n} imagens.",
  ],
  [
    "Think about {a}. Say {n} words that come to mind.",
    "Piense en {a}. Diga {n} palabras que le vengan a la mente.",
    "Denken Sie an das Thema „{a}“. Nennen Sie {n} Wörter, die Ihnen dazu einfallen.",
    "Pensez aux {a}. Dites {n} mots qui vous viennent à l’esprit.",
    "Pense em {a}. Diga {n} palavras que lhe venham à mente.",
  ],
  [
    "Imagine a painting of {a}. Name {n} colours you would use.",
    "Imagine un cuadro con {a}. Diga {n} colores que usaría.",
    "Stellen Sie sich ein Gemälde zum Thema „{a}“ vor. Nennen Sie {n} Farben, die Sie verwenden würden.",
    "Imaginez un tableau avec des {a}. Citez {n} couleurs que vous utiliseriez.",
    "Imagine um quadro com {a}. Diga {n} cores que usaria.",
  ],
  [
    "Imagine a shop where everything is decorated with {a}. Name {n} things it sells.",
    "Imagine una tienda donde todo está decorado con {a}. Diga {n} cosas que vende.",
    "Stellen Sie sich einen Laden vor, in dem sich alles um das Thema „{a}“ dreht. Nennen Sie {n} Dinge, die es dort gibt.",
    "Imaginez une boutique où tout est décoré avec des {a}. Citez {n} objets en vente.",
    "Imagine uma loja onde tudo está decorado com {a}. Diga {n} coisas que vende.",
  ],
  [
    "Imagine a world without {a}. Name {n} things that would be different.",
    "Imagine un mundo sin {a}. Diga {n} cosas que serían diferentes.",
    "Stellen Sie sich eine Welt ohne {a} vor. Nennen Sie {n} Dinge, die anders wären.",
    "Imaginez un monde sans {a}. Citez {n} choses qui seraient différentes.",
    "Imagine um mundo sem {a}. Diga {n} coisas que seriam diferentes.",
  ],
  [
    "Imagine a photo competition about {a}. Suggest {n} ideas for photos.",
    "Imagine un concurso de fotos sobre {a}. Proponga {n} ideas para las fotos.",
    "Stellen Sie sich einen Fotowettbewerb zum Thema „{a}“ vor. Nennen Sie {n} Ideen für Fotos.",
    "Imaginez un concours de photos sur les {a}. Proposez {n} idées de photos.",
    "Imagine um concurso de fotografia sobre {a}. Sugira {n} ideias para as fotos.",
  ],
  [
    "Imagine a radio programme about {a}. Suggest {n} questions for the guest.",
    "Imagine un programa de radio sobre {a}. Proponga {n} preguntas para el invitado.",
    "Stellen Sie sich eine Radiosendung zum Thema „{a}“ vor. Nennen Sie {n} Fragen an den Gast.",
    "Imaginez une émission de radio sur les {a}. Proposez {n} questions pour l’invité.",
    "Imagine um programa de rádio sobre {a}. Sugira {n} perguntas para o convidado.",
  ],
];

export function spokenItem(k, l, lang, seed) {
  const j = locales.indexOf(lang),
    r = random("call/" + k + "/" + l + "/" + seed),
    t = (...values) => values[j];
  if (j < 0 || ![1, 2, 3, 4, 5].includes(l)) throw Error("unsupported call item");
  const pick = (a) => a[r(a.length)],
    between = (low, high) => low + r(high - low + 1),
    list = (a) => a.join(", ");
  const say = (prompt, key, identity = prompt) => ({ prompt, key, identity });
  const phrase = (prompt, answer, reject, identity) =>
    say(prompt, { primary: answer, accept: [answer], reject }, identity);
  const words = (n) => distinct(lex[j].flat(), n, r, soundAlike[j]);
  const wordsAre = t("Here are the words: ", "Estas son las palabras: ", "Hier sind die Wörter: ", "Voici les mots : ", "Aqui estão as palavras: ");
  const quoted = (w) => t("“" + w + "”", "«" + w + "»", "„" + w + "“", "« " + w + " »", "«" + w + "»");

  if (k === "immediate_story_recall") {
    const [a, b, c] = distinct(names, 3, r, nameAlike),
      [x, y] = shuffled(subjects[j], r).slice(0, 2),
      p = pick(places[j]),
      d = pick(days[j]);
    // Each scene: verb, the rest of the sentence, the question about it. The
    // place is added below, except in German, where it follows the verb.
    const scenes = t(
      [
        ["draws", x, "What does " + a + " draw?"],
        ["photographs", x, "What does " + a + " photograph?"],
        ["finds", "a book about " + x, "What is the book about?"],
        ["tells", "a story about " + x, "What is the story about?"],
        ["sees", "a poster showing " + x, "What is on the poster?"],
      ],
      [
        ["dibuja", x, "¿Qué dibuja " + a + "?"],
        ["fotografía", x, "¿Qué fotografía " + a + "?"],
        ["encuentra", "un libro sobre " + x, "¿De qué trata el libro?"],
        ["cuenta", "un cuento sobre " + x, "¿De qué trata el cuento?"],
        ["ve", "un cartel con " + x, "¿Qué aparece en el cartel?"],
      ],
      [
        ["zeichnet", p + " " + x, "Was zeichnet " + a + "?"],
        ["fotografiert", p + " " + x, "Was fotografiert " + a + "?"],
        ["findet", p + " ein Buch über " + x, "Wovon handelt das Buch?"],
        ["erzählt", p + " eine Geschichte über " + x, "Wovon handelt die Geschichte?"],
        ["sieht", p + " ein Plakat zum Thema „" + x + "“", "Was ist das Thema des Plakats?"],
      ],
      [
        ["dessine", "des " + x, "Que dessine " + a + " ?"],
        ["photographie", "des " + x, "Que photographie " + a + " ?"],
        ["trouve", "un livre sur les " + x, "Quel est le sujet du livre ?"],
        ["raconte", "une histoire sur les " + x, "Quel est le sujet de l’histoire ?"],
        ["voit", "une affiche sur les " + x, "Quel est le sujet de l’affiche ?"],
      ],
      [
        ["desenha", x, "O que desenha " + a + "?"],
        ["fotografa", x, "O que fotografa " + a + "?"],
        ["encontra", "um livro sobre " + x, "Qual é o tema do livro?"],
        ["conta", "uma história sobre " + x, "Qual é o tema da história?"],
        ["vê", "um cartaz com " + x, "O que aparece no cartaz?"],
      ],
    );
    const [verb, rest, first] = pick(scenes);
    // The place comes first, so "a story about boats" is not "boats at the zoo".
    const cap = (v) => v[0].toUpperCase() + v.slice(1);
    const act = a + " " + verb + " " + rest + ".";
    const plain = j === 2 ? act : cap(p) + ", " + act;
    const dated = t(
      "On " + d + " " + p + ", " + act,
      "El " + d + ", " + p + ", " + act,
      "Am " + d + " " + verb + " " + a + " " + rest + ".",
      cap(d) + ", " + p + ", " + act,
      (["sábado", "domingo"].includes(d) ? "No " : "Na ") + d + ", " + p + ", " + act,
    );
    const second = t(
      b + " chooses a picture of " + y + " for a postcard.",
      b + " elige una imagen de " + y + " para una postal.",
      b + " wählt für eine Postkarte ein Bild zum Thema „" + y + "“.",
      b + " choisit une image " + (/^[aeiouéè]/.test(y) ? "d’" : "de ") + y + " pour une carte postale.",
      b + " escolhe uma imagem de " + y + " para um postal.",
    );
    const third = t(
      c + " collects the finished cards.",
      c + " recoge las postales terminadas.",
      c + " holt die fertigen Karten ab.",
      c + " récupère les cartes terminées.",
      c + " recolhe os postais prontos.",
    );
    const asks = [
      [first, x],
      [t("Where is " + a + "?", "¿Dónde está " + a + "?", "Wo ist " + a + "?", "Où est " + a + " ?", "Onde está " + a + "?"), p],
      [t("On which day?", "¿Qué día?", "An welchem Tag?", "Quel jour ?", "Em que dia?"), d],
      [t("Who chooses the picture for a postcard?", "¿Quién elige la imagen para una postal?", "Wer wählt das Bild für die Postkarte?", "Qui choisit l’image pour une carte postale ?", "Quem escolhe a imagem para o postal?"), b],
      [t("Who collects the cards?", "¿Quién recoge las postales?", "Wer holt die Karten ab?", "Qui récupère les cartes ?", "Quem recolhe os postais?"), c],
    ];
    const chosen = [[0], [0, 1], [0, 2], [0, 3], [1, 2, 4]][l - 1];
    return say(
      (l >= 3 ? dated : plain) + (l >= 4 ? " " + second : "") + (l === 5 ? " " + third : ""),
      { details: chosen.map((q, i) => ({ id: "detail_" + (i + 1), question: asks[q][0], variants: [asks[q][1]] })) },
    );
  }

  if (k === "reverse_digits") {
    let seq;
    // "seven, eight, nine" is a count, not a memory task.
    do seq = shuffled([0, 1, 2, 3, 4, 5, 6, 7, 8, 9], r).slice(0, l + 2);
    while (seq.slice(1).every((v, i) => v - seq[i] === seq[1] - seq[0]));
    return say(
      t("Repeat these digits backwards: ", "Repita estas cifras al revés: ", "Bitte nennen Sie diese Ziffern rückwärts: ", "Répétez ces chiffres à l’envers : ", "Repita estes algarismos ao contrário: ") +
        list(seq.map((v) => digits[j][v])) + ".",
      { sequence: [...seq].reverse().map(String) },
    );
  }

  if (k === "word_order") {
    const a = words(l + 2), i = r(a.length), o = ordinals[j][i];
    return phrase(
      wordsAre + list(a) + ". " +
        t("What was the " + o + " word?", "¿Cuál era la " + o + " palabra?", "Wie lautete das " + o + " Wort?", "Quel était le " + o + " mot ?", "Qual era a " + o + " palavra?"),
      a[i], a.filter((x) => x !== a[i]),
    );
  }

  if (k === "instruction_follow") {
    const a = words(l + 2), i = r(a.length), before = i === 0, near = quoted(a[before ? 1 : i - 1]);
    return phrase(
      wordsAre + list(a) + ". " +
        t("Say only the word just ", "Diga solo la palabra que va justo ", "Nennen Sie nur das Wort direkt ", "Dites seulement le mot qui vient juste ", "Diga apenas a palavra que vem logo ") +
        (before ? t("before ", "antes de ", "vor ", "avant ", "antes de ") : t("after ", "después de ", "nach ", "après ", "a seguir a ")) +
        near + ".",
      a[i], a.filter((x) => x !== a[i]),
    );
  }

  if (k === "target_count") {
    const [target, ...others] = words(5 + l * 2), n = between(2, l + 3);
    // Never start on the counted word, so the list is clearly a new sentence.
    const [head, ...tail] = others,
      seq = [head, ...shuffled([...Array(n).fill(target), ...tail], r)];
    return say(
      t(
        "Count how often you hear the word " + quoted(target) + ". Here's the list: ",
        "Cuente cuántas veces oye la palabra " + quoted(target) + ". Esta es la lista: ",
        "Zählen Sie, wie oft Sie das Wort " + quoted(target) + " hören. Hier ist die Liste: ",
        "Comptez combien de fois vous entendez le mot " + quoted(target) + ". Voici la liste : ",
        "Conte quantas vezes ouve a palavra " + quoted(target) + ". Aqui está a lista: ",
      ) + list(seq) + ".",
      { count: n },
    );
  }

  if (k === "odd_one_out") {
    const [group, other] = shuffled(lex[j], r),
      rest = distinct(group, Math.min(l + 2, 6), r, soundAlike[j]),
      answer = pick(other.filter((w) => !rest.some((x) => clash(soundAlike[j], w, x)))),
      seq = shuffled([...rest, answer], r);
    return phrase(
      t("Which word doesn't belong? ", "¿Qué palabra no encaja con las demás? ", "Welches Wort passt nicht zu den anderen? ", "Quel est l’intrus ? ", "Qual é a palavra intrusa? ") + list(seq) + ".",
      answer, rest, list([...seq].sort()),
    );
  }

  if (k === "opposites") {
    // Sweet and sour are a clear pair in English and German only. In the other
    // languages "sweet" is first the opposite of bitter, salty or rough.
    const unclear = (type, pair) => [1, 3, 4].includes(j) && type === 0 && pair === 24;
    const lists = callOpposites[j];
    let i, type;
    do {
      i = r(lists.flat().length);
      for (type = 0; i >= lists[type].length; type++) i -= lists[type].length;
    } while (unclear(type, i >> 1));
    const pool = lists[type], answer = pool[i ^ 1], target = pool[i], pair = i >> 1;
    const allowed = Array.from({ length: pool.length / 2 }, (_, n) => n).filter(
      (n) => n !== pair && !relatedPairs[type].some((g) => g.includes(n) && g.includes(pair)),
    );
    const other = shuffled(allowed, r).slice(0, l).map((n) => pool[n * 2 + r(2)]);
    const options = shuffled([...other, answer], r), last = options.at(-1);
    const or = t(" or ", /^h?o/i.test(last) ? " u " : " o ", " oder ", " ou ", " ou ");
    const choices = list(options.slice(0, -1)) + or + last;
    return phrase(
      t(
        "Which word means the opposite of " + quoted(target) + ": " + choices + "?",
        "¿Qué palabra significa lo contrario de " + quoted(target) + ": " + choices + "?",
        "Welches Wort ist das Gegenteil von " + quoted(target) + ": " + choices + "?",
        "Quel est le contraire du mot " + quoted(target) + " : " + choices + " ?",
        "Qual é o contrário de " + quoted(target) + ": " + choices + "?",
      ),
      answer, other, target,
    );
  }

  if (k === "number_sequence") {
    // At most six numbers are read out and no answer goes above 100.
    let start, step, change = 0, shown = 5;
    if (l === 1) { shown = 4; start = between(1, 40); step = pick([2, 3, 4, 5, 10]); }
    else if (l === 2) { start = between(1, 40); step = between(3, 9); }
    else if (l === 3 && r(2)) { start = between(75, 99); step = -between(4, 12); }
    else if (l === 3) { start = between(5, 30); step = between(6, 12); }
    else if (l === 4) { start = between(1, 30); step = between(1, 5); change = between(1, 2); }
    else { shown = 6; start = between(1, 19); step = between(1, 6); change = between(1, 3); }
    const seq = Array.from({ length: shown + 1 }, (_, i) => start + i * step + (change * i * (i - 1)) / 2);
    const number = seq.pop();
    return say(
      t("What number comes next? ", "¿Qué número sigue? ", "Welche Zahl kommt als Nächstes? ", "Quel nombre vient ensuite ? ", "Que número vem a seguir? ") + list(seq) + ".",
      { number },
    );
  }

  if (k === "remaining_items") {
    // Totals and amounts both grow with the level.
    const [low, high, least, twice] = [[10, 24, 2], [21, 40, 6], [25, 40, 4, 1], [41, 70, 9, 1], [71, 100, 15, 1]][l - 1];
    const start = between(low, high),
      most = twice ? Math.floor((start - 2) / 2) : start - 2,
      sub = between(least, most),
      more = twice ? between(least, most) : 0;
    return say(
      t(
        "There are " + start + " tickets. You sell " + sub + (more ? ", and later another " + more : "") + ". How many are left?",
        "Hay " + start + " entradas. Se venden " + sub + (more ? " y después otras " + more : "") + ". ¿Cuántas quedan?",
        "Es gibt " + start + " Karten. Sie verkaufen " + sub + (more ? " und später noch " + more : "") + ". Wie viele bleiben übrig?",
        "Il y a " + start + " billets. Vous en vendez " + sub + (more ? ", puis encore " + more : "") + ". Combien en reste-t-il ?",
        "Há " + start + " bilhetes. São vendidos " + sub + (more ? " e depois mais " + more : "") + ". Quantos sobram?",
      ),
      { number: start - sub - more },
    );
  }

  if (k === "spoken_riddles") {
    // At most four clues. Levels 1-3 give them in order, 4 and 5 mix them.
    const count = [2, 3, 4, 3, 4][l - 1],
      a = distinct(names, count + 1, r, nameAlike),
      i = between(1, count - 1);
    const clues = a.slice(1).map((v, z) =>
      t(a[z] + " is just ahead of " + v, a[z] + " está justo delante de " + v, a[z] + " steht direkt vor " + v, a[z] + " est juste devant " + v, a[z] + " está mesmo à frente de " + v),
    );
    let order = clues;
    if (l > 3) do order = shuffled(clues, r); while (order.every((v, z) => v === clues[z]));
    return phrase(
      t("Some people are in a queue. ", "Varias personas hacen fila. ", "Mehrere Personen stehen in einer Schlange. ", "Plusieurs personnes font la queue. ", "Várias pessoas estão numa fila. ") +
        order.join(". ") + ". " +
        t("Who is between " + a[i - 1] + " and " + a[i + 1] + "?", "¿Quién está entre " + a[i - 1] + " y " + a[i + 1] + "?", "Wer steht zwischen " + a[i - 1] + " und " + a[i + 1] + "?", "Qui est entre " + a[i - 1] + " et " + a[i + 1] + " ?", "Quem está entre " + a[i - 1] + " e " + a[i + 1] + "?"),
      a[i], a.filter((x) => x !== a[i]), list(a),
    );
  }

  if (k === "curious_minds") {
    const a = pick(subjects[j]), b = pick(places[j]), n = l + 1;
    // The place only decorates the first idea, so it is not part of the identity.
    const idea = r(ideas.length);
    return say(
      ideas[idea][j].replace("{a}", a).replace("{b}", b).replace("{n}", String(n)),
      { participation: true }, idea + "/" + a,
    );
  }
  throw Error("unsupported call item");
}

// Estimates until real calls are timed: slow reading at two words a second,
// then time for each question to think, answer and hear feedback.
const wordsPerSecond = 2,
  secondsPerQuestion = 20,
  secondsPerIdea = 45;
export function spokenSeconds({ prompt, key: a }) {
  const questions = a.details?.map((d) => d.question) ?? [];
  const count = [prompt, ...questions].join(" ").split(/\s+/).length;
  return count / wordsPerSecond +
    (a.participation ? secondsPerIdea : secondsPerQuestion * Math.max(1, questions.length));
}

// A short, one-way mark for an exercise, so no wording or answer is stored.
const markLength = 6;
const mark = (k, locale, identity) =>
  createHash("sha256").update(k + "/" + locale + "/" + identity).digest("base64url").slice(0, markLength);
const marks = (text = "") => text.match(new RegExp(".{" + markLength + "}", "g")) ?? [];

// Enough different items to fill the game's minutes, leaving out anything the
// person has already heard. There can be fewer, or none, once a game runs out.
// The session ID seeds them, so a retry repeats the same exercises.
export function spokenItems(k, level, locale, session, heard = "") {
  const items = [], seen = new Set(marks(heard));
  let used = 0;
  for (let i = 0; i < 5000; i++) {
    const item = spokenItem(k, level, locale, session + "/" + i);
    const id = mark(k, locale, item.identity);
    if (seen.has(id)) continue;
    const seconds = spokenSeconds(item);
    // Stop at whichever count lands nearest to the promised minutes.
    if (items.length && used + seconds / 2 > voiceMinutes[k] * 60) return items;
    seen.add(id);
    items.push(item);
    used += seconds;
  }
  return items;
}

// True when at least three quarters of a game has been heard, from a sample.
const nearlyDone = (k, level, locale, session, heard = "") => {
  const seen = new Set(marks(heard));
  let old = 0;
  for (let i = 0; seen.size && i < 100; i++)
    old += Number(seen.has(mark(k, locale, spokenItem(k, level, locale, session + "/sample/" + i).identity)));
  return old >= 75;
};

// Marks kept per game: about seven months of daily calls. The oldest go first.
const keep = 1500;
// Chooses the exercises for a call and updates the person's record of what they
// have heard. The record is { session, picked, games }: picked holds this
// session's marks and joins games when the next session starts. A retry has the
// same session, so it gets the same exercises. If nobody answered the last
// session, those exercises were never heard and can be used again.
export function spokenSession(p, session, heard, unanswered = false, maxItems = Infinity) {
  const locale = locales.find((l) => l.startsWith(p.language + "-"));
  const chosen = p.games.filter((g) => voiceKeys.includes(g));
  let games = heard?.games ?? {};
  if (heard && heard.session !== session && !unanswered) {
    games = { ...games };
    for (const [g, ids] of Object.entries(heard.picked))
      games[g] = ((games[g] ?? "") + ids).slice(-keep * markLength);
  }
  const groups = chosen.map(game => ({ game, items: spokenItems(game, p.voiceLevel, locale, session, games[game]) }));
  const count = groups.reduce((total, group) => total + group.items.length, 0);
  if (count > maxItems) {
    // Take one item per game per round so the relay limit still leaves room for each game.
    let remaining = maxItems;
    for (let round = 0; remaining > 0; round++) {
      for (const group of groups) {
        if (group.items.length <= round) continue;
        group.count = round + 1;
        if (--remaining === 0) break;
      }
    }
    for (const group of groups) group.items = group.items.slice(0, group.count ?? 0);
  }
  const picked = {}, ready = [], short = [], low = [], exercises = [], selected = [];
  for (const { game: g, items } of groups) {
    const seconds = items.reduce((sum, item) => sum + spokenSeconds(item), 0);
    if (seconds < voiceMinutes[g] * 60 - 45) short.push(g);
    else if (nearlyDone(g, p.voiceLevel, locale, session, games[g])) low.push(g);
    if (!items.length) continue;
    ready.push(g);
    picked[g] = items.map((item) => mark(g, locale, item.identity)).join("");
    selected.push(...items.map(({ prompt, key }, index) => ({ id: `${g}:${index + 1}`, activity: g, prompt, key })));
    exercises.push(...items.map(({ prompt, key: a }) => ({
      say: prompt,
      ...(a.details
        ? { ask: a.details.map((d) => ({ question: d.question, answer: d.variants[0] })) }
        : { answer: a.participation ? "participation" : (a.primary ?? a.number ?? a.count ?? a.sequence.join(" ")) }),
    })));
  }
  return {
    // The value of the agent's voice_exercises variable.
    exercises: exercises.length ? JSON.stringify(exercises) : "none",
    items: selected,
    ready, // games that still have exercises
    short, // games without enough new exercises to fill their minutes
    low, // games that will run out soon
    heard: { session, picked, games },
  };
}
