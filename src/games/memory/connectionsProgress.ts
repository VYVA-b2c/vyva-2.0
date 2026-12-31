import type { LanguageCode } from "@/i18n/languages";
import { getRecommendedLevelForGame } from "./progressionEngine";
import type { GameResult } from "./types";
import { earnedStages, recallRows } from "./wordRecallProgress";

export const connectionsVersion = "connections_streak_v1";
const fields = [
  [],
  [1, 1, 1],
  [1, 1, 2, 2],
  [1, 2, 1, 2, 1],
  [1, 2, 2, 1, 1, 2],
  [1, 2, 3, 1, 2, 3, 3],
];
const sizes = [0, 3, 3, 4, 5, 5];

export function connectionsProgress(owner: string, rows: GameResult[]) {
  const history = recallRows(owner, rows, "association_memory");
  const legacy = history.filter(
    (r) => r.metadata?.roundVersion !== connectionsVersion,
  );
  // Match the five existing levelShape bands, preserving the old 80% unlock boundary.
  const old = getRecommendedLevelForGame(legacy, "association_memory");
  const first = 1 + [3, 6, 11, 16].filter((n) => old >= n).length;
  const progress = earnedStages(
    [...history].reverse(),
    { first, last: 5, rounds: 3 },
    (r) => {
      const stage = r.level,
        m = r.metadata;
      if (
        m?.roundVersion !== connectionsVersion ||
        stage > 5 ||
        m.questionCount !== fields[stage].length ||
        m.associationCount !== sizes[stage]
      )
        return { stage: 1, floor: 1, passed: null };
      return {
        stage,
        floor: stage,
        passed:
          r.accuracy === 100 &&
          r.mistakes === 0 &&
          m.correctCount === m.questionCount,
      };
    },
  );
  return { ...progress, history };
}

function shuffle<T>(values: T[]) {
  const a = [...values];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}
export function createPlans(
  level: number,
  lang: LanguageCode,
  recent: string[],
) {
  const { places, items, prompts } = content[lang];
  const names =
    "Ana|Bruno|Clara|David|Elena|Felix|Gloria|Hugo|Inés|Julia|Leo|Marta".split(
      "|",
    );
  const times = Array.from(
    { length: 12 },
    (_, i) => String(i + 8).padStart(2, "0") + ":00",
  );
  const columns = [names, places, items, times]
    .slice(0, level === 1 ? 2 : level < 5 ? 3 : 4)
    .map(shuffle);
  let people: string[][] = [],
    signature = "";
  // Rotate two columns independently so even a deterministic random source has fresh boards.
  for (let offset = 0; offset <= 48; offset++) {
    people = Array.from({ length: sizes[level] }, (_, i) =>
      columns.map(
        (col, j) =>
          col[
            (i + (j === 0 ? offset : j === 1 ? Math.floor(offset / 12) : 0)) %
              col.length
          ],
      ),
    );
    signature = people
      .map((row) => row.join("~"))
      .sort()
      .join(";");
    if (!recent.includes(signature)) break;
  }
  const order = shuffle(people);
  const used = new Set<string>();
  const questions = shuffle(fields[level]).map((field, i) => {
    const who = order[i % order.length];
    while (used.has(who[0] + field)) field = (field % (who.length - 1)) + 1;
    used.add(who[0] + field);
    const inverse = i % 2 === 1,
      col = inverse ? 0 : field;
    return {
      prompt: prompts[2 * (field - 1) + Number(inverse)].replace("#", who[0]),
      hint: inverse ? who[field] : "",
      correct: who[col],
      choices: shuffle(people.map((row) => row[col])),
    };
  });
  const numbers = shuffle(Array.from({ length: 20 }, (_, i) => i + 1)).slice(
    0,
    [0, 0, 3, 4, 4, 5][level],
  );
  if (numbers.every((n, i) => !i || numbers[i - 1] < n)) numbers.reverse();
  return { level, people, signature, questions, numbers };
}

export const content = {
  es: {
    title: "Conexiones",
    level: "Nivel",
    streak: "Racha",
    remaining: [
      "Faltan 3 rondas perfectas",
      "Faltan 2 rondas perfectas",
      "Falta 1 ronda perfecta",
    ],
    feedback: [
      "¡Buen comienzo!",
      "¡Una más!",
      "¡Nivel superado!",
      "¡Reto completado!",
      "Racha a cero. Conservas tu nivel.",
    ],
    again: "Volver a jugar",
    back: "Volver",
    prompts: [
      "¿Adónde va #?",
      "¿Quién va a este lugar?",
      "¿Qué lleva #?",
      "¿Quién lleva este objeto?",
      "¿A qué hora sale #?",
      "¿Quién sale a esta hora?",
    ],
    places: [
      "Panadería",
      "Museo",
      "Estación",
      "Mercado",
      "Parque",
      "Playa",
      "Cine",
      "Piscina",
      "Teatro",
      "Jardín",
      "Escuela",
      "Estadio",
    ],
    items: [
      "Un mapa",
      "Una cámara",
      "Un libro",
      "Un balón",
      "Una mochila",
      "Un sombrero",
      "Una bufanda",
      "Una revista",
      "Una botella",
      "Un paraguas",
      "Una guitarra",
      "Una cesta",
    ],
  },
  en: {
    title: "Connections",
    level: "Level",
    streak: "Streak",
    remaining: [
      "3 perfect rounds to go",
      "2 perfect rounds to go",
      "1 perfect round to go",
    ],
    feedback: [
      "Great start!",
      "One more!",
      "Level complete!",
      "Challenge complete!",
      "Streak reset. You keep your level.",
    ],
    again: "Play again",
    back: "Back",
    prompts: [
      "Where is # going?",
      "Who is going here?",
      "What is # bringing?",
      "Who is bringing this?",
      "What time does # leave?",
      "Who leaves at this time?",
    ],
    places: [
      "Bakery",
      "Museum",
      "Station",
      "Market",
      "Park",
      "Beach",
      "Cinema",
      "Pool",
      "Theatre",
      "Garden",
      "School",
      "Stadium",
    ],
    items: [
      "A map",
      "A camera",
      "A book",
      "A ball",
      "A backpack",
      "A hat",
      "A scarf",
      "A magazine",
      "A bottle",
      "An umbrella",
      "A guitar",
      "A basket",
    ],
  },
  fr: {
    title: "Connexions",
    level: "Niveau",
    streak: "Série",
    remaining: [
      "Encore 3 manches parfaites",
      "Encore 2 manches parfaites",
      "Encore 1 manche parfaite",
    ],
    feedback: [
      "Bon début !",
      "Encore une !",
      "Niveau réussi !",
      "Défi réussi !",
      "Série à zéro. Niveau conservé.",
    ],
    again: "Rejouer",
    back: "Retour",
    prompts: [
      "Où va # ?",
      "Qui va à cet endroit ?",
      "Que prend # ?",
      "Qui prend cet objet ?",
      "À quelle heure part # ?",
      "Qui part à cette heure ?",
    ],
    places: [
      "Boulangerie",
      "Musée",
      "Gare",
      "Marché",
      "Parc",
      "Plage",
      "Cinéma",
      "Piscine",
      "Théâtre",
      "Jardin",
      "École",
      "Stade",
    ],
    items: [
      "Un plan",
      "Un appareil photo",
      "Un livre",
      "Un ballon",
      "Un sac à dos",
      "Un chapeau",
      "Une écharpe",
      "Un magazine",
      "Une bouteille",
      "Un parapluie",
      "Une guitare",
      "Un panier",
    ],
  },
  de: {
    title: "Verbindungen",
    level: "Stufe",
    streak: "Serie",
    remaining: [
      "Noch 3 perfekte Runden",
      "Noch 2 perfekte Runden",
      "Noch 1 perfekte Runde",
    ],
    feedback: [
      "Guter Start!",
      "Noch eine!",
      "Stufe geschafft!",
      "Ziel erreicht!",
      "Serie zurückgesetzt. Deine Stufe bleibt.",
    ],
    again: "Nochmal spielen",
    back: "Zurück",
    prompts: [
      "Wohin geht #?",
      "Wer geht hierhin?",
      "Was bringt # mit?",
      "Wer bringt das mit?",
      "Wann geht # los?",
      "Wer geht um diese Zeit los?",
    ],
    places: [
      "Bäckerei",
      "Museum",
      "Bahnhof",
      "Markt",
      "Park",
      "Strand",
      "Kino",
      "Schwimmbad",
      "Theater",
      "Garten",
      "Schule",
      "Stadion",
    ],
    items: [
      "Eine Karte",
      "Eine Kamera",
      "Ein Buch",
      "Ein Ball",
      "Ein Rucksack",
      "Ein Hut",
      "Ein Schal",
      "Eine Zeitschrift",
      "Eine Flasche",
      "Ein Schirm",
      "Eine Gitarre",
      "Ein Korb",
    ],
  },
  it: {
    title: "Connessioni",
    level: "Livello",
    streak: "Serie",
    remaining: [
      "Mancano 3 round perfetti",
      "Mancano 2 round perfetti",
      "Manca 1 round perfetto",
    ],
    feedback: [
      "Ottimo inizio!",
      "Ancora uno!",
      "Livello superato!",
      "Sfida completata!",
      "Serie azzerata. Mantieni il livello.",
    ],
    again: "Gioca ancora",
    back: "Indietro",
    prompts: [
      "Dove va #?",
      "Chi va qui?",
      "Cosa porta #?",
      "Chi porta questo oggetto?",
      "A che ora parte #?",
      "Chi parte a quest’ora?",
    ],
    places: [
      "Panetteria",
      "Museo",
      "Stazione",
      "Mercato",
      "Parco",
      "Spiaggia",
      "Cinema",
      "Piscina",
      "Teatro",
      "Giardino",
      "Scuola",
      "Stadio",
    ],
    items: [
      "Una mappa",
      "Una macchina fotografica",
      "Un libro",
      "Un pallone",
      "Uno zaino",
      "Un cappello",
      "Una sciarpa",
      "Una rivista",
      "Una bottiglia",
      "Un ombrello",
      "Una chitarra",
      "Un cesto",
    ],
  },
  pt: {
    title: "Ligações",
    level: "Nível",
    streak: "Série",
    remaining: [
      "Faltam 3 rondas perfeitas",
      "Faltam 2 rondas perfeitas",
      "Falta 1 ronda perfeita",
    ],
    feedback: [
      "Bom começo!",
      "Só mais uma!",
      "Nível concluído!",
      "Desafio concluído!",
      "Série a zero. Mantém o nível.",
    ],
    again: "Jogar novamente",
    back: "Voltar",
    prompts: [
      "Para onde vai #?",
      "Quem vai a este lugar?",
      "O que leva #?",
      "Quem leva este objeto?",
      "A que horas sai #?",
      "Quem sai a esta hora?",
    ],
    places: [
      "Padaria",
      "Museu",
      "Estação",
      "Mercado",
      "Parque",
      "Praia",
      "Cinema",
      "Piscina",
      "Teatro",
      "Jardim",
      "Escola",
      "Estádio",
    ],
    items: [
      "Um mapa",
      "Uma câmara",
      "Um livro",
      "Uma bola",
      "Uma mochila",
      "Um chapéu",
      "Um cachecol",
      "Uma revista",
      "Uma garrafa",
      "Um guarda-chuva",
      "Uma guitarra",
      "Um cesto",
    ],
  },
};
