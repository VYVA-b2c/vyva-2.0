import { useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { OnboardingChrome } from "@/components/onboarding/OnboardingChrome";
import { useLanguage } from "@/i18n";
import { useAuth } from "@/contexts/AuthContext";
import { apiFetch } from "@/lib/queryClient";
import { modulesCopy } from "@/lib/modulesCopy";

/** Opens the Life Book in VYVA OS. The address works once, for one minute. */
export default function LifeBookPage() {
  const navigate = useNavigate();
  const { logout } = useAuth();
  const { language } = useLanguage();
  const c = modulesCopy[language] ?? modulesCopy.en;
  const [problem, setProblem] = useState<"" | "own" | "name" | "unavailable" | "expired" | "account">("");
  const started = useRef(false);
  const [switching, setSwitching] = useState(false);
  const switchAccount = async () => {
    setSwitching(true);
    await logout();
    navigate("/login", { replace: true, state: { from: "/life-book" } });
  };

  useEffect(() => {
    if (started.current) return;
    started.current = true;
    void (async () => {
      try {
        const reply = await apiFetch("/api/modules/life-book/open", { method: "POST" });
        const body = await reply.json().catch(() => ({}));
        if (reply.ok && typeof body.url === "string") return window.location.replace(body.url);
        if (reply.status === 401) return setProblem("expired");
        if (body.code === "ACCOUNT_REQUIRED") return setProblem("account");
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
          {(problem === "account" || problem === "expired" || problem === "own") && (
            <button type="button" className="setup-primary" disabled={switching} onClick={switchAccount}>{c.switchAccount}</button>
          )}
          {problem === "unavailable" && (
            <button type="button" className="setup-primary" onClick={() => window.location.reload()}>{c.retry}</button>
          )}
          {problem === "name" && (
            <button type="button" className="setup-primary" onClick={() => navigate("/onboarding/profile/basics")}>{c.addName}</button>
          )}
          <button type="button" className="setup-secondary" disabled={switching} onClick={() => navigate("/menu")}>{c.back}</button>
        </div>
      )}
    </OnboardingChrome>
  );
}
