import { ArrowLeft, Compass, Mic } from "lucide-react";
import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { useOptionalProfile } from "@/contexts/ProfileContext";
import { useHomeMasterTheme } from "@/hooks/useHomeMasterTheme";
import { useLanguage } from "@/i18n";
import { apiFetch } from "@/lib/queryClient";
import { CANONICAL_MENU_HEADER_CLASS } from "@/design/canonicalMenuTypography";
import {
  defaultJourneySettings, journeyLanguages, journeySettings, journeyTopics, type JourneyChoice, type JourneySettings, type JourneyState,
} from "../../shared/extraordinaryJourneys/settings";
import { VYVA_VOICE_APP_ACTION_EVENT, VYVA_VOICE_FORCE_STOP_EVENT, type VoiceAppAction } from "@/lib/voiceNavigation";
import { journeyCardCopy } from "./HomeExperiencesPreview";

const endpoint = "/api/extraordinary-journeys";
const voiceOwner = "extraordinary-journeys";
const startAction = "voice_journeys_start";
const languages = { en: "English", fr: "Français", es: "Español", de: "Deutsch", pt: "Português" };
const inputStyle = "mt-1 min-h-11 w-full rounded-xl border border-current/20 bg-transparent px-3 py-2";
const primary = "vyva-tap flex min-h-12 w-full items-center justify-center gap-2 rounded-full bg-vyva-purple px-4 py-3 font-semibold text-white disabled:opacity-60";
const secondary = "vyva-tap min-h-12 w-full rounded-full border border-current/20 px-4 py-3 font-semibold disabled:opacity-60";

const translations = {
  en: {
    loading: "Loading journeys…", unavailable: "Extraordinary Journeys is temporarily unavailable.",
    setup: "Choose your preferences", save: "Save preferences", saving: "Saving…", cancel: "Cancel", next: "Continue", back: "Back", summary: "Review your choices", choose: "Choose an adventure",
    adventure: "Which adventure appeals to you?", first: "Where shall we go first?", firstPerson: "Who would you like to meet?", surprise: "VYVA surprises me",
    kinds: { past: "Travel through time", people: "Meet someone", world: "Explore the world", wonders: "Discover wonders" },
    style: "Storytelling", light: "Short and light", rich: "More detail", questions: "Include playful questions",
    avoid: "Subjects to avoid", topics: { war: "War", illness: "Illness", death: "Death", religion: "Religion", politics: "Politics" },
    from: "Start date (optional)", until: "End date (optional)", language: "Journey language",
    startFailed: "The journey could not start. Please try again.", mic: "Allow microphone access to start your journey.",
    dates: "You can’t start a journey today with your current dates.",
    connecting: "Connecting…", end: "End journey", onCall: "Journey in progress", destination: "Remembered for next time",
    latest: "Last journey result", results: { completed: "Completed", paused: "Paused", declined: "Declined", not_started: "Did not start", unknown: "Ended" },
    saveFailed: "Check your preferences and try saving again.",
  },
  fr: {
    loading: "Chargement des voyages…", unavailable: "Les voyages sont momentanément indisponibles.",
    setup: "Choisir mes préférences", save: "Enregistrer mes choix", saving: "Enregistrement…", cancel: "Annuler", next: "Continuer", back: "Retour", summary: "Vérifier mes choix", choose: "Choisir une aventure",
    adventure: "Quelle aventure vous tente ?", first: "Où partons-nous en premier ?", firstPerson: "Qui aimeriez-vous rencontrer ?", surprise: "VYVA me surprend",
    kinds: { past: "Remonter le temps", people: "Rencontrer quelqu’un", world: "Explorer le monde", wonders: "S’émerveiller" },
    style: "Façon de raconter", light: "Court et léger", rich: "Plus de détails", questions: "Inclure des questions ludiques",
    avoid: "Sujets à éviter", topics: { war: "Guerre", illness: "Maladie", death: "Mort", religion: "Religion", politics: "Politique" },
    from: "Date de début (facultative)", until: "Date de fin (facultative)", language: "Langue du voyage",
    startFailed: "Le voyage n’a pas pu démarrer. Vous pouvez réessayer.", mic: "Autorisez le microphone pour commencer votre voyage.",
    dates: "Vous ne pouvez pas partir aujourd’hui avec les dates actuelles.",
    connecting: "Connexion…", end: "Terminer le voyage", onCall: "Voyage en cours", destination: "Mémorisé pour la prochaine fois",
    latest: "Dernier voyage", results: { completed: "Terminé", paused: "En pause", declined: "Refusé", not_started: "Non commencé", unknown: "Clôturé" },
    saveFailed: "Vérifiez vos choix et réessayez.",
  },
  es: {
    loading: "Cargando los viajes…", unavailable: "Los viajes extraordinarios no están disponibles en este momento.",
    setup: "Elegir mis preferencias", save: "Guardar preferencias", saving: "Guardando…", cancel: "Cancelar",
    next: "Continuar", back: "Atrás", summary: "Revisar mis elecciones", choose: "Elija una aventura",
    adventure: "¿Qué aventura le apetece?", first: "¿Adónde vamos primero?", firstPerson: "¿A quién le gustaría conocer?", surprise: "VYVA me sorprende",
    kinds: { past: "Viajar en el tiempo", people: "Conocer a alguien", world: "Explorar el mundo", wonders: "Descubrir maravillas" },
    style: "Estilo de narración", light: "Breve y ligero", rich: "Más detalles", questions: "Incluir preguntas divertidas",
    avoid: "Temas que evitar", topics: { war: "Guerra", illness: "Enfermedad", death: "Muerte", religion: "Religión", politics: "Política" },
    from: "Fecha de inicio (opcional)", until: "Fecha de fin (opcional)", language: "Idioma del viaje",
    startFailed: "No se pudo iniciar el viaje. Inténtelo de nuevo.", mic: "Permita el acceso al micrófono para empezar el viaje.",
    dates: "Con las fechas actuales no puede empezar un viaje hoy.",
    connecting: "Conectando…", end: "Terminar el viaje", onCall: "Viaje en curso", destination: "Guardado para la próxima vez",
    latest: "Último viaje", results: { completed: "Terminado", paused: "En pausa", declined: "Rechazado", not_started: "Sin iniciar", unknown: "Finalizado" },
    saveFailed: "Revise sus preferencias e intente guardarlas de nuevo.",
  },
  de: {
    loading: "Reisen werden geladen…", unavailable: "Außergewöhnliche Reisen sind vorübergehend nicht verfügbar.",
    setup: "Meine Einstellungen wählen", save: "Einstellungen speichern", saving: "Wird gespeichert…", cancel: "Abbrechen",
    next: "Weiter", back: "Zurück", summary: "Auswahl prüfen", choose: "Wählen Sie ein Abenteuer",
    adventure: "Welches Abenteuer reizt Sie?", first: "Wohin reisen wir zuerst?", firstPerson: "Wen möchten Sie treffen?", surprise: "VYVA überrascht mich",
    kinds: { past: "Durch die Zeit reisen", people: "Jemanden treffen", world: "Die Welt entdecken", wonders: "Wunder entdecken" },
    style: "Erzählstil", light: "Kurz und leicht", rich: "Mehr Details", questions: "Spielerische Fragen einbauen",
    avoid: "Themen vermeiden", topics: { war: "Krieg", illness: "Krankheit", death: "Tod", religion: "Religion", politics: "Politik" },
    from: "Startdatum (optional)", until: "Enddatum (optional)", language: "Sprache der Reise",
    startFailed: "Die Reise konnte nicht gestartet werden. Versuchen Sie es erneut.", mic: "Erlauben Sie den Mikrofonzugriff, um zu starten.",
    dates: "Mit den aktuellen Daten können Sie heute keine Reise beginnen.",
    connecting: "Verbindung wird hergestellt…", end: "Reise beenden", onCall: "Reise läuft", destination: "Für das nächste Mal gemerkt",
    latest: "Letzte Reise", results: { completed: "Abgeschlossen", paused: "Pausiert", declined: "Abgelehnt", not_started: "Nicht gestartet", unknown: "Beendet" },
    saveFailed: "Prüfen Sie Ihre Einstellungen und speichern Sie erneut.",
  },
  pt: {
    loading: "A carregar as viagens…", unavailable: "As viagens extraordinárias estão temporariamente indisponíveis.",
    setup: "Escolher as minhas preferências", save: "Guardar preferências", saving: "A guardar…", cancel: "Cancelar",
    next: "Continuar", back: "Voltar", summary: "Rever as minhas escolhas", choose: "Escolha uma aventura",
    adventure: "Que aventura lhe apetece?", first: "Para onde vamos primeiro?", firstPerson: "Quem gostaria de conhecer?", surprise: "A VYVA surpreende-me",
    kinds: { past: "Viajar no tempo", people: "Conhecer alguém", world: "Explorar o mundo", wonders: "Descobrir maravilhas" },
    style: "Estilo da narrativa", light: "Curto e leve", rich: "Mais pormenores", questions: "Incluir perguntas divertidas",
    avoid: "Temas a evitar", topics: { war: "Guerra", illness: "Doença", death: "Morte", religion: "Religião", politics: "Política" },
    from: "Data de início (opcional)", until: "Data de fim (opcional)", language: "Idioma da viagem",
    startFailed: "Não foi possível iniciar a viagem. Tente novamente.", mic: "Permita o acesso ao microfone para iniciar a viagem.",
    dates: "Com as datas atuais não pode iniciar uma viagem hoje.",
    connecting: "A ligar…", end: "Terminar a viagem", onCall: "Viagem em curso", destination: "Guardado para a próxima vez",
    latest: "Última viagem", results: { completed: "Concluída", paused: "Em pausa", declined: "Recusada", not_started: "Não iniciada", unknown: "Terminada" },
    saveFailed: "Reveja as suas preferências e tente guardar novamente.",
  },
  it: {
    loading: "Caricamento dei viaggi…", unavailable: "I viaggi straordinari sono temporaneamente non disponibili.",
    setup: "Scegliere le preferenze", save: "Salva le preferenze", saving: "Salvataggio…", cancel: "Annulla",
    next: "Continua", back: "Indietro", summary: "Rivedere le scelte", choose: "Scelga un’avventura",
    adventure: "Quale avventura le interessa?", first: "Dove andiamo prima?", firstPerson: "Chi le piacerebbe incontrare?", surprise: "VYVA mi sorprende",
    kinds: { past: "Viaggiare nel tempo", people: "Incontrare qualcuno", world: "Esplorare il mondo", wonders: "Scoprire meraviglie" },
    style: "Stile del racconto", light: "Breve e leggero", rich: "Più dettagli", questions: "Includere domande divertenti",
    avoid: "Argomenti da evitare", topics: { war: "Guerra", illness: "Malattia", death: "Morte", religion: "Religione", politics: "Politica" },
    from: "Data di inizio (facoltativa)", until: "Data di fine (facoltativa)", language: "Lingua del viaggio",
    startFailed: "Impossibile iniziare il viaggio. Riprovi.", mic: "Consenta l’accesso al microfono per iniziare il viaggio.",
    dates: "Con le date attuali non può iniziare un viaggio oggi.",
    connecting: "Connessione…", end: "Termina il viaggio", onCall: "Viaggio in corso", destination: "Ricordato per la prossima volta",
    latest: "Ultimo viaggio", results: { completed: "Completato", paused: "In pausa", declined: "Rifiutato", not_started: "Non iniziato", unknown: "Terminato" },
    saveFailed: "Controlli le preferenze e provi a salvarle di nuovo.",
  },
} as const;

type VoiceSession = { endSession(): Promise<void> };
type VoiceStart = {
  signed_url: string;
  dynamic_variables: Record<string, string>;
  conversation_config_override: { agent: { language: JourneySettings["language"] } };
};

function Journeys() {
  const { language, t } = useLanguage();
  const copy = translations[language] ?? translations.en;
  const card = journeyCardCopy[language] ?? journeyCardCopy.en;
  const { isDark } = useHomeMasterTheme();
  const surface = isDark ? "border-white/15 bg-white/5" : "border-[#eadff4] bg-white";
  const [state, setState] = useState<JourneyState | null>();
  const [draft, setDraft] = useState<JourneySettings | null>(null);
  const [step, setStep] = useState<"adventure" | "destination" | "review">("adventure");
  const [chosen, setChosen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [phase, setPhase] = useState<"idle" | "connecting" | "active">("idle");
  const [notice, setNotice] = useState("");
  const stop = useRef<(() => void) | null>(null);
  const refreshTimers = useRef<ReturnType<typeof setTimeout>[]>([]);
  const mounted = useRef(false);
  const refreshVersion = useRef(0);

  const refresh = useCallback(async (signal?: AbortSignal) => {
    const version = ++refreshVersion.current;
    const current = () => mounted.current && !signal?.aborted && version === refreshVersion.current;
    try {
      const response = await apiFetch(endpoint, { signal });
      if (!response.ok) throw new Error("unavailable");
      const data: JourneyState = await response.json();
      if (current()) setState(data);
    } catch {
      if (current()) setState((previous) => previous ?? null);
    }
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    mounted.current = true;
    const end = () => stop.current?.();
    window.addEventListener("pagehide", end);
    void refresh(controller.signal);
    return () => {
      mounted.current = false;
      controller.abort();
      window.removeEventListener("pagehide", end);
      end();
      refreshTimers.current.forEach(clearTimeout);
    };
  }, [refresh]);

  const choiceName = ({ title, labels }: JourneyChoice) => (language === "en" ? undefined : labels?.[language]) ?? title;
  const remembered = state?.choices.find(({ title }) => title === state.nextDestination);
  const firstChoice = state?.choices.find(({ key }) => key === draft?.first_journey);

  async function save(event: FormEvent) {
    event.preventDefault();
    if (!draft || saving || step !== "review") return;
    if (!journeySettings.safeParse(draft).success) return setNotice(copy.saveFailed);
    setSaving(true);
    setNotice("");
    try {
      const response = await apiFetch(`${endpoint}/preferences`, { method: "PUT", body: JSON.stringify(draft) });
      if (!response.ok) throw new Error("save failed");
      const { settings }: { settings: JourneySettings } = await response.json();
      if (!mounted.current) return;
      refreshVersion.current++;
      setState((current) => current && { ...current, settings });
      setDraft(null);
    } catch {
      if (mounted.current) setNotice(copy.saveFailed);
    } finally {
      if (mounted.current) setSaving(false);
    }
  }

  async function start() {
    if (stop.current || !state) return;
    let ended = false;
    let granted = false;
    let voice: VoiceSession | undefined;
    const end = () => {
      if (ended) return;
      ended = true;
      stop.current = null;
      void voice?.endSession().catch(() => undefined);
      if (!mounted.current) return;
      setPhase("idle");
      if (granted) {
        refreshTimers.current.forEach(clearTimeout);
        refreshTimers.current = [0, 2500, 6000, 15000, 30000, 60000]
          .map((delay) => setTimeout(() => void refresh(), delay));
      }
    };
    stop.current = end;
    window.dispatchEvent(new CustomEvent(VYVA_VOICE_FORCE_STOP_EVENT, { detail: { requester: voiceOwner } }));
    setNotice("");
    setPhase("connecting");
    try {
      const mic = await navigator.mediaDevices.getUserMedia({ audio: true });
      mic.getTracks().forEach((track) => track.stop());
    } catch {
      if (!ended) { end(); setNotice(copy.mic); }
      return;
    }
    if (ended) return;
    try {
      const response = await apiFetch(`${endpoint}/session`, { method: "POST" });
      if (!response.ok) {
        const error = await response.json().catch(() => null);
        if (!ended) { end(); setNotice(error?.code === "outside_dates" ? copy.dates : copy.startFailed); }
        return;
      }
      const session: VoiceStart = await response.json();
      granted = true;
      const { Conversation } = await import("@elevenlabs/client");
      if (ended) return;
      voice = await Conversation.startSession({
        connectionType: "websocket",
        signedUrl: session.signed_url,
        dynamicVariables: session.dynamic_variables,
        overrides: session.conversation_config_override,
        onDisconnect: end,
        onError: () => { if (!ended) { end(); setNotice(copy.startFailed); } },
      });
      if (ended) await voice.endSession().catch(() => undefined);
      else setPhase("active");
    } catch {
      if (!ended) { end(); setNotice(copy.startFailed); }
    }
  }

  // Someone who asked for a journey by voice carries on by voice. Opening the page by touch waits for the button.
  const startRef = useRef(start);
  startRef.current = start;
  const ready = Boolean(state);
  const location = useLocation();
  const navigate = useNavigate();
  const askedByVoice = (location.state as { voiceActionId?: string } | null)?.voiceActionId === startAction;
  useEffect(() => {
    if (!ready || !askedByVoice) return;
    navigate(location.pathname, { replace: true, state: null });
    void startRef.current();
  }, [ready, askedByVoice, navigate, location.pathname]);

  useEffect(() => {
    const begin = (event: Event) => {
      if ((event as CustomEvent<VoiceAppAction>).detail?.id !== startAction) return;
      setDraft(null);
      void startRef.current();
    };
    const yieldVoice = (event: Event) => {
      if ((event as CustomEvent<{ requester?: string }>).detail?.requester !== voiceOwner) stop.current?.();
    };
    window.addEventListener(VYVA_VOICE_APP_ACTION_EVENT, begin);
    window.addEventListener(VYVA_VOICE_FORCE_STOP_EVENT, yieldVoice);
    return () => {
      window.removeEventListener(VYVA_VOICE_APP_ACTION_EVENT, begin);
      window.removeEventListener(VYVA_VOICE_FORCE_STOP_EVENT, yieldVoice);
    };
  }, []);

  return (
    <main className={`min-h-[calc(100svh-112px)] ${isDark ? "bg-[#160D1C] text-[#F7F0FF]" : "vyva-light-surface text-[#241C30]"}`}>
      <div className="vyva-home-master-fixed-type mx-auto max-w-[760px] px-4 pb-8 pt-5 sm:px-7">
        <header className="grid grid-cols-[44px_1fr_44px] items-center gap-3">
          <Link to="/menu" aria-label={t("common.back", "Back")} className={`vyva-tap grid size-11 place-items-center rounded-full border ${surface}`}>
            <ArrowLeft size={18} aria-hidden="true" />
          </Link>
          <h1 className={`min-w-0 text-balance text-center [overflow-wrap:anywhere] ${CANONICAL_MENU_HEADER_CLASS}`}>{card.title}</h1>
        </header>

        {state === undefined && <p role="status" className="mt-5 text-center">{copy.loading}</p>}
        {state === null && <p role="status" className="mt-5 text-center">{copy.unavailable}</p>}
        {notice && <p role="alert" className="mt-4 rounded-2xl bg-red-50 px-4 py-3 text-red-900">{notice}</p>}
        {state && !draft && (
          <section className={`mt-5 grid gap-4 rounded-[26px] border p-5 ${surface}`}>
            <div className="flex items-center gap-3"><Compass aria-hidden="true" /> <p>{card.detail}</p></div>
            {state.nextDestination && <p>{copy.destination} <strong className="block">{remembered ? choiceName(remembered) : state.nextDestination}</strong></p>}
            {state.lastResult && <p>{copy.latest} <strong className="block">{copy.results[state.lastResult.status]}</strong></p>}
            {phase !== "idle" && <p role="status">{phase === "connecting" ? copy.connecting : copy.onCall}</p>}
            {phase !== "idle" ? (
              <button type="button" className={primary} onClick={() => stop.current?.()}>{copy.end}</button>
            ) : (
              <button type="button" className={primary} onClick={start}><Mic size={18} aria-hidden="true" />{card.start}</button>
            )}
            {phase === "idle" && <button type="button" className={secondary} onClick={() => {
              setNotice("");
              setDraft(state.settings ?? defaultJourneySettings(language));
              setChosen(Boolean(state.settings));
              setStep("adventure");
            }}>{state.settings ? card.edit : copy.setup}</button>}
          </section>
        )}
        {state && draft && (
          <form onSubmit={save} className={`mt-5 grid gap-4 rounded-[26px] border p-5 ${surface}`}>
            {step === "adventure" && <>
            <label>{copy.adventure}
              <select className={inputStyle} value={chosen ? draft.adventure : ""} onChange={(event) => {
                const adventure = event.target.value as JourneySettings["adventure"];
                setChosen(true);
                if (adventure !== draft.adventure) setDraft({ ...draft, adventure, first_journey: adventure === "surprise" ? null : "surprise" });
              }}>
                <option value="" disabled>{copy.choose}</option>
                {Object.entries(copy.kinds).filter(([key]) => state.choices.some(({ adventure }) => adventure === key))
                  .map(([key, label]) => <option key={key} value={key}>{label}</option>)}
                <option value="surprise">{copy.surprise}</option>
              </select>
            </label>
            <button type="button" className={primary} disabled={!chosen} onClick={() => setStep(draft.adventure === "surprise" ? "review" : "destination")}>{copy.next}</button>
            </>}
            {step === "destination" && <><label>{draft.adventure === "people" ? copy.firstPerson : copy.first}
              <select className={inputStyle} value={draft.first_journey ?? "surprise"} onChange={(event) => setDraft({ ...draft, first_journey: event.target.value })}>
                <option value="surprise">{copy.surprise}</option>
                {state.choices.filter(({ adventure }) => adventure === draft.adventure).map((choice) =>
                  <option key={choice.key} value={choice.key}>{choiceName(choice)}</option>)}
              </select>
            </label>
            <button type="button" className={primary} onClick={() => setStep("review")}>{copy.next}</button>
            <button type="button" className={secondary} onClick={() => setStep("adventure")}>{copy.back}</button>
            </>}
            {step === "review" && <>
            <h2 className="text-xl font-semibold">{copy.summary}</h2>
            <p>{draft.adventure === "surprise" ? copy.surprise : copy.kinds[draft.adventure]}{firstChoice && (
              <strong className="block">{choiceName(firstChoice)}</strong>
            )}</p>
            <fieldset>
              <legend>{copy.avoid}</legend>
              <div className="flex flex-wrap gap-x-4">
                {journeyTopics.map((topic) => <label key={topic} className="inline-flex min-h-11 items-center gap-2">
                  <input type="checkbox" checked={draft.avoid_topics.includes(topic)} onChange={(event) => setDraft({
                    ...draft, avoid_topics: event.target.checked ? [...draft.avoid_topics, topic] : draft.avoid_topics.filter((entry) => entry !== topic),
                  })} />{copy.topics[topic]}
                </label>)}
              </div>
            </fieldset>
            <label>{copy.style}
              <select className={inputStyle} value={draft.detail_level} onChange={(event) => setDraft({ ...draft, detail_level: event.target.value as JourneySettings["detail_level"] })}>
                <option value="light">{copy.light}</option><option value="rich">{copy.rich}</option>
              </select>
            </label>
            <label className="flex min-h-11 items-center gap-2">
              <input type="checkbox" checked={draft.playful_questions} onChange={(event) => setDraft({ ...draft, playful_questions: event.target.checked })} />
              {copy.questions}
            </label>
            <div className="grid gap-4 sm:grid-cols-2">
              <label>{copy.from}<input className={inputStyle} type="date" value={draft.schedule.start_date ?? ""}
                onChange={(event) => setDraft({ ...draft, schedule: { ...draft.schedule, start_date: event.target.value || null } })} /></label>
              <label>{copy.until}<input className={inputStyle} type="date" value={draft.schedule.end_date ?? ""}
                min={draft.schedule.start_date ?? undefined}
                onChange={(event) => setDraft({ ...draft, schedule: { ...draft.schedule, end_date: event.target.value || null } })} /></label>
            </div>
            <label>{copy.language}
              <select className={inputStyle} value={draft.language} onChange={(event) => setDraft({ ...draft, language: event.target.value as JourneySettings["language"] })}>
                {journeyLanguages.map((code) => <option key={code} value={code}>{languages[code]}</option>)}
              </select>
            </label>
            <button type="submit" className={primary} disabled={saving}>{saving ? copy.saving : copy.save}</button>
            <button type="button" className={secondary} disabled={saving} onClick={() => setStep(draft.adventure === "surprise" ? "adventure" : "destination")}>{copy.back}</button>
            </>}
            <button type="button" className={secondary} disabled={saving} onClick={() => { setNotice(""); setDraft(null); }}>{copy.cancel}</button>
          </form>
        )}
      </div>
    </main>
  );
}

export default function ExtraordinaryJourneysPage() {
  const profile = useOptionalProfile();
  if (profile?.isLoading && !profile.profile) return null;
  return <Journeys key={profile?.profile?.profileId ?? "direct"} />;
}
