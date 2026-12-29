import {
  BrainCoachVoiceSession,
  type BrainCoachVoiceStep,
} from "@/lib/brainCoachVoiceSession";
import type { BrainCoachAnswerKind, VoiceProvider } from "./types";

const providerInstructions: Record<string, string> = {
  en: "Read only the exact text supplied by VYVA. Speak only English. Do not add, judge, score, praise, correct, solve, or choose questions.",
  es: "Lee únicamente el texto exacto proporcionado por VYVA. Habla solamente en español. No añadas, juzgues, puntúes, elogies, corrijas, resuelvas ni elijas preguntas.",
  de: "Lies nur den exakten Text vor, den VYVA bereitstellt. Sprich ausschließlich Deutsch. Ergänze, bewerte, lobe, korrigiere oder löse nichts und wähle keine Fragen aus.",
  fr: "Lisez uniquement le texte exact fourni par VYVA. Parlez seulement en français. N’ajoutez rien, ne jugez pas, ne notez pas, ne félicitez pas, ne corrigez pas, ne résolvez rien et ne choisissez aucune question.",
  pt: "Leia apenas o texto exato fornecido pela VYVA. Fale somente em português. Não acrescente, julgue, pontue, elogie, corrija, resolva nem escolha perguntas.",
};

const activityLabels: Record<string, Record<string, string>> = {
  en: {
    reverse_digits: "reverse digits", target_count: "target counting",
    immediate_story_recall: "short story recall", spoken_riddles: "spoken riddle",
  },
  es: {
    reverse_digits: "dígitos en orden inverso", target_count: "contar una palabra",
    immediate_story_recall: "recordar una historia breve", spoken_riddles: "acertijo hablado",
  },
  de: {
    reverse_digits: "Ziffern rückwärts", target_count: "ein Zielwort zählen",
    immediate_story_recall: "eine kurze Geschichte erinnern", spoken_riddles: "gesprochenes Rätsel",
  },
  fr: {
    reverse_digits: "chiffres à l’envers", target_count: "compter un mot cible",
    immediate_story_recall: "rappel d’une courte histoire", spoken_riddles: "énigme parlée",
  },
  pt: {
    reverse_digits: "dígitos ao contrário", target_count: "contar uma palavra-alvo",
    immediate_story_recall: "recordar uma história curta", spoken_riddles: "adivinha falada",
  },
};

const exerciseWords: Record<string, string> = {
  en: "Exercise", es: "Ejercicio", de: "Übung", fr: "Exercice", pt: "Exercício",
};

type VoiceLines = {
  greeting?: string;
  retry?: string;
  transition?: string;
  closing?: string;
};

function lines(step: BrainCoachVoiceStep): VoiceLines {
  return step.content.payload.voice_lines ?? {};
}

const digitWords: Record<string, string> = {
  zero: "0", one: "1", two: "2", three: "3", four: "4", five: "5", six: "6", seven: "7", eight: "8", nine: "9",
  cero: "0", uno: "1", un: "1", una: "1", dos: "2", tres: "3", cuatro: "4", cinco: "5", seis: "6", siete: "7", ocho: "8", nueve: "9",
  zéro: "0", une: "1", deux: "2", trois: "3", quatre: "4", cinq: "5", sept: "7", huit: "8", neuf: "9",
  null: "0", eins: "1", ein: "1", eine: "1", zwei: "2", drei: "3", vier: "4", fünf: "5", funf: "5", sechs: "6", sieben: "7", acht: "8", neun: "9",
  um: "1", uma: "1", dois: "2", duas: "2", três: "3", quatro: "4", sete: "7", oito: "8", nove: "9",
};

const countWords: Record<string, number> = {
  ...Object.fromEntries(Object.entries(digitWords).map(([word, digit]) => [word, Number(digit)])),
  ten:10, eleven:11, twelve:12, thirteen:13, fourteen:14, fifteen:15, sixteen:16, seventeen:17, eighteen:18, nineteen:19, twenty:20,
  diez:10, once:11, doce:12, trece:13, catorce:14, quince:15, dieciséis:16, dieciseis:16, diecisiete:17, dieciocho:18, diecinueve:19, veinte:20,
  veintiuno:21, veintiuna:21, veintidós:22, veintidos:22, veintitrés:23, veintitres:23,
  veinticuatro:24, veinticinco:25, veintiséis:26, veintiseis:26, veintisiete:27, veintiocho:28, veintinueve:29,
  dix:10, onze:11, douze:12, treize:13, quatorze:14, quinze:15, seize:16, "dix-sept":17, "dix-huit":18, "dix-neuf":19, vingt:20,
  zehn:10, elf:11, zwölf:12, zwolf:12, dreizehn:13, vierzehn:14, fünfzehn:15, funfzehn:15, sechzehn:16, siebzehn:17, achtzehn:18, neunzehn:19, zwanzig:20,
  dez:10, doze:12, treze:13, catorze:14, dezasseis:16, dezessete:17, dezoito:18, dezanove:19, vinte:20,
};

const sequenceJoiners = new Set(["and", "y", "et", "und", "e"]);
const countFillers = new Set([
  "i", "counted", "heard", "think", "the", "answer", "is", "there", "were", "was",
  "conté", "conte", "creo", "que", "la", "respuesta", "es", "son", "hay", "había", "habia", "vez", "veces",
  "j'ai", "compté", "compte", "je", "pense", "la", "réponse", "reponse", "est", "il", "y", "avait",
  "j'en", "en", "ai", "fois",
  "ich", "habe", "gezählt", "gezahlt", "denke", "die", "antwort", "ist", "es", "waren",
  "contei", "acho", "que", "a", "resposta", "é", "e", "havia",
]);

const digitFillers = new Set([
  "the", "digits", "digit", "are", "my", "answer", "is",
  "los", "las", "dígitos", "digitos", "números", "numeros", "son", "mi", "respuesta", "es",
  "les", "chiffres", "sont", "ma", "réponse", "reponse", "est",
  "je", "dirais", "dis", "voilà", "voila", "c'est", "donc",
  "die", "ziffern", "zahlen", "sind", "meine", "antwort", "ist",
  "os", "as", "dígitos", "digitos", "números", "numeros", "são", "sao", "minha", "resposta", "é",
]);

const englishSmallNumbers: Record<string, number> = {
  zero:0, one:1, two:2, three:3, four:4, five:5, six:6, seven:7, eight:8, nine:9,
  ten:10, eleven:11, twelve:12, thirteen:13, fourteen:14, fifteen:15, sixteen:16,
  seventeen:17, eighteen:18, nineteen:19,
};

const englishTens: Record<string, number> = {
  twenty:20, thirty:30, forty:40, fifty:50, sixty:60, seventy:70, eighty:80, ninety:90,
};

function parseEnglishUnderHundred(tokens: string[]): number | null {
  if (tokens.length === 1) return englishSmallNumbers[tokens[0]!] ?? englishTens[tokens[0]!] ?? null;
  if (tokens.length !== 2) return null;
  const tens = englishTens[tokens[0]!];
  const unit = englishSmallNumbers[tokens[1]!];
  return tens !== undefined && unit !== undefined && unit > 0 && unit < 10 ? tens + unit : null;
}

function parseEnglishCount(tokens: string[]): number | null {
  const normalized = tokens.flatMap(token => token.split("-")).filter(token => token !== "and");
  if (!normalized.length) return null;
  const hundredAt = normalized.indexOf("hundred");
  if (hundredAt === -1) return parseEnglishUnderHundred(normalized);
  if (hundredAt !== 1 || normalized.lastIndexOf("hundred") !== hundredAt) return null;
  const multiplier = englishSmallNumbers[normalized[0]!];
  if (multiplier === undefined || multiplier < 1 || multiplier > 9) return null;
  const remainder = normalized.slice(2);
  if (!remainder.length) return multiplier * 100;
  const tail = parseEnglishUnderHundred(remainder);
  return tail === null ? null : multiplier * 100 + tail;
}

const spanishSmallNumbers: Record<string, number> = {
  cero:0, uno:1, un:1, una:1, dos:2, tres:3, cuatro:4, cinco:5, seis:6, siete:7, ocho:8, nueve:9,
  diez:10, once:11, doce:12, trece:13, catorce:14, quince:15, dieciséis:16, dieciseis:16,
  diecisiete:17, dieciocho:18, diecinueve:19,
  veinte:20, veintiuno:21, veintiuna:21, veintidós:22, veintidos:22, veintitrés:23, veintitres:23,
  veinticuatro:24, veinticinco:25, veintiséis:26, veintiseis:26, veintisiete:27, veintiocho:28, veintinueve:29,
};

const spanishTens: Record<string, number> = {
  treinta:30, cuarenta:40, cincuenta:50, sesenta:60, setenta:70, ochenta:80, noventa:90,
};

const spanishHundreds: Record<string, number> = {
  cien:100, ciento:100, doscientos:200, doscientas:200, trescientos:300, trescientas:300,
  cuatrocientos:400, cuatrocientas:400, quinientos:500, quinientas:500,
  seiscientos:600, seiscientas:600, setecientos:700, setecientas:700,
  ochocientos:800, ochocientas:800, novecientos:900, novecientas:900,
};

function parseSpanishUnderHundred(tokens: string[]): number | null {
  const normalized = tokens.filter(token => token !== "y");
  if (normalized.length === 1) return spanishSmallNumbers[normalized[0]!] ?? spanishTens[normalized[0]!] ?? null;
  if (normalized.length !== 2) return null;
  const tens = spanishTens[normalized[0]!];
  const unit = spanishSmallNumbers[normalized[1]!];
  return tens !== undefined && unit !== undefined && unit > 0 && unit < 10 ? tens + unit : null;
}

function parseSpanishCount(tokens: string[]): number | null {
  const hundredAt = tokens.findIndex(token => spanishHundreds[token] !== undefined);
  if (hundredAt === -1) return parseSpanishUnderHundred(tokens);
  if (hundredAt !== 0 || tokens.slice(1).some(token => spanishHundreds[token] !== undefined)) return null;
  const hundred = spanishHundreds[tokens[0]!]!;
  const remainder = tokens.slice(1);
  if (!remainder.length) return hundred;
  const tail = parseSpanishUnderHundred(remainder);
  return tail === null ? null : hundred + tail;
}

function transcriptTokens(value: string): string[] {
  return value.toLocaleLowerCase()
    .replace(/[.!?;:]+/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .split(/[\s,–—]+/)
    .filter(Boolean);
}

export function rawAnswerFromTranscript(kind: Exclude<BrainCoachAnswerKind, "questions">, transcript: string): string | number | null {
  const value = transcript.trim();
  if (!value) return null;
  if (kind === "digits" || kind === "count") {
    // ASR commonly renders a digit sequence as `3-5-2`, while count words
    // such as French `dix-sept` must remain a single token.
    const tokens = transcriptTokens(kind === "digits" ? value.replace(/-/g, " ") : value);
    if (!tokens.length) return null;
    if (kind === "count") {
      const meaningful = tokens.filter(token => !countFillers.has(token));
      if (meaningful.length === 1 && /^\d+$/.test(meaningful[0]!)) {
        const token = meaningful[0]!;
        const count = Number(token);
        return Number.isSafeInteger(count) && count <= 1_000_000 ? count : null;
      }
      if (meaningful.length === 1) {
        const singleWordCount = countWords[meaningful[0]!];
        if (singleWordCount !== undefined) return singleWordCount;
      }
      return parseEnglishCount(meaningful) ?? parseSpanishCount(meaningful);
    }
    let digits = "";
    for (const token of tokens) {
      if (sequenceJoiners.has(token) || digitFillers.has(token)) continue;
      if (/^\d+$/.test(token)) digits += token;
      else if (digitWords[token] !== undefined) digits += digitWords[token];
      else return null;
    }
    return digits.length > 0 && digits.length <= 40 ? digits : null;
  }
  // eslint-disable-next-line no-control-regex -- deliberately rejects control characters in member speech
  if (value.length > 80 || value.split(/\s+/).length > 12 || /[\r\n\u0000-\u001f]/.test(value)) return null;
  return value;
}

export class BrainCoachVoiceRunner {
  private stopped = false;
  private running = false;
  private connected = false;
  private listening = false;
  private manuallyMuted = false;

  constructor(
    private readonly provider: VoiceProvider,
    private readonly session = new BrainCoachVoiceSession(),
    private readonly timeoutMs = 20_000,
    private readonly onConnected: () => void = () => {},
    private readonly onMicMuted: (muted: boolean) => void = () => {},
    private readonly guidance: {brief?:boolean;slow?:boolean} = {},
  ) {}

  private updateMicrophone(): void {
    const muted = this.manuallyMuted || !this.listening;
    this.provider.setMuted(muted);
    this.onMicMuted(muted);
  }

  setMuted(muted: boolean): boolean {
    if (!this.connected) return false;
    this.manuallyMuted = muted;
    this.updateMicrophone();
    return true;
  }

  private async listen(kind: BrainCoachAnswerKind): Promise<string | null> {
    if (!this.connected) return null;
    this.listening = true;
    try {
      // Arm the transcript waiter before opening the microphone. If the member
      // answers promptly, speech_started must never arrive before a waiter exists.
      const transcript = this.provider.listen({ kind, timeoutMs: this.timeoutMs });
      this.updateMicrophone();
      return await transcript;
    } finally {
      this.listening = false;
      if (this.connected) this.updateMicrophone();
    }
  }

  private async hear(kind: Exclude<BrainCoachAnswerKind, "questions">, retryLine?: string): Promise<string | number | null> {
    for (let attempt = 0; attempt < 2; attempt += 1) {
      const transcript = await this.listen(kind);
      if (this.stopped) return null;
      const raw = transcript ? rawAnswerFromTranscript(kind, transcript) : null;
      if (raw !== null) return raw;
      await this.session.stage("transcription_failed");
      if (attempt === 0 && retryLine) await this.provider.say(retryLine);
    }
    return null;
  }

  private async answer(step: BrainCoachVoiceStep): Promise<Record<string, unknown> | null> {
    const payload = step.content.payload;
    const retryLine = lines(step).retry;
    if (payload.answer_kind === "questions") {
      const answers: Record<string, string | number | null> = {};
      for (const question of payload.questions) {
        if (this.stopped) return { answers };
        await this.provider.say(question.question);
        const raw = await this.hear("short_answer", retryLine);
        if (raw === null) return null;
        answers[question.id] = raw;
      }
      return { answers };
    }
    const answer = await this.hear(payload.answer_kind, retryLine);
    if (answer === null) return null;
    return { answer };
  }

  private introduction(step: BrainCoachVoiceStep): string | undefined {
    const language = step.content.language.split("-")[0] ?? "en";
    const label = activityLabels[language]?.[step.activity_key];
    if (!label) return undefined;
    if (this.guidance.brief) return label + ".";
    return `${exerciseWords[language] ?? exerciseWords.en} ${step.step_index + 1}${language === "fr" ? " :" : ":"} ${label}.`;
  }

  async run(programKey: string): Promise<void> {
    if (this.running) throw new Error("brain_coach_voice_already_running");
    this.running = true;
    let activeStep: BrainCoachVoiceStep | null = null;
    try {
      const started = await this.session.start(programKey);
      activeStep = started.step;
      if (this.stopped || !activeStep || started.done) return;

      this.provider.onConnection((state) => { void this.session.stage(state).catch(() => {}); });
      await this.provider.connect({
        language: activeStep.content.language,
        instructions: providerInstructions[activeStep.content.language.split("-")[0]!] ?? providerInstructions.en!,
      });
      if (this.stopped) return;
      this.connected = true;
      this.updateMicrophone();
      this.onConnected();

      const firstLines = lines(activeStep);
      if (firstLines.greeting) await this.provider.say(firstLines.greeting);
      while (activeStep && !this.stopped) {
        const introduction = this.introduction(activeStep);
        if (introduction) await this.provider.say(introduction);
        if (introduction && this.guidance.slow) {
          await new Promise(resolve=>setTimeout(resolve,900));
          if(this.stopped)break;
        }
        await this.provider.say(activeStep.content.payload.prompt);
        const raw = await this.answer(activeStep);
        if (this.stopped) break;
        // Never convert an unheard or unparseable response into a scored skip,
        // and never advance as though the member answered. Fail closed so the
        // member can restart the same server-owned programme cleanly.
        if (raw === null) throw new Error("brain_coach_voice_answer_unheard");
        const result = await this.session.submit(activeStep.step_index, raw);
        if (this.stopped) break;
        const previousLines = lines(activeStep);
        activeStep = result.step;
        if (activeStep && previousLines.transition && !this.introduction(activeStep)) await this.provider.say(previousLines.transition);
        if (!activeStep && previousLines.closing) await this.provider.say(previousLines.closing);
      }
    } catch (error) {
      if (!this.stopped) await this.session.abandon().catch(() => {});
      throw error;
    } finally {
      this.connected = false;
      await this.provider.close().catch(() => {});
      this.running = false;
    }
  }

  async stop(keepalive = false): Promise<void> {
    this.stopped = true;
    if (this.connected) {
      this.listening = false;
      this.updateMicrophone();
      this.connected = false;
    }
    await Promise.allSettled([this.session.abandon(keepalive), this.provider.close()]);
  }
}
