import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { OnboardingStepLayout } from "@/components/onboarding/OnboardingStepLayout";
import { useLanguage } from "@/i18n";
import { loadModules, saveModules } from "@/lib/modules";
import { modulesCopy } from "@/lib/modulesCopy";
import { LIFE_BOOK, LIFE_BOOK_LANGUAGES, MODULES, type ModuleGroup, type ModuleKey, type ModuleState } from "../../shared/modules";

const groups: ModuleGroup[] = ["health", "connection", "discovery", "everyday"];

/** The same choice in onboarding and, later, in Settings. */
export default function ModulesPage({ onboarding = false }: { onboarding?: boolean }) {
  const navigate = useNavigate();
  const { language } = useLanguage();
  const c = modulesCopy[language] ?? modulesCopy.en;
  const [saved, setSaved] = useState<ModuleState[] | null>(null);
  const [on, setOn] = useState<ModuleKey[]>([]);
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState<"" | "saved" | "error">("");
  const leave = onboarding ? "/onboarding/activation" : "/settings";

  useEffect(() => {
    let active = true;
    void loadModules().then((found) => {
      if (!active) return;
      // Switched off, or unreadable: never hold anyone up here.
      if (!found) return navigate(leave, { replace: true });
      setSaved(found);
      setOn(found.filter((m) => m.on).map((m) => m.key));
    });
    return () => { active = false; };
  }, [leave, navigate]);

  // Someone who already has a Life Book keeps it, and the switch to turn it off, in any language.
  const offered = (key: ModuleKey) =>
    key !== LIFE_BOOK || LIFE_BOOK_LANGUAGES.includes(language) || saved?.some((m) => m.key === key && m.on);
  const toggle = (key: ModuleKey) => {
    setStatus("");
    setOn((now) => (now.includes(key) ? now.filter((k) => k !== key) : [...now, key]));
  };
  const save = async () => {
    setBusy(true);
    setStatus("");
    try {
      const next = await saveModules(on);
      if (onboarding) return navigate(leave);
      setSaved(next);
      setStatus("saved");
    } catch {
      setStatus("error");
    } finally {
      setBusy(false);
    }
  };

  return (
    <OnboardingStepLayout
      title={onboarding ? c.title : c.settingsTitle}
      subtitle={onboarding ? c.intro : c.settingsIntro}
      action={{ testId: "button-modules-save", label: onboarding ? c.next : c.save, savingLabel: c.saving, isSaving: busy, disabled: !saved, onClick: save }}
      back={onboarding ? undefined : { testId: "button-modules-back", onClick: () => navigate(leave) }}
      error={{ testId: "text-modules-error", message: status === "error" ? c.error : null }}
    >
      {saved && groups.map((group) => (
        <section key={group} className="mb-7" aria-labelledby={`modules-${group}`}>
          <h2 id={`modules-${group}`} className="mb-3 text-[20px] font-extrabold text-vyva-text-1">{c.groups[group]}</h2>
          <div className="setup-consents">
            {MODULES.filter((m) => m.group === group && offered(m.key)).map(({ key }) => {
              const [name, detail] = c.modules[key];
              const state = saved.find((m) => m.key === key);
              const chosen = on.includes(key);
              return (
                <div key={key} className="setup-panel" data-testid={`module-${key}`}>
                  <div className="min-w-0 flex-1">
                    <p className="text-[18px] font-bold" id={`module-name-${key}`}>{name}</p>
                    <p className="text-[16px]">{detail}</p>
                    {!state?.path && <p className="text-[16px] font-semibold"><span className="text-vyva-purple">{c.soon}</span></p>}
                    {!onboarding && state?.on && state.path && (
                      <button type="button" className="mt-1 min-h-11 pr-4 text-left text-[17px] font-bold text-vyva-purple underline"
                        aria-label={`${c.open}: ${name}`} onClick={() => navigate(state.path!)}>
                        {c.open}
                      </button>
                    )}
                  </div>
                  <button type="button" role="switch" aria-checked={chosen} aria-labelledby={`module-name-${key}`}
                    disabled={busy} onClick={() => toggle(key)}
                    className={`relative h-7 w-12 flex-shrink-0 rounded-full transition-colors ${chosen ? "bg-vyva-purple" : ""}`}
                    style={chosen ? {} : { background: "#847891" }}>
                    <span className={`absolute top-0.5 h-6 w-6 rounded-full bg-white shadow ${chosen ? "left-[22px]" : "left-0.5"}`} />
                  </button>
                </div>
              );
            })}
          </div>
        </section>
      ))}
      <p role="status" className="text-center font-bold">{status === "saved" ? c.saved : ""}</p>
    </OnboardingStepLayout>
  );
}
