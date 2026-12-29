import { useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { OnboardingChrome } from "@/components/onboarding/OnboardingChrome";
import { useLanguage } from "@/i18n";
import { apiFetch } from "@/lib/queryClient";
import { modulesCopy } from "@/lib/modulesCopy";

/** Opens the Life Book in VYVA OS. The address works once, for one minute. */
export default function LifeBookPage() {
  const navigate = useNavigate();
  const { language } = useLanguage();
  const c = modulesCopy[language] ?? modulesCopy.en;
  const [problem, setProblem] = useState<"" | "own" | "name" | "unavailable">("");
  const started = useRef(false);

  useEffect(() => {
    if (started.current) return;
    started.current = true;
    void (async () => {
      try {
        const reply = await apiFetch("/api/modules/life-book/open", { method: "POST" });
        const body = await reply.json().catch(() => ({}));
        if (reply.ok && typeof body.url === "string") return window.location.replace(body.url);
        if (body.code === "NOT_CHOSEN") return navigate("/settings/modules", { replace: true });
        setProblem(body.code === "STORYTELLER_ONLY" ? "own" : body.code === "NAME_NEEDED" ? "name" : "unavailable");
      } catch {
        setProblem("unavailable");
      }
    })();
  }, [navigate]);

  return (
    <OnboardingChrome>
      <section className="my-auto text-center">
        {problem ? <p role="alert" className="text-[19px]">{c[problem]}</p> : <p role="status" className="text-[19px]">{c.opening}</p>}
      </section>
      {problem && (
        <div className="mt-auto">
          {problem === "name" && (
            <button type="button" className="setup-primary" onClick={() => navigate("/onboarding/profile/basics")}>{c.addName}</button>
          )}
          <button type="button" className={problem === "name" ? "setup-secondary" : "setup-primary"} onClick={() => navigate("/menu")}>{c.back}</button>
        </div>
      )}
    </OnboardingChrome>
  );
}
