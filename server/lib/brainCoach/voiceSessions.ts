import type { Pool, PoolClient, QueryResultRow } from "pg";
import { DEVICE_TYPES } from "./dashboard/events.js";
import { Leveller } from "./core/leveller.js";
import { PostgresBrainCoachStorage } from "./storage/postgresStorage.js";
import type { Area } from "./core/types.js";

type Row = QueryResultRow;
type Answer = string | number | null;
type Detail = { detail_key: string; status: "confirmed" | "pending_review" | "skipped" | "participated"; points: number; max_points: number };
export class VoiceSessionError extends Error {
  constructor(public readonly status: number, message: string) { super(message); }
}
const conflict = (message: string): never => { throw new VoiceSessionError(409, message); };
const invalid = (message: string): never => { throw new VoiceSessionError(400, message); };
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const object = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);
const deviceTypes: readonly string[] = [...DEVICE_TYPES, "other"];
const markets: Record<string, string> = { en: "en-GB", english: "en-GB", es: "es-ES", spanish: "es-ES", de: "de-DE", german: "de-DE", fr: "fr-FR", french: "fr-FR", pt: "pt-PT", portuguese: "pt-PT" };
// Every released accepted-phrase activity below has a complete answer set and
// no persisted raw answer. Native sessions treat unmatched answers as zero.
// Shared choice sessions can preserve uncertainty for immediate clarification.
const unmatchedAcceptedPhraseIsWrong = new Set([
  "instruction_follow",
  "odd_one_out",
  "opposites",
  "spoken_riddles",
  "word_order",
]);
const recognisedChoiceRequired = new Set(["opposites", "odd_one_out", "word_order"]);

function wholeAnswer(value: string) {
  return value.normalize("NFKC").toLowerCase().replace(/[^\p{L}\p{N}]+/gu," ").trim()
    .replace(/^(?:(?:i think|i said|the answer is|the opposite is|it is|it s) )/,"");
}

function storyWords(value: string) {
  return value.normalize("NFKC").toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();
}

// Articles and contractions are grammatical framing around story details. Keep
// all content words and prepositions so incorrect locations or details remain
// distinguishable, but tolerate ordinary telegraphic speech in each locale.
const storyFramingWords: Record<string, Set<string>> = {
  en: new Set(["a", "an", "the", "that", "which", "was", "were", "is", "are"]),
  de: new Set(["der", "die", "das", "den", "dem", "des", "ein", "eine", "einen", "einem", "einer", "eines", "war", "waren", "ist", "sind"]),
  es: new Set(["el", "la", "los", "las", "un", "una", "unos", "unas", "que", "era", "eran", "es", "son"]),
  fr: new Set(["le", "la", "les", "l", "un", "une", "des", "qui", "que", "était", "étaient", "est", "sont"]),
  pt: new Set(["o", "a", "os", "as", "um", "uma", "uns", "umas", "que", "era", "eram", "é", "são"]),
};
const storyContractions: Record<string, Record<string, string>> = {
  de: {im:"in", am:"an", ins:"in", ans:"an", zum:"zu", zur:"zu", beim:"bei", vom:"von"},
  es: {al:"a", del:"de"},
  fr: {au:"à", aux:"à", du:"de"},
  pt: {no:"em", na:"em", nos:"em", nas:"em", do:"de", da:"de", dos:"de", das:"de", ao:"a", aos:"a"},
};
function storyContextWords(value: string, locale: string) {
  const language = locale.split("-")[0]!;
  const framing = storyFramingWords[language];
  const contractions = storyContractions[language] ?? {};
  return storyWords(value).split(" ").map(word => Object.hasOwn(contractions,word) ? contractions[word] : word)
    .filter(word => word && !framing?.has(word)).join(" ");
}
// A missing preposition may shorten an otherwise accurate phrase, but cannot
// bridge other content words or separate events. Supplied prepositions still
// have to match the story.
const optionalStoryPrepositions: Record<string, Set<string>> = {
  en: new Set(["in", "at", "on", "of", "to", "from", "for", "with"]),
  de: new Set(["in", "an", "auf", "zu", "von", "bei", "mit", "für"]),
  es: new Set(["en", "a", "de", "con", "por", "para"]),
  fr: new Set(["dans", "à", "de", "avec", "pour", "sur"]),
  pt: new Set(["em", "a", "de", "com", "por", "para"]),
};
function matchesStoryPhrase(answer: string[], story: string[], locale: string) {
  const optional = optionalStoryPrepositions[locale.split("-")[0]!];
  for (let start=0; start<story.length; start++) {
    if(story[start]!==answer[0])continue;
    let matched=1;
    for (let index=start+1; index<story.length && matched<answer.length; index++) {
      if(story[index]===answer[matched])matched++;
      else if(!optional?.has(story[index]!))break;
    }
    if(matched===answer.length)return true;
  }
  return false;
}
function storyContextPhrase(value: string, prompt: string, locale: string) {
  const language = locale.split("-")[0]!;
  const leadIns: Record<string, RegExp> = {
    en: /^(?:(?:i think |i said |the answer is |the answer was )(?:it was |it is |it s )?|it was |it is |it s |there was |there were )/,
    de: /^(?:(?:ich glaube |die antwort ist )(?:es war |es waren |es ist |es sind )?|es war |es waren |es ist |es sind )/,
    es: /^(?:(?:creo que |la respuesta es )(?:era |eran |es |son )?|era |eran |es |son )/,
    fr: /^(?:(?:je pense que |la réponse est )(?:c était |c est |ce sont |c étaient )?|c était |c est |ce sont |c étaient )/,
    pt: /^(?:(?:acho que |a resposta é )(?:era |eram |é |são )?|era |eram |é |são )/,
  };
  const ambiguous: Record<string, RegExp> = {
    en: /\b(?:not|no|or|either|rather|without)\b/,
    de: /\b(?:nicht|kein\w*|oder|entweder|ohne)\b/,
    es: /\b(?:no|ni|o|sin)\b/,
    fr: /\b(?:pas|non|ni|ou|sans)\b/,
    pt: /\b(?:não|nem|ou|sem)\b/,
  };
  const spoken = storyWords(value);
  const leadIn = leadIns[language];
  const phrase = (leadIn ? spoken.replace(leadIn, "") : spoken).trim();
  if (!phrase || ambiguous[language]?.test(phrase)) return null;
  // Match a grounded phrase in one story event. Grammatical omissions are fine;
  // borrowing a detail from a different event is not.
  const context = storyContextWords(phrase, locale);
  if (!context) return null;
  const answerWords = context.split(" ");
  const matches = prompt.split(/[.!?;\n]+/u).some(sentence =>
    matchesStoryPhrase(answerWords, storyContextWords(sentence, locale).split(" "), locale));
  return matches ? context : null;
}
export function market(...languages: unknown[]): string {
  for (const language of languages) {
    if (typeof language !== "string") continue;
    const value = language.trim().toLowerCase();
    const code = markets[value] ?? markets[value.split("-")[0]!];
    if (code) return code;
  }
  return conflict("No supported voice-practice language for this member");
}

export function voiceStartInput(body: unknown) {
  if (!object(body)) return invalid("Invalid session request");
  const { program_key, client_result_id, device_type } = body;
  if (typeof program_key !== "string" || !/^[a-zA-Z0-9_-]{1,100}$/.test(program_key)) return invalid("program_key is invalid");
  if (typeof client_result_id !== "string" || !/^[A-Za-z0-9_-]{8,128}$/.test(client_result_id)) return invalid("client_result_id is invalid");
  if (typeof device_type !== "string" || !deviceTypes.includes(device_type)) return invalid("device_type is invalid");
  return { programKey: program_key, clientResultId: client_result_id, deviceType: device_type };
}

function answerValue(value: unknown): Answer {
  if (value === null) return null;
  if (typeof value === "number" && Number.isSafeInteger(value) && Math.abs(value) <= 1_000_000) return value;
  // A bounded answer token/phrase, not a conversational transcript.
  // eslint-disable-next-line no-control-regex -- deliberately rejects control characters in member speech
  if (typeof value === "string" && value.trim().length > 0 && value.length <= 80 && !/[\r\n\u0000-\u001f]/.test(value) && value.trim().split(/\s+/).length <= 12) return value.trim();
  return invalid("Expected a short raw answer or null");
}

export function parseVoiceAnswer(body: unknown, question: Row): { answer: Answer } | { answers: Record<string, Answer> } {
  if (!object(body) || Object.keys(body).length !== 1 || !object(body.raw_response)) return invalid("Send only raw_response");
  const raw = body.raw_response;
  if (Object.keys(raw).length !== 1) return invalid("Send raw answers only");
  if (question.scorer_key === "role_responses") {
    if (!object(raw.answers)) return invalid("Expected answers keyed by the served question ids");
    const keys: string[] = (question.questions ?? []).map((q: Row) => String(q.id));
    if (!keys.length || keys.length !== Object.keys(raw.answers).length || keys.some(k => !Object.hasOwn(raw.answers as object, k))) return invalid("Answer each served question once, using null to skip");
    if (keys.length>20 || keys.some(k=>!(/^[a-zA-Z0-9_-]{1,60}$/).test(k))) return conflict("Released question has invalid role ids");
    return { answers: Object.fromEntries(keys.map(k => [k, answerValue((raw.answers as Record<string, unknown>)[k])])) };
  }
  if (!Object.hasOwn(raw, "answer")) return invalid("Expected answer");
  if (question.scorer_key === "engagement_only") {
    const reflection = raw.answer;
    // A bounded activity response, not a stored conversation transcript.
    // eslint-disable-next-line no-control-regex -- deliberately rejects control characters in member speech
    if (typeof reflection !== "string" || reflection.trim().length === 0 || reflection.length > 500 || /[\r\n\u0000-\u001f]/.test(reflection) || reflection.trim().split(/\s+/).length > 80) return invalid("Expected a short reflection");
    return { answer: reflection.trim() };
  }
  const answer = answerValue(raw.answer);
  // A null single answer means recognition did not produce an answer. Do not
  // turn that transport failure into a scored skip or advance the programme.
  if (answer === null) return invalid("A single-answer voice step requires an answer");
  if (question.scorer_key === "ordered_tokens" && (typeof answer !== "string" || !/^[0-9]{1,40}$/.test(answer))) return invalid("Expected digits, without spaces");
  if (question.scorer_key === "spoken_count" && (typeof answer !== "number" || answer < 0)) return invalid("Expected a non-negative integer count");
  if (question.scorer_key === "numeric_match" && (typeof answer !== "number" || answer < 0 || answer > 1000)) return invalid("Expected a number from 0 to 1000");
  return { answer };
}

// Editorial questions are never read independently of the release gate.
// No answer key, expected answer, or scorer parameters are serialized.
export const ACTIVE_VOICE_QUESTION_SQL =
  "select c.id, c.activity_key, c.content_version, c.level, a.area, i.id as editorial_id, i.locale, i.prompt, i.scorer_key, i.max_points, " +
  "case when i.scorer_key='role_responses' then (select jsonb_agg(jsonb_build_object('id',d->>'id','question',d->>'question') order by ord) from jsonb_array_elements(i.answer_key->'details') with ordinality as x(d,ord)) else '[]'::jsonb end as questions " +
  "from public.bc_content_items c join public.bc_activities a on a.key=c.activity_key " +
  "join bc_editorial.voice_practice_items i on i.id::text=c.payload->>'editorial_item_id' and i.activity_key=c.activity_key and i.version=c.content_version and i.engine_level=c.level " +
  "where c.is_active = true and a.is_active = true and a.voice_capable = true and a.needs_screen = false " +
  "and i.delivery_mode='voice' and i.locale=$1 and c.language in ($1,split_part($1,'-',1)) " +
  "and ((i.scorer_key in ('ordered_tokens','spoken_count','accepted_phrase','numeric_match') and i.max_points=1) or (i.scorer_key='role_responses' and i.scorer_version=3) or (i.scorer_key='engagement_only' and i.max_points=0)) ";

const voiceLines: Record<string, { greeting:string; retry:string; transition:string; closing:string }> = {
  en: { greeting:"Let's begin this short Brain Coach practice.", retry:"Please say your answer once more.", transition:"Here is the next one.", closing:"This practice is complete." },
  es: { greeting:"Empecemos esta práctica breve de Brain Coach.", retry:"Di tu respuesta una vez más, por favor.", transition:"Aquí viene la siguiente.", closing:"Esta práctica ha terminado." },
  de: { greeting:"Beginnen wir mit dieser kurzen Brain-Coach-Übung.", retry:"Bitte sage deine Antwort noch einmal.", transition:"Hier kommt die nächste Aufgabe.", closing:"Diese Übung ist beendet." },
  fr: { greeting:"Commençons cette courte séance Brain Coach.", retry:"Veuillez redire votre réponse.", transition:"Voici la suivante.", closing:"Cette séance est terminée." },
  pt: { greeting:"Vamos começar esta prática breve do Brain Coach.", retry:"Diga a sua resposta mais uma vez, por favor.", transition:"Aqui está a próxima.", closing:"Esta prática terminou." },
};

// Keep the catalogue fingerprint and answer key stable. Context disambiguates
// homonyms; story objects vary without changing quantities or arithmetic.
export function exercisePrompt(activity: string, prompt: string, id: string, language: string) {
  const lang=language.split('-')[0];
  if(activity==='opposites'){
    const cues:Record<string,string>={
      'Which word means the opposite of hard?':'Think about how a cushion feels. Which word means the opposite of hard?',
      'Which word means the opposite of light?':'Think about weight. Which word means the opposite of light?',
      'Which word means the opposite of old?':'Think about a person’s age. Which word means the opposite of old?',
      'Welches Wort ist das Gegenteil von leicht?':'Denken Sie an das Gewicht. Welches Wort ist das Gegenteil von leicht?',
      'Welches Wort ist das Gegenteil von schwer?':'Denken Sie an das Gewicht. Welches Wort ist das Gegenteil von schwer?',
      '¿Qué palabra significa lo contrario de ligero?':'Piensa en el peso. ¿Qué palabra significa lo contrario de ligero?',
      'Quel est le contraire de léger?':'Pensez au poids. Quel est le contraire de léger ?',
      'Qual é o contrário de leve?':'Pense no peso. Qual é o contrário de leve?'
    };
    for(const [lead,cue] of Object.entries(cues))if(prompt.startsWith(lead))return cue+prompt.slice(lead.length);
  }
  if(activity==='remaining_items'){
    const nouns:Record<string,string[]>={
      en:['tickets','books','oranges','postcards','flowers'],
      es:['entradas','revistas','naranjas','postales','flores'],
      de:['Karten','Bücher','Orangen','Postkarten','Blumen'],
      fr:['billets','livres','oranges','cartes postales','fleurs'],
      pt:['bilhetes','livros','limões','postais','ramos de flores']
    };
    const pool=nouns[lang];
    if(pool&&/^[a-f0-9]{8}-/i.test(id)&&/^(There are|Hay|Es gibt|Il y a|Há) \d+ /u.test(prompt)){
      const noun=pool[parseInt(id.slice(0,8),16)%pool.length];
      return prompt.replace(' '+pool[0]+'.',' '+noun+'.');
    }
  }
  return prompt;
}
// `wording` may rephrase the delivered prompt and story questions only. It never
// reaches the scorer, which matches answers by question ID.
export function publicStep(q: Row, index: number, language: string,
  wording: (activity: string, prompt: string, language: string) => string = (_activity, prompt) => prompt) {
  const script = voiceLines[language.split("-")[0]!] ?? voiceLines.en!;
  return { step_index: index, activity_key: q.activity_key, area: q.area, level: q.level, completed: false,
    params: {}, assets: [], content: { id: q.id, content_version: q.content_version, language, payload: {
      prompt: wording(q.activity_key,exercisePrompt(q.activity_key,q.prompt,q.id,language),language), answer_kind: q.scorer_key === "role_responses" ? "questions" : q.scorer_key === "ordered_tokens" ? "digits" : q.scorer_key === "spoken_count" ? "count" : q.scorer_key === "numeric_match" ? "number" : q.scorer_key === "engagement_only" ? "reflection" : "short_answer",
      questions: (q.questions ?? []).map((item: Row) => typeof item?.question === "string"
        ? { ...item, question: wording(q.activity_key, item.question, language) } : item),
      voice_lines: script,
    } } };
}
function publicSession(s: Row) {
  return { id: s.id, program_key: s.metadata.program_key, mode: "voice", language: s.language, device_type: s.device_type, client_result_id: s.client_result_id,
    started_at: new Date(s.started_at).toISOString(), completed_at: s.completed_at ? new Date(s.completed_at).toISOString() : null, abandoned: s.abandoned };
}
const planIds = (s: Row): string[] => s.metadata.voice_content_ids;
const isClosed = (s: Row) => !!s.completed_at || s.abandoned;

export class VoiceSessions {
  constructor(private readonly pool: Pool) {}

  private async transaction<T>(work: (client: PoolClient) => Promise<T>): Promise<T> {
    const client = await this.pool.connect();
    try { await client.query("begin"); const result = await work(client); await client.query("commit"); return result; }
    catch (error) { await client.query("rollback"); throw error; }
    finally { client.release(); }
  }
  private async owned(c: PoolClient, profileId: string, id: string): Promise<Row> {
    if (!uuid.test(id)) throw new VoiceSessionError(404, "Session not found");
    const s = (await c.query("select * from public.bc_sessions where id=$1 and profile_id=$2 and mode='voice' and metadata->>'voice_api'='v1' for update", [id, profileId])).rows[0];
    if (!s) throw new VoiceSessionError(404, "Session not found");
    return s;
  }
  private async question(c: PoolClient, language: string, id: string): Promise<Row> {
    const q = (await c.query(ACTIVE_VOICE_QUESTION_SQL + "and c.id=$2 for share of c,a,i", [language, id])).rows[0];
    if (!q) return conflict("No active released question for this step");
    return q;
  }
  private async current(c: PoolClient, s: Row) {
    if (isClosed(s)) return null;
    const steps = (await c.query("select * from public.bc_session_steps where session_id=$1 order by step_index", [s.id])).rows;
    const pending = steps.find(row => !row.completed);
    const index = pending?.step_index ?? steps.length;
    const id = planIds(s)[index];
    if (!id) return null;
    const q = await this.question(c, s.language, id);
    if (!pending) {
      await c.query("insert into public.bc_session_steps (session_id,step_index,activity_key,area,level,content_item_id,content_version) values ($1,$2,$3,$4,$5,$6,$7)", [s.id,index,q.activity_key,q.area,q.level,q.id,q.content_version]);
    } else if (pending.content_item_id !== q.id || pending.content_version !== q.content_version) return conflict("Served question changed");
    return publicStep(q, index, s.language);
  }

  async start(profileId: string, body: unknown, synthetic = false) {
    const input = voiceStartInput(body);
    return this.transaction(async c => {
      // Serialize starts for this profile, including a retry after a lost response.
      const profile = (await c.query("select id,language,language_preference from public.profiles where id=$1 for update", [profileId])).rows[0];
      if (!profile) throw new VoiceSessionError(404, "Member not found");
      const prior = (await c.query("select * from public.bc_sessions where profile_id=$1 and client_result_id=$2 for update", [profileId,input.clientResultId])).rows[0];
      if (prior) {
        if (prior.mode !== "voice" || prior.metadata?.voice_api !== "v1" || prior.metadata.program_key !== input.programKey || prior.device_type !== input.deviceType) return conflict("client_result_id already bound to another session");
        return { session: publicSession(prior), step: await this.current(c,prior) };
      }
      const enrollment = (await c.query("select mp.id,p.slots from public.bc_member_programs mp join public.bc_programs p on p.key=mp.program_key where mp.profile_id=$1 and mp.program_key=$2 and mp.state='active' and p.is_active = true and p.needs_screen=false for share of mp,p", [profileId,input.programKey])).rows[0];
      if (!enrollment || !Array.isArray(enrollment.slots) || !enrollment.slots.length || enrollment.slots.length > 50) return conflict("No active voice program");
      const locale = market(profile.language_preference,profile.language);
      const ids: string[] = [];
      for (const slot of enrollment.slots) {
        if (slot.kind !== "activity" || typeof slot.activityKey !== "string" || (slot.deliveryMode && slot.deliveryMode !== "voice")) return conflict("Voice program requires explicit voice activity slots");
        const q = (await c.query(ACTIVE_VOICE_QUESTION_SQL +
          "and c.activity_key=$2 and c.level=coalesce($3::int,(select level from public.bc_member_area_levels where profile_id=$4 and area=a.area),1) and not(c.id=any($5::uuid[])) " +
          "and not exists(select from public.bc_sessions s where s.profile_id=$4 and ((s.metadata->'voice_content_ids') ? c.id::text or exists(select from public.bc_session_steps st where st.session_id=s.id and st.content_item_id=c.id))) order by c.id limit 1 for share of c,a,i",
          [locale,slot.activityKey,slot.level ?? null,profileId,ids])).rows[0];
        if (!q) return conflict("No active released question for a voice program slot");
        ids.push(q.id);
      }
      const s = (await c.query("insert into public.bc_sessions(profile_id,member_program_id,mode,channel,source,language,client_result_id,device_type,metadata,is_synthetic) values($1,$2,'voice',$3,'program',$4,$5,$6,$7::jsonb,$8) returning *",
        [profileId,enrollment.id,input.deviceType==="phone"?"phone":"in_app",locale,input.clientResultId,input.deviceType,JSON.stringify({ program_key:input.programKey,voice_api:"v1",voice_content_ids:ids }),synthetic])).rows[0];
      return { session: publicSession(s), step: await this.current(c,s) };
    });
  }

  async score(c: PoolClient, q: Row, body: unknown, { unclearChoices = false } = {}): Promise<Detail[]> {
    const raw = parseVoiceAnswer(body, q);
    const entries = "answers" in raw ? Object.entries(raw.answers) : [["response",raw.answer] as const];
    const details: Detail[] = [];
    for (const [key, value] of entries) {
      if (value === null) { details.push({detail_key:key,status:"skipped",points:0,max_points:1}); continue; }
      if (q.scorer_key === "engagement_only") {
        details.push({detail_key:key,status:"participated",points:0,max_points:0});
        continue;
      }
      // The legacy SQL scorer's parameter is named transcript. Its input here
      // is exclusively a short raw answer, or a full role-id map with other roles null.
      const score = async (candidate: Answer) => {
        const answer = "answers" in raw
          ? JSON.stringify(Object.fromEntries(entries.map(e => [e[0], e[0] === key ? candidate : null] as [string, Answer])))
          : String(candidate);
        return (await c.query("select bc_editorial.voice_rehearsal_score($1::uuid,$2::text) as points",[q.editorial_id,answer])).rows[0]?.points;
      };
      let result: unknown;
      try {
        result = await score(value);
        // A proper name can be transcribed as an ordinary phrase. Accept the
        // complete English homophone only when the reviewed answer is Hugo.
        // Never extract it from a competing or negated answer.
        if (result !== 1 && q.activity_key === "spoken_riddles" && q.scorer_key === "accepted_phrase" &&
            q.locale === "en-GB" && typeof value === "string") {
          const candidate=wholeAnswer(value);
          if (/^(?:you go|hugh go|ugo|yougo|hughgo)$/.test(candidate)) {
            const primary=(await c.query("select answer_key->>'primary' as answer from bc_editorial.voice_practice_items where id=$1 and version=$2",
              [q.editorial_id,q.content_version])).rows[0]?.answer;
            if (typeof primary === "string" && primary.toLowerCase() === "hugo") result=await score(primary);
          }
        }
        // These are natural answers to the opposite of slow. Confirm the
        // released primary answer before accepting a complete synonym.
        if (result !== 1 && q.activity_key === "opposites" && q.scorer_key === "accepted_phrase" &&
            q.locale === "en-GB" && typeof value === "string" && /\bopposite of slow\b/i.test(q.prompt) &&
            /^(?:quick|faster|quickly|speedy|rapid)$/.test(wholeAnswer(value))) {
          const primary=(await c.query("select answer_key->>'primary' as answer from bc_editorial.voice_practice_items where id=$1 and version=$2",
            [q.editorial_id,q.content_version])).rows[0]?.answer;
          if (typeof primary === "string" && primary.toLowerCase() === "fast") result=await score(primary);
        }
        // Keep the full answer authoritative. For unmatched English story details
        // remove only a neutral lead-in; the entire remainder must still match.
        if (result === null && q.scorer_key === "role_responses" && q.activity_key === "immediate_story_recall" &&
            q.locale === "en-GB" && typeof value === "string" && "answers" in raw) {
          const removeOpening = (text: string, openings: string[]) => {
            const lower = text.toLowerCase();
            const opening = openings.find(prefix => lower.startsWith(prefix));
            return opening ? text.slice(opening.length).trim() : "";
          };
          const rest = removeOpening(value.trim(), ["it was ", "it is ", "it's ", "it’s ", "the answer is ",
            "the answer was ", "i think it was ", "i think it is "]);
          if (rest) {
            result = await score(rest);
            const noun = removeOpening(rest, ["a ", "an ", "the "]);
            if (result === null && noun) result = await score(noun);
          }
        }
        // A full spoken detail may include accurate surrounding story context
        // (for example, 'birds in the park'). Only accept a reviewed variant
        // contained in a grounded, ordered phrase from the pinned story itself.
        if (result === null && q.scorer_key === "role_responses" && q.activity_key === "immediate_story_recall" &&
            typeof value === "string" && typeof q.prompt === "string" && typeof q.locale === "string" && "answers" in raw) {
          const phrase = storyContextPhrase(value, q.prompt, q.locale);
          const question = Array.isArray(q.questions) ? q.questions.find(detail => detail.id === key)?.question : undefined;
          // A simple plural can refer to the same recalled object. Keep counts,
          // competing answers and multi-word details on the existing scorer.
          const noun = q.locale === "en-GB" && typeof question === "string" && /^(?:what|which)\b/i.test(question.trim()) &&
              !/^what (?:number|quantity)\b/i.test(question.trim()) && !/\?\s*$/.test(value)
            ? wholeAnswer(value).replace(/^(?:a |an |the )/, "") : "";
          const singular = noun.replace(/s$/, "");
          const regularNoun = /^[a-z]{4,}$/.test(singular) && !/[sxz]$/.test(singular);
          const alternate = regularNoun ? (noun === singular ? singular + "s" : singular) : "";
          if (phrase || alternate) {
            const answerKey = (await c.query(
              "select answer_key from bc_editorial.voice_practice_items where id=$1 and version=$2",
              [q.editorial_id, q.content_version])).rows[0]?.answer_key;
            const detail = Array.isArray(answerKey?.details) ? answerKey.details.find((entry: unknown) => object(entry) && entry.id === key) : undefined;
            const variant = Array.isArray(detail?.variants) ? detail.variants.find((candidate: unknown) =>
              typeof candidate === "string" && (
                (alternate && storyWords(candidate).replace(/^(?:a |an |the )/, "") === alternate) ||
                (phrase && Boolean(storyContextWords(candidate, q.locale)) && (` ${phrase} `).includes(` ${storyContextWords(candidate, q.locale)} `))
              )) : undefined;
            if (typeof variant === "string") result = await score(variant);
          }
        }
      }
      catch { throw new VoiceSessionError(503,"Voice scorer is unavailable"); }
      // These released activities ordinarily complete unmatched answers as
      // zero. The shared choice runner can instead keep unrecognised answers
      // unscored and ask the caller to repeat. Explicit rejected choices still
      // score zero, and no raw speech is persisted.
      if (result === null && (
        (q.scorer_key === "accepted_phrase" && unmatchedAcceptedPhraseIsWrong.has(q.activity_key) &&
          !(unclearChoices && recognisedChoiceRequired.has(q.activity_key)))
        || q.scorer_key === "role_responses"
      )) result = 0;
      if (result === null) details.push({detail_key:key,status:"pending_review",points:0,max_points:1});
      else if (result !== undefined && (Number(result)===0 || Number(result)===1)) details.push({detail_key:key,status:"confirmed",points:Number(result),max_points:1});
      else throw new VoiceSessionError(503,"Voice scorer returned an invalid result");
    }
    return details;
  }

  async record(profileId: string, id: string, index: number, body: unknown, finalize: boolean) {
    if (!Number.isInteger(index) || index < 0 || index >= 50) return invalid("step index is invalid");
    return this.transaction(async c => {
      const s = await this.owned(c,profileId,id);
      const st = (await c.query("select * from public.bc_session_steps where session_id=$1 and step_index=$2 for update",[id,index])).rows[0];
      if (!st || planIds(s)[index] !== st.content_item_id) throw new VoiceSessionError(404,"Step not found");
      if (st.completed) {
        // A lost response after commit can be replayed, even after completion.
        // Never re-grade or mutate a committed step.
        if (!object(body) || Object.keys(body).length!==1 || !object(body.raw_response) || Object.keys(body.raw_response).length!==1) return invalid("Send only raw answers");
        const raw=body.raw_response;
        if (Object.hasOwn(raw,"answer")) answerValue(raw.answer);
        else if (object(raw.answers) && Object.keys(raw.answers).length<=20) Object.values(raw.answers).forEach(answerValue);
        else return invalid("Send only raw answers");
        return { session:publicSession(s),recorded_step:{step_index:index,activity_key:st.activity_key,completed:true},next_step:finalize?await this.current(c,s):null };
      }
      if (isClosed(s)) return conflict("Session is closed");
      const q = await this.question(c,s.language,st.content_item_id);
      const staged = st.raw_response?.voice_details as Detail[] | undefined;
      const details = await this.score(c,q,body);
      // Persist only server-derived outcomes, not the answers or a reversible
      // low-entropy answer fingerprint. A changed outcome cannot replace a staged result.
      if (staged && JSON.stringify(staged.map(d=>[d.detail_key,d.status,d.points,d.max_points])) !== JSON.stringify(details.map(d=>[d.detail_key,d.status,d.points,d.max_points]))) return conflict("Step already has a different staged outcome");
      if (!finalize) {
        if (!staged) await c.query("update public.bc_session_steps set raw_response=$2::jsonb where id=$1",[st.id,JSON.stringify({voice_details:details})]);
        return { session:publicSession(s),recorded_step:{step_index:index,activity_key:st.activity_key,completed:false},next_step:null };
      }
      if (!staged) return conflict("Record the step before its details");
      // One atomic batch: the existing refresh emits a single scored event
      // with the final denominator, rather than a partial event for each detail.
      const written = await c.query("insert into public.bc_step_details(step_id,session_id,detail_key,status,points,max_points,response_mode) select $1,$2,d.detail_key,d.status,d.points,d.max_points,'voice' from jsonb_to_recordset($3::jsonb) as d(detail_key text,status text,points numeric,max_points numeric) on conflict(step_id,detail_key) do nothing returning id,detail_key,status",[st.id,id,JSON.stringify(details)]);
      await c.query("update public.bc_session_steps set duration_seconds=greatest(0,floor(extract(epoch from (clock_timestamp()-created_at)))::integer) where id=$1",[st.id]);
      await c.query("select public.bc_refresh_step_from_details($1::uuid)",[st.id]);
      for (const d of written.rows) if (d.status === "pending_review") await c.query("select public.bc_emit_event($1,$2::uuid,'awaiting_review',$3,$4,$5,clock_timestamp())",["detail:"+d.id+":awaiting",id,index,st.activity_key,st.level]);
      return { session:publicSession(s),recorded_step:{step_index:index,activity_key:st.activity_key,completed:true},next_step:await this.current(c,s) };
    });
  }

  async close(profileId: string, id: string, complete: boolean) {
    return this.transaction(async c => {
      const s = await this.owned(c,profileId,id);
      if (isClosed(s)) {
        if (complete !== !!s.completed_at) return conflict("Session is already closed");
        return {session:publicSession(s)};
      }
      const steps = (await c.query("select area,completed from public.bc_session_steps where session_id=$1 order by step_index",[id])).rows;
      if (complete && (steps.length !== planIds(s).length || steps.some(st=>!st.completed))) return conflict("Cannot complete until every program slot is recorded");
      const closed = (await c.query(complete ? "update public.bc_sessions set completed_at=now(),duration_seconds=greatest(0,floor(extract(epoch from (now()-started_at)))::integer) where id=$1 returning *" : "update public.bc_sessions set abandoned=true,duration_seconds=greatest(0,floor(extract(epoch from (now()-started_at)))::integer) where id=$1 returning *",[id])).rows[0];
      if (complete && s.member_program_id) await c.query("update public.bc_member_programs set sessions_completed=sessions_completed+1 where id=$1",[s.member_program_id]);
      await new Leveller(new PostgresBrainCoachStorage(c as unknown as Pool)).evaluate(profileId,steps.filter(st=>st.completed).map(st=>st.area as Area));
      return {session:publicSession(closed)};
    });
  }
}
