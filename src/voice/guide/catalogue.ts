import type { LanguageCode } from "@/i18n/languages";
import {
  BRAIN_COACH_MODULES,
  getBrainCoachActivity,
  getBrainCoachActivityPath,
  type BrainCoachTranslator,
} from "@/games/brainCoachCatalog";
import { thinkCopy, thinkKeys } from "../../../shared/thinkTouch";
import { apiFetch } from "@/lib/queryClient";
// Editorial draft 2026-12-31. Touch only. Do not import a Voice rationale.
const translations = {
  dual_task_walk: [
    "G",
    "Count while responding to cues to practise dividing attention.",
    "Cuenta y responde a señales para practicar la atención dividida.",
    "Comptez et réagissez aux signaux pour travailler l’attention partagée.",
    "Zähle und reagiere auf Signale, um geteilte Aufmerksamkeit zu üben.",
    "Conta e reagisci ai segnali per esercitare l’attenzione divisa.",
    "Conte e reaja aos sinais para praticar a atenção dividida.",
  ],
  listen_closely: [
    "H1 H2",
    "Listen for target sounds to practise selective attention.",
    "Escucha sonidos concretos para practicar la atención selectiva.",
    "Repérez certains sons pour exercer l’attention sélective.",
    "Achte auf bestimmte Töne und übe selektive Aufmerksamkeit.",
    "Individua certi suoni per esercitare l’attenzione selettiva.",
    "Identifique sons específicos para praticar a atenção seletiva.",
  ],
  number_trails: [
    "A1 A2 I",
    "Connect symbols in order to practise visual search and sequencing.",
    "Une símbolos en orden para practicar la búsqueda visual y la secuenciación.",
    "Reliez les symboles dans l’ordre pour exercer la recherche visuelle et le suivi d’une suite.",
    "Verbinde die Zeichen der Reihe nach und übe die visuelle Suche.",
    "Collega i simboli in ordine per esercitare la ricerca visiva e seguire una sequenza.",
    "Ligue símbolos por ordem para praticar a procura visual e seguir sequências.",
  ],
  sequence_memory: [
    "C",
    "Repeat a pattern in order to practise working memory.",
    "Repite un patrón en orden para ejercitar la memoria de trabajo.",
    "Reproduisez une suite dans l’ordre pour exercer la mémoire de travail.",
    "Wiederhole ein Muster in der richtigen Reihenfolge und übe dein Arbeitsgedächtnis.",
    "Ripeti uno schema in ordine per esercitare la memoria di lavoro.",
    "Repita uma sequência por ordem para exercitar a memória de trabalho.",
  ],
  breath_garden: [
    "L",
    "Follow a comfortable breathing rhythm for a quiet pause. Stop if uncomfortable.",
    "Respira a un ritmo cómodo para hacer una pausa tranquila. Para si te incomoda.",
    "Suivez un rythme respiratoire confortable pour une pause calme. Arrêtez en cas de gêne.",
    "Atme für eine Ruhepause in deinem Tempo. Höre bei Unwohlsein auf.",
    "Segui un ritmo comodo per una pausa tranquilla. Fermati se senti disagio.",
    "Respire a um ritmo confortável para uma pausa tranquila. Pare se sentir desconforto.",
  ],
  category_sort: [
    "I",
    "Sort cards as the rule changes to practise switching between rules.",
    "Clasifica tarjetas y practica cómo cambiar de regla.",
    "Triez les cartes pour vous exercer à changer de règle.",
    "Sortiere Karten und übe den Wechsel zwischen Regeln.",
    "Ordina le carte per esercitarti a cambiare regola.",
    "Organize cartões para praticar a mudança de regra.",
  ],
  face_name_match: [
    "E",
    "Match each face to a name to practise linking two memories.",
    "Une cada cara con su nombre para practicar la memoria asociativa.",
    "Associez chaque visage à un nom pour exercer la mémoire associative.",
    "Ordne Gesichtern Namen zu und übe das Verknüpfen von Informationen.",
    "Abbina nomi e volti per esercitare la memoria associativa.",
    "Associe nomes a rostos para exercitar a memória associativa.",
  ],
  memory_match: [
    "B",
    "Find matching pairs by remembering picture locations to practise visual memory.",
    "Encuentra parejas recordando posiciones para practicar la memoria visual.",
    "Retrouvez les paires en mémorisant les positions pour exercer la mémoire visuelle.",
    "Merke dir die Positionen der Paare und übe dein visuelles Gedächtnis.",
    "Trova le coppie ricordando le posizioni per esercitare la memoria visiva.",
    "Encontre pares recordando posições para exercitar a memória visual.",
  ],
  remember_later: [
    "F",
    "Remember an action when a cue appears later. This practises remembering intentions.",
    "Recuerda una acción cuando aparezca la señal para practicar la memoria de intenciones.",
    "Pensez à agir au signal pour exercer la mémoire des intentions.",
    "Denke beim späteren Signal an eine Handlung und übe, dir Vorhaben zu merken.",
    "Ricorda di agire al segnale per esercitare la memoria delle intenzioni.",
    "Lembre-se de agir ao sinal para praticar a memória de intenções.",
  ],
  word_recall: [
    "B D",
    "Study words and recognise them later to practise verbal memory.",
    "Estudia palabras y reconócelas después para practicar la memoria verbal.",
    "Étudiez des mots puis reconnaissez-les pour exercer la mémoire verbale.",
    "Präge dir Wörter ein und erkenne sie später wieder. Das übt dein Wortgedächtnis.",
    "Studia parole e riconoscile dopo per esercitare la memoria verbale.",
    "Estude palavras e reconheça-as depois para exercitar a memória verbal.",
  ],
  association_memory: [
    "E B",
    "Recall who goes where and with what to practise making associations.",
    "Recuerda quién va adónde y con qué para practicar asociaciones.",
    "Retrouvez qui va où et avec quoi pour exercer la mémoire associative.",
    "Merke dir, wer wohin geht und was mitnimmt. So übst du Verknüpfungen.",
    "Ricorda chi va dove e con cosa per esercitare le associazioni.",
    "Recorde quem vai aonde e com o quê para praticar associações.",
  ],
  story_recall: [
    "K1 K2",
    "Read or listen to a story and recall its details to practise comprehension and memory.",
    "Lee o escucha una historia y recuerda detalles para practicar la comprensión y la memoria.",
    "Lisez ou écoutez une histoire et retrouvez les détails pour exercer compréhension et mémoire.",
    "Lies oder höre eine Geschichte und erinnere dich an Details. Das übt Verständnis und Gedächtnis.",
    "Leggi o ascolta una storia e ricordane i dettagli per esercitare comprensione e memoria.",
    "Leia ou ouça uma história e recorde pormenores para praticar a compreensão e a memória.",
  ],
  number_memory: [
    "C",
    "Repeat digits in order to practise holding them briefly in mind.",
    "Repite cifras en orden para practicar la retención breve.",
    "Répétez les chiffres dans l’ordre pour exercer la mémoire à court terme.",
    "Wiederhole Ziffern der Reihe nach und übe das kurzfristige Behalten.",
    "Ripeti le cifre in ordine per esercitare la memoria a breve termine.",
    "Repita algarismos por ordem para praticar a memória de curto prazo.",
  ],
  spatial_navigator: [
    "P",
    "Recreate a route from memory to practise remembering locations.",
    "Recrea una ruta de memoria para practicar la memoria espacial.",
    "Reconstituez un trajet de mémoire pour exercer la mémoire spatiale.",
    "Bilde einen Weg aus dem Gedächtnis nach und übe räumliches Erinnern.",
    "Ricrea un percorso a memoria per esercitare la memoria spaziale.",
    "Recrie um percurso de memória para exercitar a memória espacial.",
  ],
  scent_memory: [
    "Q",
    "Imagine a familiar smell and reflect on a memory if you like. Studies used real smells.",
    "Imagina un olor familiar y, si quieres, evoca un recuerdo. Los estudios usaron olores reales.",
    "Imaginez une odeur familière et évoquez un souvenir si vous le souhaitez. Les études utilisaient de vraies odeurs.",
    "Stell dir einen vertrauten Duft vor und denke auf Wunsch an früher. Studien nutzten echte Düfte.",
    "Immagina un profumo familiare e, se vuoi, evoca un ricordo. Gli studi usavano odori reali.",
    "Imagine um cheiro familiar e, se quiser, evoque uma recordação. Os estudos usaram cheiros reais.",
  ],
  curious_minds: [
    "M",
    "Explore a fact and share an idea at your own pace. This is for curiosity.",
    "Descubre un dato y comparte una idea a tu ritmo, por curiosidad.",
    "Découvrez un fait et partagez une idée à votre rythme, par curiosité.",
    "Entdecke etwas Neues und teile in Ruhe eine Idee, aus Neugier.",
    "Scopri un fatto e condividi un’idea al tuo ritmo, per curiosità.",
    "Descubra um facto e partilhe uma ideia ao seu ritmo, por curiosidade.",
  ],
  odd_one_out_touch: [
    "O1 O2 A1 A2",
    "Pick the word that doesn’t fit to practise comparing categories.",
    "Elige la palabra que no encaja para practicar la comparación de categorías.",
    "Trouvez l’intrus pour vous exercer à comparer des catégories.",
    "Wähle das unpassende Wort und übe den Vergleich von Kategorien.",
    "Trova la parola intrusa per esercitarti a confrontare categorie.",
    "Escolha a palavra intrusa para praticar a comparação de categorias.",
  ],
  number_sequence_touch: [
    "A1 A2 A3",
    "Find the next number to practise recognising patterns.",
    "Elige el siguiente número para practicar el reconocimiento de patrones.",
    "Trouvez le nombre suivant pour exercer la reconnaissance de motifs.",
    "Finde die nächste Zahl und übe das Erkennen von Mustern.",
    "Trova il numero successivo per esercitarti a riconoscere schemi.",
    "Encontre o próximo número para praticar o reconhecimento de padrões.",
  ],
  opposites_touch: [
    "OP",
    "Pick the word with the opposite meaning. You practise comparing word meanings.",
    "Elige la palabra de significado contrario. Practicas cómo comparar significados.",
    "Choisissez le mot de sens contraire. Vous vous exercez à comparer le sens des mots.",
    "Wähle das Wort mit der gegenteiligen Bedeutung. Du übst, Wortbedeutungen zu vergleichen.",
    "Scegli la parola di significato opposto. Ti eserciti a confrontare i significati delle parole.",
    "Escolha a palavra de sentido contrário. Pratica a comparação de significados.",
  ],
  mental_arithmetic_touch: [
    "MA",
    "Work out the answer in your head and tap the matching result. You practise mental calculation.",
    "Haz la cuenta de cabeza y toca el resultado. Practicas el cálculo mental.",
    "Faites le calcul de tête et touchez le résultat. Vous vous exercez au calcul mental.",
    "Rechne im Kopf und tippe auf das passende Ergebnis. So übst du Kopfrechnen.",
    "Fai il calcolo a mente e tocca il risultato. Ti eserciti nel calcolo mentale.",
    "Faça a conta de cabeça e toque no resultado. Pratica o cálculo mental.",
  ],
  riddles_touch: [
    "RI",
    "Read the clues and tap the answer that fits. You practise weighing possible meanings against the clues.",
    "Lee las pistas y toca la respuesta que encaja. Practicas cómo contrastar las opciones con las pistas.",
    "Lisez les indices et touchez la réponse qui convient. Vous vous exercez à comparer les possibilités aux indices.",
    "Lies die Hinweise und tippe auf die passende Antwort. Du übst, die Möglichkeiten anhand der Hinweise zu prüfen.",
    "Leggi gli indizi e tocca la risposta adatta. Ti eserciti a confrontare le opzioni con gli indizi.",
    "Leia as pistas e toque na resposta adequada. Pratica a comparação das opções com as pistas.",
  ],
} as const;
export type GameId = keyof typeof translations;
const limits = [
  "These studies examined related tasks. They do not show that this game improves other skills or daily life.",
  "Los estudios analizaron tareas parecidas. No demuestran que este juego mejore otras habilidades ni la vida diaria.",
  "Les études portent sur des tâches proches. Elles ne montrent pas que ce jeu améliore d’autres capacités ou la vie quotidienne.",
  "Studien untersuchten ähnliche Aufgaben. Sie belegen keine Vorteile dieses Spiels für andere Fähigkeiten oder den Alltag.",
  "Gli studi riguardano attività simili. Non dimostrano che questo gioco migliori altre capacità o la vita quotidiana.",
  "Os estudos analisaram tarefas semelhantes. Não demonstram que este jogo melhore outras capacidades ou a vida diária.",
] as const;
const papers = {
  OP: {
    url: "https://doi.org/10.3389/fnhum.2019.00285",
    summary:
      "Experiment 1 recruited 20 monolingual native German speakers at the University of Cologne (mean age 23.15). They judged sentence acceptability for opposites and contrasting word pairs during EEG. Task processing only. No four-choice training or older-adult outcome.",
  },
  MA: {
    url: "https://pubmed.ncbi.nlm.nih.gov/15118017/",
    summary:
      "Duverne and Lemaire (2004) studied 138 adults aged 20–80 verifying simple and complex addition inequalities as true or false. Participants could estimate or calculate. Strategy research only. No test of repeated four-choice practice or everyday numeracy gains.",
  },
  RI: {
    url: "https://pmc.ncbi.nlm.nih.gov/articles/PMC6871977/",
    summary:
      "Fourteen university students aged 19–24 in Beijing tried to solve Chinese riddles and then saw solutions. EEG responses to answers were compared by reported insight. No training or four-choice intervention, and no evidence of gains in creativity or reasoning.",
  },
  A1: {
    url: "https://pubmed.ncbi.nlm.nih.gov/12425704/",
    summary:
      "ACTIVE: Effects of cognitive training interventions with older adults (Ball et al., 2002). Randomized 10-session structured intervention in 65–94 year olds; domain-specific gains, not VYVA.",
  },
  A2: {
    url: "https://pmc.ncbi.nlm.nih.gov/articles/PMC2916177/",
    summary:
      "ACTIVE trial protocol (Jobe et al., 2001). Reasoning exercises included patterns of letters/numbers and daily-life examples; methodology differs from short app activities.",
  },
  A3: {
    url: "https://pubmed.ncbi.nlm.nih.gov/24417410/",
    summary:
      "ACTIVE: ten-year follow-up (Rebok et al., 2014). Reasoning and processing-speed training retained targeted gains; memory training did not demonstrate targeted gains at ten years.",
  },
  B: {
    url: "https://pubmed.ncbi.nlm.nih.gov/25405755/",
    summary:
      "Computerized cognitive training meta-analysis (Lampit et al., 2014). Healthy older adults; small average test benefits across training programmes, including verbal/nonverbal/working memory and visuospatial skills; no significant attention/executive benefits.",
  },
  C: {
    url: "https://pubmed.ncbi.nlm.nih.gov/31100297/",
    summary:
      "Working-memory training transfer in healthy older adults (2019 meta-analysis). Small transfer gains on working-memory measures; effects depend on training tasks and dose; not an intelligence or everyday-function claim.",
  },
  D: {
    url: "https://pubmed.ncbi.nlm.nih.gov/35139761/",
    summary:
      "Retrieval practice in younger and older adults (Shaffer & McDermott, 2022). Laboratory cued-recall testing in healthy adults 65–82 improved recognition of practiced words; the VYVA recognition task differs.",
  },
  E: {
    url: "https://pubmed.ncbi.nlm.nih.gov/21895378/",
    summary:
      "Name-face semantic associations (Old & Naveh-Benjamin, 2012). Experiment on learning associations between faces, names and related semantic information; mechanism evidence, not long-term training.",
  },
  F: {
    url: "https://pubmed.ncbi.nlm.nih.gov/33393806/",
    summary:
      "Prospective memory intervention review (2021). 73 studies among healthy middle-aged/older adults and clinical groups; diverse interventions including mnemonic strategies and external aids, not this game.",
  },
  G: {
    url: "https://pubmed.ncbi.nlm.nih.gov/26603017/",
    summary:
      "Heterogeneous dual-task training in older adults (2015 trial). 58 older adults; task coordination gains with limited transfer; not a gait or fall-prevention trial of VYVA.",
  },
  H1: {
    url: "https://pubmed.ncbi.nlm.nih.gov/37656601/",
    summary:
      "Effects of auditory training in older adults (2023). Auditory programme improved speech-in-noise performance; cognitive transfer was not shown.",
  },
  H2: {
    url: "https://pubmed.ncbi.nlm.nih.gov/19220558/",
    summary:
      "IMPACT auditory-cognitive programme trial (2009). Multisite active-controlled trial of an intensive auditory-related programme; not simple sound counting.",
  },
  I: {
    url: "https://pubmed.ncbi.nlm.nih.gov/28386226/",
    summary:
      "Limited effects of set shifting training in healthy older adults (2017). Randomized active-control study; trained-task gains were long-lasting but near transfer was very limited.",
  },
  K1: {
    url: "https://pubmed.ncbi.nlm.nih.gov/26683044/",
    summary:
      "Age, acoustic challenge and narrative speech recall (2015). Experimental story recall; verbal working memory associated with recall and acoustic clarity affects encoding. Not clinical treatment.",
  },
  K2: {
    url: "https://pubmed.ncbi.nlm.nih.gov/1930765/",
    summary:
      "Stories as a mnemonic aid for older learners (1991). 71 community-dwelling older adults; narrative mnemonic instruction improved word-list retention compared with placebo, not the same story recall task.",
  },
  L: {
    url: "https://pubmed.ncbi.nlm.nih.gov/36624160/",
    summary:
      "Breathwork and stress meta-analysis (2023). 12 randomized adult trials for the primary subjective-stress outcome; varied protocols and methodological limitations. Not cognition evidence.",
  },
  M: {
    url: "https://pubmed.ncbi.nlm.nih.gov/29787342/",
    summary:
      "Learning facts during aging: benefits of curiosity (2018). Experiments in younger and older adults; facts from higher-curiosity trivia questions remembered better. Does not establish global cognitive benefit.",
  },
  O1: {
    url: "https://pubmed.ncbi.nlm.nih.gov/28877653/",
    summary:
      "Semantic fluency and lexical retrieval (2018). Adults 30–89; lexical retrieval speed and visualization relate to semantic fluency. Mechanism, not a game intervention.",
  },
  O2: {
    url: "https://pubmed.ncbi.nlm.nih.gov/33930387/",
    summary:
      "Semantic categories and cognitive impairment (2021). Observational verbal fluency study in healthy controls and people with MCI; categorical organization comparable, retrieval efficiency may differ. No training efficacy.",
  },
  P: {
    url: "https://pubmed.ncbi.nlm.nih.gov/35356302/",
    summary:
      "CityQuest spatial memory game (2022). 56 healthy older adults using a different five-week virtual navigation/multicomponent training protocol; not VYVA or everyday navigation evidence.",
  },
  Q: {
    url: "https://pubmed.ncbi.nlm.nih.gov/16892988/",
    summary:
      "Smell your way back to childhood: autobiographical odor memory (2006). 93 older adults received actual smell, image or word cues, reporting distinctive odor-linked memories. Imagined scents not tested.",
  },
  S1: {
    url: "https://pubmed.ncbi.nlm.nih.gov/40126647/",
    summary:
      "Practice makes perfect, but to what end? (2025). Randomized active-control trial, 103 healthy older adults; gains on trained tasks, no evidence of transfer to the untrained cognitive outcome battery.",
  },
  S2: {
    url: "https://pubmed.ncbi.nlm.nih.gov/27697851/",
    summary:
      "Do Brain-Training Programs Work? (Simons et al., 2016). Review found stronger evidence for improvement on practiced tasks than for near transfer and limited evidence for broader everyday functional transfer.",
  },
  S3: {
    url: "https://www.nia.nih.gov/health/brain-health/cognitive-health-and-older-adults?topics=45",
    summary:
      "National Institute on Aging — Cognitive Health and Older Adults. Authoritative patient-facing synthesis warns evidence is insufficient to equate commercial apps with ACTIVE interventions.",
  },
} as const;
const locale: Record<LanguageCode, number> = {
  en: 0,
  es: 1,
  fr: 2,
  de: 3,
  it: 4,
  pt: 5,
};
const labels = [
  [
    "Game guide",
    "Mute",
    "Unmute",
    "Stop",
    "Open",
    "Cancel",
    "Continue",
    "Guide unavailable. You can still play by touch.",
    "For scored exercises, choose Start voice practice on the Brain Coach menu when available.",
    "Research concerns related tasks. Everyday benefits from VYVA are unproven.",
    "No reviewed explanation for this format.",
    "Connecting…",
  ],
  [
    "Guía de juegos",
    "Silenciar",
    "Activar sonido",
    "Parar",
    "Abrir",
    "Cancelar",
    "Continuar",
    "Guía no disponible. Puedes jugar con la pantalla.",
    "Para ejercicios con puntuación, elige Iniciar práctica de voz en el menú de Brain Coach si está disponible.",
    "Los estudios tratan tareas relacionadas. No se han demostrado beneficios cotidianos de VYVA.",
    "Sin explicación revisada para este formato.",
    "Conectando…",
  ],
  [
    "Guide des jeux",
    "Couper le son",
    "Activer le son",
    "Arrêter",
    "Ouvrir",
    "Annuler",
    "Continuer",
    "Guide indisponible. Vous pouvez jouer en touchant l’écran.",
    "Pour les exercices notés, lancez la pratique vocale dans le menu Brain Coach si disponible.",
    "Les études portent sur des tâches proches. Les bénéfices de VYVA au quotidien restent à démontrer.",
    "Aucune explication vérifiée pour ce format.",
    "Connexion…",
  ],
  [
    "Spielhilfe",
    "Stumm",
    "Ton an",
    "Stopp",
    "Öffnen",
    "Abbrechen",
    "Weiter",
    "Spielhilfe nicht verfügbar. Spielen per Touch bleibt möglich.",
    "Für Übungen mit Punkten starte die Sprachübung im Brain Coach-Menü, falls verfügbar.",
    "Studien betreffen ähnliche Aufgaben. Ein Nutzen von VYVA im Alltag ist nicht belegt.",
    "Keine geprüfte Erklärung für dieses Format.",
    "Verbindung wird hergestellt…",
  ],
  [
    "Guida ai giochi",
    "Silenzia",
    "Riattiva",
    "Ferma",
    "Apri",
    "Annulla",
    "Continua",
    "Guida non disponibile. Puoi giocare con il tocco.",
    "Per esercizi con punteggio, avvia la pratica vocale dal menu Brain Coach se disponibile.",
    "Gli studi riguardano attività simili. I benefici quotidiani di VYVA non sono dimostrati.",
    "Nessuna spiegazione verificata per questo formato.",
    "Connessione…",
  ],
  [
    "Guia de jogos",
    "Silenciar",
    "Ativar som",
    "Parar",
    "Abrir",
    "Cancelar",
    "Continuar",
    "Guia indisponível. Pode jogar por toque.",
    "Para exercícios com pontuação, inicie a prática de voz no menu Brain Coach se disponível.",
    "Os estudos abordam tarefas semelhantes. Não há benefícios comprovados da VYVA no dia a dia.",
    "Sem explicação revista para este formato.",
    "A ligar…",
  ],
] as const;
export const copy = (lang: LanguageCode) => labels[locale[lang]];
const pilot = new Map<string, string>([
  ["odd_one_out_touch", "odd-one-out"],
  ["number_sequence_touch", "number-sequences"],
  ["opposites_touch", "opposites"],
  ["mental_arithmetic_touch", "mental-arithmetic"],
  ["riddles_touch", "riddles"],
]);
export const gameId = (id: unknown): id is GameId =>
  typeof id === "string" && Object.hasOwn(translations, id);
export function describe(id: GameId, language: LanguageCode) {
  const [sources, ...words] = translations[id];
  const mechanism = ["OP", "MA", "RI"].includes(sources);
  const evidence = mechanism
    ? "indirect task evidence"
    : !sources
      ? "unreviewed"
      : pilot.has(id)
        ? "appendix draft"
        : ["scent_memory", "breath_garden", "curious_minds"].includes(id)
          ? "participation"
          : "related research";
  return {
    how: words[locale[language]],
    evidence,
    limit: mechanism
      ? limits[locale[language]]
      : copy(language)[sources ? 9 : 10],
    references: sources
      ? (sources + " S1 S2 S3")
          .split(" ")
          .map((code) => ({ ...papers[code as keyof typeof papers] }))
      : [],
  };
}
export type Game = {
  id: GameId;
  title: string;
  category: string;
  path: string;
  pilot: boolean;
};
export async function catalogue(
  language: LanguageCode,
  t: BrainCoachTranslator,
  signal: AbortSignal,
) {
  const games: Game[] = [];
  for (const id of Object.keys(translations).filter(gameId)) {
    const item = getBrainCoachActivity(id);
    if (item?.status === "active" && !pilot.has(id))
      games.push({
        id,
        title:
          id === "curious_minds" && ["fr", "it", "pt"].includes(language)
            ? (
                {
                  fr: "Esprits curieux",
                  it: "Menti curiose",
                  pt: "Mentes curiosas",
                } as Record<string, string>
              )[language]
            : t(item.titleKey, item.title),
        category: item.moduleId,
        path: getBrainCoachActivityPath(id),
        pilot: false,
      });
  }
  if (Object.hasOwn(thinkCopy, language)) {
    try {
      const response = await apiFetch("/api/touch-pilot", {
        method: "POST",
        cache: "no-store",
        signal,
        body: JSON.stringify({ action: "list" }),
      });
      if (response.ok) {
        const rows: unknown = await response.json();
        if (Array.isArray(rows))
          for (const [id, slug] of pilot) {
            const row = rows.find(
              (r) =>
                r?.activityKey === id &&
                r.language === language &&
                r.level === 1,
            );
            if (
              gameId(id) &&
              thinkKeys.includes(id) &&
              typeof row?.title === "string" &&
              row.title.trim()
            )
              games.push({
                id,
                title: row.title,
                category: "thinking",
                path: "/brain-coach/think/play/" + slug,
                pilot: true,
              });
          }
      }
    } catch {
      /* Pilot unavailable. Never infer availability from the flag or slug alone. */
    }
  }
  return games;
}
export function screen(path: string, games: Game[]) {
  if (path === "/mind-memory") return "menu";
  return (
    BRAIN_COACH_MODULES.find((m) => m.route === path)?.id ??
    games.find((g) => g.path === path)?.id ??
    "unavailable"
  );
}
