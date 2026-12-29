import { useEffect, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { FileUp, Loader2, Mic, Square, Trash2 } from "lucide-react";
import { useNavigate } from "react-router-dom";
import { CanonicalDetailFlowShell, type CanonicalDetailFlowShellContract } from "@/components/CanonicalDetailFlowShell";
import { useLanguage } from "@/i18n";
import { PERSONAL_ADVISOR_COPY, advisorLocale, type PersonalAdvisorCopy } from "@/lib/personalAdvisorCopy";
import { apiFetch } from "@/lib/queryClient";
import {
  ADVISOR_BUDGET_MAX, ADVISOR_COUNTRIES, ADVISOR_LANGUAGES, ADVISOR_NEEDS_MAX, ADVISOR_PRIORITIES, ADVISOR_TOPICS,
  advisorSettingsSchema, hasPersonalNumber,
  type AdvisorComparison, type AdvisorOverview, type AdvisorSessionStart, type AdvisorSettings,
} from "../../shared/personalAdvisor";
import "./personalAdvisor.css";

const QUERY_KEY = ["/api/advisor"];
const LANGUAGE_NAMES = { es: "Español", en: "English", fr: "Français", de: "Deutsch", pt: "Português" };
type Enabled = Extract<AdvisorOverview, { enabled: true }>;
type Copy = { copy: PersonalAdvisorCopy };

async function readCode(response: Response) {
  return ((await response.json().catch(() => ({}))) as { code?: string }).code;
}

function readFile(file: File) {
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(file);
  });
}

function Conversation({ copy, canStart, onEnded }: Copy & { canStart: boolean; onEnded: () => void }) {
  const [state, setState] = useState<"idle" | "connecting" | "listening" | "speaking">("idle");
  const [request, setRequest] = useState("");
  const [notice, setNotice] = useState("");
  const [sessionId, setSessionId] = useState("");
  const [reading, setReading] = useState(false);
  const stop = useRef<() => void>(() => {});
  const file = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const end = () => stop.current();
    window.addEventListener("pagehide", end);
    return () => { window.removeEventListener("pagehide", end); end(); };
  }, []);

  async function start() {
    if (hasPersonalNumber(request)) return setNotice(copy.personalNumber);
    let ended = false;
    let id = "";
    let voice: { endSession(): Promise<void> } | undefined;
    const end = () => {
      if (ended) return;
      ended = true;
      stop.current = () => {};
      setState("idle");
      setSessionId("");
      void voice?.endSession().catch(() => {});
      // The service forgets the letter and the figures as soon as the conversation ends.
      if (id) void apiFetch(`/api/advisor/session/${id}/end`, { method: "POST", keepalive: true }).catch(() => {}).finally(onEnded);
    };
    stop.current = end;
    setNotice("");
    setState("connecting");
    try {
      // Ask for the microphone first, so a refusal does not use up a conversation.
      (await navigator.mediaDevices.getUserMedia({ audio: true })).getTracks().forEach((track) => track.stop());
    } catch {
      end();
      return setNotice(copy.microphone);
    }
    try {
      if (ended) return;
      const response = await apiFetch("/api/advisor/session", { method: "POST", body: JSON.stringify(request.trim() ? { request: request.trim() } : {}) });
      if (!response.ok) {
        const code = await readCode(response);
        end();
        return setNotice(code === "advisor_limit_reached" ? copy.limit : copy.startFailed);
      }
      const session = (await response.json()) as AdvisorSessionStart;
      id = session.session_id;
      const { Conversation: Voice } = await import("@elevenlabs/client");
      if (ended) return void apiFetch(`/api/advisor/session/${id}/end`, { method: "POST" }).catch(() => {});
      voice = await Voice.startSession({
        signedUrl: session.signed_url,
        connectionType: "websocket",
        dynamicVariables: session.dynamic_variables,
        overrides: session.conversation_config_override,
        onDisconnect: end,
        onError: () => { if (!ended) { end(); setNotice(copy.startFailed); } },
        onModeChange: ({ mode }: { mode: string }) => { if (!ended) setState(mode === "speaking" ? "speaking" : "listening"); },
      });
      if (ended) return void voice.endSession().catch(() => {});
      setSessionId(id);
      setState((current) => (current === "connecting" ? "listening" : current));
    } catch {
      end();
      setNotice(copy.startFailed);
    }
  }

  async function addLetter(chosen?: File) {
    if (!chosen || !sessionId) return;
    setReading(true);
    setNotice(copy.reading);
    try {
      const response = await apiFetch(`/api/advisor/session/${sessionId}/document`, { method: "POST", body: JSON.stringify({ image: await readFile(chosen) }) });
      const { status } = response.ok ? (await response.json()) as { status: string } : { status: "failed" };
      setNotice(status === "read" ? copy.letterRead : status === "unreadable" ? copy.letterUnreadable : copy.letterFailed);
    } catch {
      setNotice(copy.letterFailed);
    }
    setReading(false);
  }

  const active = state !== "idle";
  return (
    <section className="advisor-card" aria-labelledby="advisor-title">
      <p id="advisor-title" className="advisor-lead">{copy.intro}</p>
      {canStart ? (
        <>
          {!active && (
            <label className="advisor-field">
              <span>{copy.request}</span>
              <input value={request} maxLength={200} onChange={(event) => setRequest(event.target.value)} aria-describedby="advisor-request-hint" />
              <small id="advisor-request-hint">{copy.requestHint}</small>
            </label>
          )}
          {active && <p className="advisor-state" aria-live="polite">{state === "connecting" ? copy.connecting : state === "speaking" ? copy.speaking : copy.listening}</p>}
          <button type="button" className="advisor-primary" onClick={() => (active ? stop.current() : void start())}>
            {active ? <Square size={20} aria-hidden="true" /> : <Mic size={20} aria-hidden="true" />}
            {active ? copy.stop : copy.start}
          </button>
          {sessionId && (
            <>
              <input ref={file} type="file" hidden accept="image/*,application/pdf" data-testid="advisor-letter"
                onChange={(event) => { void addLetter(event.target.files?.[0]); event.target.value = ""; }} />
              <button type="button" className="advisor-secondary" disabled={reading} onClick={() => file.current?.click()}>
                <FileUp size={20} aria-hidden="true" />{copy.addLetter}
              </button>
            </>
          )}
        </>
      ) : <p className="advisor-note">{copy.notReady}</p>}
      <p role="status" className="advisor-notice">{notice}</p>
      <p className="advisor-help">{copy.noSearch}</p>
      <p className="advisor-help">{copy.boundary}</p>
    </section>
  );
}

function Chips<T extends string>({ label, options, names, value, onChange }: {
  label: string; options: readonly T[]; names: Record<T, string>; value: T[]; onChange: (value: T[]) => void;
}) {
  return (
    <fieldset className="advisor-field">
      <legend>{label}</legend>
      <div className="advisor-chips">
        {options.map((option) => {
          const on = value.includes(option);
          return (
            <button key={option} type="button" aria-pressed={on}
              onClick={() => onChange(on ? value.filter((item) => item !== option) : options.filter((item) => item === option || value.includes(item)))}>
              {names[option]}
            </button>
          );
        })}
      </div>
    </fieldset>
  );
}

function Settings({ copy, initial, locale, onSaved }: Copy & { initial: AdvisorSettings; locale: string; onSaved: (settings: AdvisorSettings) => void }) {
  const [draft, setDraft] = useState(initial);
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState<{ text: string; error: boolean } | null>(null);
  const patch = (change: Partial<AdvisorSettings>) => { setDraft((current) => ({ ...current, ...change })); setNotice(null); };
  const countries = new Intl.DisplayNames([locale], { type: "region" });

  async function save() {
    const parsed = advisorSettingsSchema.safeParse(draft);
    if (!parsed.success) return setNotice({ error: true, text: draft.topics.length ? copy.personalNumber : copy.chooseTopic });
    setSaving(true);
    try {
      const response = await apiFetch("/api/advisor/settings", { method: "PUT", body: JSON.stringify(parsed.data) });
      if (response.ok) {
        onSaved(parsed.data);
        setNotice({ error: false, text: copy.saved });
      } else {
        const code = await readCode(response);
        setNotice({ error: true, text: code === "person_must_agree" ? copy.mustAgree : code === "personal_number" ? copy.personalNumber : copy.saveFailed });
      }
    } catch {
      setNotice({ error: true, text: copy.saveFailed });
    }
    setSaving(false);
  }

  return (
    <section className="advisor-card" aria-labelledby="advisor-settings">
      <h2 id="advisor-settings">{copy.settings}</h2>
      <Chips label={copy.topics} options={ADVISOR_TOPICS} names={copy.topicNames} value={draft.topics} onChange={(topics) => patch({ topics })} />
      <div className="advisor-pair">
        <label className="advisor-field"><span>{copy.language}</span>
          <select value={draft.language} onChange={(event) => patch({ language: event.target.value as AdvisorSettings["language"] })}>
            {ADVISOR_LANGUAGES.map((code) => <option key={code} value={code}>{LANGUAGE_NAMES[code]}</option>)}
          </select>
        </label>
        <label className="advisor-field"><span>{copy.country}</span>
          <select value={draft.country} onChange={(event) => patch({ country: event.target.value as AdvisorSettings["country"] })}>
            {ADVISOR_COUNTRIES.map((code) => <option key={code} value={code}>{code ? countries.of(code) : copy.countryAsk}</option>)}
          </select>
        </label>
      </div>
      <label className="advisor-check">
        <input type="checkbox" checked={draft.remember} aria-describedby="advisor-remember-hint"
          onChange={(event) => patch(event.target.checked ? { remember: true } : { remember: false, budget: "", priorities: [], practicalNeeds: "" })} />
        <span>{copy.remember}</span>
      </label>
      <p id="advisor-remember-hint" className="advisor-help">{copy.rememberHint}</p>
      {draft.remember && (
        <>
          <Chips label={copy.priorities} options={ADVISOR_PRIORITIES} names={copy.priorityNames} value={draft.priorities} onChange={(priorities) => patch({ priorities })} />
          <label className="advisor-field"><span>{copy.budget}</span>
            <input value={draft.budget} maxLength={ADVISOR_BUDGET_MAX} onChange={(event) => patch({ budget: event.target.value })} />
          </label>
          <label className="advisor-field"><span>{copy.needs}</span>
            <textarea rows={3} value={draft.practicalNeeds} maxLength={ADVISOR_NEEDS_MAX} aria-describedby="advisor-needs-hint" onChange={(event) => patch({ practicalNeeds: event.target.value })} />
            <small id="advisor-needs-hint">{copy.needsHint}</small>
          </label>
        </>
      )}
      <button type="button" className="advisor-primary" disabled={saving} onClick={() => void save()}>{saving ? copy.saving : copy.save}</button>
      <p role={notice?.error ? "alert" : "status"} className="advisor-notice" data-error={notice?.error || undefined}>{notice?.text}</p>
    </section>
  );
}

function Comparisons({ copy, items, locale, onRemoved }: Copy & { items: AdvisorComparison[]; locale: string; onRemoved: (id: string) => void }) {
  const [failed, setFailed] = useState(false);
  const money = new Intl.NumberFormat(locale, { style: "currency", currency: "EUR" });
  async function remove(id: string) {
    const response = await apiFetch(`/api/advisor/comparisons/${id}`, { method: "DELETE" }).catch(() => null);
    setFailed(!response || (!response.ok && response.status !== 404));
    if (response && (response.ok || response.status === 404)) onRemoved(id);
  }
  return (
    <section className="advisor-card" aria-labelledby="advisor-comparisons">
      <h2 id="advisor-comparisons">{copy.comparisons}</h2>
      {!items.length && <p className="advisor-note">{copy.noComparisons}</p>}
      {failed && <p role="alert" className="advisor-notice" data-error>{copy.removeFailed}</p>}
      {items.map(({ id, title, createdAt, content: { calculation, questions } }) => (
        <article key={id} className="advisor-comparison">
          <header>
            <div><h3>{title}</h3><time dateTime={createdAt}>{new Date(createdAt).toLocaleDateString(locale)}</time></div>
            <button type="button" aria-label={`${copy.remove}: ${title}`} onClick={() => void remove(id)}><Trash2 size={20} aria-hidden="true" /></button>
          </header>
          <p>{copy.total(calculation.horizon_months)}</p>
          <dl>
            {calculation.options.map((option) => (
              <div key={option.label}>
                <dt>{option.label}{option.price_after_intro_cents !== null && <small>{copy.afterIntro(money.format(option.price_after_intro_cents / 100))}</small>}</dt>
                <dd>{money.format(option.total_cents / 100)}</dd>
              </div>
            ))}
          </dl>
          {questions.length > 0 && <><h4>{copy.questions}</h4><ul>{questions.map((question) => <li key={question}>{question}</li>)}</ul></>}
        </article>
      ))}
    </section>
  );
}

export default function PersonalAdvisorPage() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { language } = useLanguage();
  const locale = advisorLocale(language);
  const copy = PERSONAL_ADVISOR_COPY[locale];
  const { data, isLoading, refetch } = useQuery<AdvisorOverview>({ queryKey: QUERY_KEY, retry: false });
  const update = (change: (current: Enabled) => Enabled) =>
    queryClient.setQueryData<AdvisorOverview>(QUERY_KEY, (current) => (current?.enabled ? change(current) : current));
  const shell: CanonicalDetailFlowShellContract = {
    shellId: "home.production", headerId: "detail.voice-touch", headerTitle: copy.title,
    containerId: "flow.rounded-card", bottomNavId: "home-sos-reports", composer: "hidden",
  };
  return (
    <CanonicalDetailFlowShell shellContract={shell} onBack={() => navigate("/social-rooms/experts")} shellTestId="personal-advisor-screen" contentTestId="personal-advisor-content">
      <div className="advisor-page">
        {isLoading ? (
          <p className="advisor-note" role="status"><Loader2 size={20} className="animate-spin" aria-hidden="true" /> {copy.loading}</p>
        ) : !data ? (
          <section className="advisor-card">
            <p role="alert">{copy.loadFailed}</p>
            <button type="button" className="advisor-primary" onClick={() => void refetch()}>{copy.retry}</button>
          </section>
        ) : data.enabled === false ? (
          <section className="advisor-card"><p>{copy.off}</p></section>
        ) : (
          <>
            <Conversation copy={copy} canStart={data.canStart} onEnded={() => void refetch()} />
            <Settings copy={copy} initial={data.settings} locale={locale} onSaved={(settings) => update((current) => ({ ...current, settings }))} />
            <Comparisons copy={copy} items={data.comparisons} locale={locale}
              onRemoved={(id) => update((current) => ({ ...current, comparisons: current.comparisons.filter((item) => item.id !== id) }))} />
          </>
        )}
      </div>
    </CanonicalDetailFlowShell>
  );
}
