import React, { useEffect, useRef, useState } from "react";
import { apiFetch } from "@/lib/queryClient";
import { useAuth } from "@/contexts/AuthContext";
import { useBrainCoachNavigate } from "@/hooks/useBrainCoachNavigate";
import { BrainCoachActivityShell } from "@/components/brain/BrainCoachFlowShell";

const languages = {
  en: "English",
  de: "Deutsch",
  es: "Español",
  fr: "Français",
  pt: "Português",
};
const cta = {
  en: [
    "Test only · Results are not saved",
    "Level",
    "Back",
    "Unavailable or expired",
  ],
  de: [
    "Test · Ergebnisse werden nicht gespeichert",
    "Stufe",
    "Zurück",
    "Nicht verfügbar oder abgelaufen",
  ],
  es: [
    "Prueba · No se guardan los resultados",
    "Nivel",
    "Volver",
    "No disponible o caducado",
  ],
  fr: [
    "Test · Résultats non enregistrés",
    "Niveau",
    "Retour",
    "Indisponible ou expiré",
  ],
  pt: [
    "Teste · Os resultados não são guardados",
    "Nível",
    "Voltar",
    "Indisponível ou expirado",
  ],
};
async function request(body) {
  const res = await apiFetch("/api/touch-pilot", {
    method: "POST",
    cache: "no-store",
    body: JSON.stringify(body),
  });
  if (!res.ok) throw Error("Unavailable");
  return res.json();
}
export default function TouchPilot() {
  const { user } = useAuth();
  return user?.id ? <Tester key={user.id} /> : null;
}
function Tester() {
  const navigate = useBrainCoachNavigate();
  const [lang, setLang] = useState(
    languages[navigator.language.slice(0, 2)]
      ? navigator.language.slice(0, 2)
      : "en",
  );
  const [items, setItems] = useState(null),
    [active, setActive] = useState(null),
    [result, setResult] = useState(null),
    [error, setError] = useState(false),
    [busy, setBusy] = useState(false);
  const generation = useRef(0),
    heading = useRef(null);
  const [notice, level, back, fail] = cta[lang];
  useEffect(() => {
    let mounted = true;
    request({ action: "list" })
      .then((x) => {
        if (mounted && Array.isArray(x)) setItems(x);
        else if (mounted) setError(true);
      })
      .catch(() => {
        if (mounted) setError(true);
      });
    return () => {
      mounted = false;
      generation.current++;
    };
  }, []);
  useEffect(() => {
    if (!active || result || error) heading.current?.focus();
  }, [active, result, error]);
  function close() {
    generation.current++;
    setActive(null);
    setResult(null);
    setError(false);
    setBusy(false);
  }
  async function open(id) {
    const n = ++generation.current;
    setBusy(true);
    try {
      const x = await request({ action: "open", id });
      if (n === generation.current) setActive(x);
    } catch {
      if (n === generation.current) setError(true);
    } finally {
      if (n === generation.current) setBusy(false);
    }
  }
  async function score(trace) {
    const n = generation.current;
    const x = await request({
      action: "score",
      id: active.step.content.id,
      proof: active.proof,
      expires: active.expires,
      trace,
    });
    if (n === generation.current) setResult(x);
  }
  return (
    <BrainCoachActivityShell
      title={active?.step.content.payload.title ?? "Problem Solving · Touch"}
      backLabel={back}
      onBack={
        active || (error && items)
          ? close
          : () => navigate("/brain-coach/think")
      }
    >
      <div className="mx-auto max-w-lg p-4 space-y-4" lang={lang}>
        <h2 tabIndex={-1} ref={heading} className="text-center font-semibold">
          {notice}
        </h2>
        {error ? (
          <p role="alert">{fail}</p>
        ) : result ? (
          <div className="space-y-4 text-center">
            <p role="status" className="text-3xl">
              {result.correct} / {result.total}
            </p>
            <button className="min-h-14 w-full underline" onClick={close}>
              {back}
            </button>
          </div>
        ) : active ? (
          <Questions engineStep={active.step} onEngineTrace={score} />
        ) : items ? (
          <>
            <select
              aria-label="Language"
              className="w-full min-h-14 rounded-xl p-3 text-slate-950 bg-white"
              disabled={busy}
              value={lang}
              onChange={(e) => setLang(e.target.value)}
            >
              {Object.entries(languages).map(([k, v]) => (
                <option key={k} value={k}>
                  {v}
                </option>
              ))}
            </select>
            {items
              .filter((i) => i.language === lang)
              .map((i) => (
                <button
                  key={i.id}
                  disabled={busy}
                  className="block rounded-2xl w-full min-h-14 bg-purple-50 p-4 text-purple-950 text-left border border-purple-300"
                  onClick={() => open(i.id)}
                >
                  {i.title} · {level} {i.level} ·{" "}
                  {i.id.split("-").pop().slice(1)}
                </button>
              ))}
          </>
        ) : (
          <p role="status">…</p>
        )}
      </div>
    </BrainCoachActivityShell>
  );
}
function Questions({ engineStep: s, onEngineTrace }) {
  const { rounds, prompt, retry } = s.content.payload;
  const [choices, setChoices] = useState([]);
  const [status, setStatus] = useState("open");
  const pending = useRef(false);
  const heading = useRef(null);
  const retryButton = useRef(null);
  React.useLayoutEffect(() => {
    if (status === "retry") retryButton.current?.focus();
    else if (status === "open") heading.current?.focus();
  }, [status, choices.length]);
  const round = rounds[Math.min(choices.length, rounds.length - 1)];
  async function submit(trace) {
    if (pending.current) return;
    pending.current = true;
    setStatus("saving");
    try {
      await onEngineTrace({
        step_index: s.step_index,
        content_id: s.content.id,
        content_version: s.content.content_version,
        choices: trace,
      });
    } catch {
      pending.current = false;
      setStatus("retry");
    }
  }
  function choose(id) {
    if (status !== "open" || pending.current) return;
    const next = [...choices, { round_id: round.id, choice_id: id }];
    setChoices(next);
    if (next.length === rounds.length) void submit(next);
  }
  return (
    <div
      className="mx-auto w-full max-w-md space-y-4 p-4 text-center text-xl"
      lang={s.content.language}
    >
      <div aria-live="polite" aria-atomic="true">
        <p>
          {Math.min(choices.length + 1, rounds.length)} / {rounds.length}
        </p>
        <h2
          ref={heading}
          tabIndex={-1}
          className="font-semibold [overflow-wrap:anywhere]"
        >
          {round.question ?? prompt}
        </h2>
        {round.series && (
          <p className="text-2xl tabular-nums">{round.series.join(", ")} …</p>
        )}
      </div>
      {status === "retry" ? (
        <button
          type="button"
          className="min-h-14 w-full underline"
          ref={retryButton}
          onClick={() => submit(choices)}
        >
          {retry}
        </button>
      ) : (
        <div className="grid grid-cols-1 gap-3" aria-busy={status === "saving"}>
          {round.choices.map((c) => (
            <button
              type="button"
              key={round.id + ":" + c.id}
              disabled={status !== "open"}
              onClick={() => choose(c.id)}
              className="min-h-14 min-w-0 w-full [overflow-wrap:anywhere] rounded-2xl border-2 border-purple-300 bg-purple-50 p-3 text-purple-950 focus-visible:ring-4 disabled:opacity-60"
            >
              {c.value}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
