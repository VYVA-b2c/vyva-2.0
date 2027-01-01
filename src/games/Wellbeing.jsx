import { useLanguage } from "@/i18n";

const copy = {
  en: ["Your words stay on this screen. You can skip or exit.", "No reviewed activity is available in this language right now.", "Unable to load. Check your connection or sign in again.", "Participation could not be confirmed.", "Record participation and time without a score when I finish. Optional."],
  es: ["Tus palabras se quedan en esta pantalla. Puedes omitir o salir.", "No hay una actividad revisada en este idioma ahora.", "No se pudo cargar. Comprueba la conexión o vuelve a iniciar sesión.", "No se pudo confirmar la participación.", "Registrar participación y tiempo al terminar, sin puntuación. Opcional."],
  de: ["Deine Worte bleiben auf diesem Bildschirm. Du kannst überspringen oder gehen.", "Derzeit ist keine geprüfte Aktivität in dieser Sprache verfügbar.", "Laden fehlgeschlagen. Prüfe deine Verbindung oder melde dich erneut an.", "Teilnahme konnte nicht bestätigt werden.", "Teilnahme und Zeit am Ende ohne Punkte erfassen. Freiwillig."],
  fr: ["Vos mots restent sur cet écran. Vous pouvez passer ou quitter.", "Aucune activité validée dans cette langue pour le moment.", "Chargement impossible. Vérifiez la connexion ou reconnectez-vous.", "Participation non confirmée.", "Enregistrer ma participation et la durée à la fin, sans note. Facultatif."],
  pt: ["As suas palavras ficam neste ecrã. Pode saltar ou sair.", "Não há atividade revista neste idioma de momento.", "Não foi possível carregar. Verifique a ligação ou volte a iniciar sessão.", "Não foi possível confirmar a participação.", "Registar a participação e o tempo no fim, sem pontuação. Opcional."],
  it: ["Le tue parole restano su questa schermata. Puoi saltare o uscire.", "Nessuna attività verificata disponibile in questa lingua al momento.", "Caricamento non riuscito. Controlla la connessione o accedi di nuovo.", "Partecipazione non confermata.", "Registra partecipazione e durata alla fine, senza punteggio. Facoltativo."],
};

export function useWellbeingCopy() {
  const { language } = useLanguage();
  const [privacy, unavailable, retry, unconfirmed, consent] = copy[language] ?? copy.en;
  return { privacy, unavailable, retry, unconfirmed, consent };
}

export function reviewed(row, language, fields) {
  return row?.is_active === true && !row.rejected && row.language === language &&
    !!row.id && Number.isFinite(Date.parse(row.reviewed_at)) &&
    fields.every(key => typeof row[key] === "string" && row[key].trim());
}

// No dictation, network, browser form submission or shared draft storage.
export default function PrivateInput({ value, onChange, onSubmit, placeholder, submitLabel, skipLabel, onSkip, disabled }) {
  const { privacy } = useWellbeingCopy();
  return (
    <div className="space-y-3">
      <p className="text-base text-[#50405b]">{privacy}</p>
      <textarea aria-label={placeholder} placeholder={placeholder} autoComplete="off" spellCheck={false}
        autoCorrect="off" disabled={disabled} maxLength={1000} value={value}
        onChange={event => onChange(event.target.value)}
        style={{ colorScheme: "only light", backgroundColor: "#fff", color: "#241831", WebkitTextFillColor: "currentColor", caretColor: "#5b21b6", borderColor: "#80579c" }}
        className="w-full rounded-xl border-2 p-3 text-lg placeholder:text-[#64566e] placeholder:opacity-100 focus:outline focus:outline-[3px] focus:outline-offset-2 focus:outline-purple-800" />
      <button type="button" className="min-h-14 w-full rounded-full bg-[#6B21A8] p-3 text-xl font-bold text-white disabled:opacity-50"
        disabled={disabled || !value.trim()} onClick={() => onSubmit(value.trim())}>{submitLabel}</button>
      {onSkip && <button type="button" className="min-h-12 px-4 text-lg font-bold text-[#6B21A8] underline"
        disabled={disabled} onClick={onSkip}>{skipLabel}</button>}
    </div>
  );
}

export function ConsentChoice({ checked, onChange }) {
  const { privacy, consent } = useWellbeingCopy();
  return <div className="text-lg">
    <p>{privacy}</p>
    <label className="mt-2 flex min-h-12 items-center gap-3 rounded-xl border p-3">
      <input type="checkbox" className="size-6 shrink-0" checked={checked}
        onChange={event => onChange(event.target.checked)} />
      {consent}
    </label>
  </div>;
}
