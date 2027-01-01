import type { PracticeTrend } from "../../shared/exerciseResults";

const labels = {
  en: ["Your practice", "Comparable sessions", "First 5", "Recent", "Higher in the last 3", "Lower in the last 3", "Within your usual range", "Keep practising at this level. We need 5 sessions over at least 3 days.", "Results vary too much to compare.", "Try another session at this level.", "Too long between sessions to compare.", "More practice needed to confirm a pattern."],
  es: ["Tu práctica", "Sesiones comparables", "Primeras 5", "Recientes", "Más alto en las últimas 3", "Más bajo en las últimas 3", "Dentro de tu rango habitual", "Sigue en este nivel. Se necesitan 5 sesiones en al menos 3 días.", "Los resultados varían demasiado para comparar.", "Prueba otra sesión en este nivel.", "Ha pasado demasiado tiempo entre sesiones.", "Hace falta más práctica para confirmar una tendencia."],
  fr: ["Votre pratique", "Séances comparables", "5 premières", "Récentes", "En hausse sur les 3 dernières", "En baisse sur les 3 dernières", "Dans votre plage habituelle", "Continuez à ce niveau. Il faut 5 séances sur au moins 3 jours.", "Résultats trop variables pour une comparaison.", "Essayez une autre séance à ce niveau.", "Séances trop espacées pour comparer.", "Continuez pour confirmer une tendance."],
  pt: ["A sua prática", "Sessões comparáveis", "Primeiras 5", "Recentes", "Acima nas últimas 3", "Abaixo nas últimas 3", "Dentro do seu intervalo habitual", "Continue neste nível. São necessárias 5 sessões em pelo menos 3 dias.", "Os resultados variam demasiado para comparar.", "Experimente outra sessão neste nível.", "Demasiado tempo entre sessões para comparar.", "É preciso mais prática para confirmar uma tendência."],
  de: ["Ihre Übung", "Vergleichbare Einheiten", "Erste 5", "Zuletzt", "In den letzten 3 höher", "In den letzten 3 niedriger", "Im üblichen Bereich", "Üben Sie auf dieser Stufe weiter. Wir brauchen 5 Einheiten an mindestens 3 Tagen.", "Die Ergebnisse schwanken zu stark für einen Vergleich.", "Versuchen Sie eine weitere Einheit auf dieser Stufe.", "Zu viel Zeit zwischen den Einheiten für einen Vergleich.", "Für einen Trend sind weitere Übungen nötig."],
  it: ["La tua pratica", "Sessioni confrontabili", "Prime 5", "Recenti", "Più alto nelle ultime 3", "Più basso nelle ultime 3", "Nella tua fascia abituale", "Continua a questo livello. Servono 5 sessioni in almeno 3 giorni.", "Risultati troppo variabili per un confronto.", "Prova un’altra sessione a questo livello.", "Troppo tempo tra le sessioni per un confronto.", "Serve altra pratica per confermare una tendenza."],
};

export function TrendNote({ trend, locale }: { trend: PracticeTrend; locale: keyof typeof labels }) {
  const [title, sessions, first, recent, higher, lower, within, building, variable, awaiting, stale, wait] = labels[locale];
  const message = { higher, lower, within, building, variable, awaiting, stale,
    isolated: wait, watch: wait, collecting: wait }[trend.status];
  const percent = new Intl.NumberFormat(locale, { style: "percent", maximumFractionDigits: 0 });
  // Remove binary noise (e.g. 0.07 * 100) before rounding upward.
  const wholePercent = (ratio: number) => percent.format(Math.ceil(Number((ratio * 100).toFixed(12))) / 100);
  return (
    <details className="mt-1 text-[16px]">
      <summary className="cursor-pointer py-2 font-semibold">{title} · {message}</summary>
      <p>{sessions} · {trend.sessions}</p>
      {trend.reference != null && trend.recent != null && (
        <div className="mt-2 space-y-3 rounded-2xl bg-purple-400/10 p-3 tabular-nums">
          {[trend.reference, trend.recent].map((value, i) => (
            <div key={i}>
              <p className="mb-1 flex flex-wrap justify-between font-semibold">
                <span>{i === 0 ? first : recent + " (" + trend.recentCount + ")"}</span>
                <span>{wholePercent(value)}</span>
              </p>
              <div aria-hidden="true" className="h-3 overflow-hidden rounded-full bg-purple-300/30">
                <div className={i === 0 ? "h-full rounded-full bg-[#9070d8]" : "h-full rounded-full bg-[#098c89]"}
                  style={{width: value * 100 + "%"}} />
              </div>
            </div>
          ))}
        </div>
      )}
    </details>
  );
}
