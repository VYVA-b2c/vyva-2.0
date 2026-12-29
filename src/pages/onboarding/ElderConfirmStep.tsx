// src/pages/onboarding/ElderConfirmStep.tsx
import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { queryClient, apiFetch } from "@/lib/queryClient";
import { friendlyError } from "@/lib/apiError";
import { CheckCircle2, UserCheck, Sparkles, ShieldCheck } from "lucide-react";
import { OnboardingChrome } from "@/components/onboarding/OnboardingChrome";
import { useLanguage } from "@/i18n";

export default function ElderConfirmStep() {
  const navigate = useNavigate();
  const { t } = useLanguage();
  const [confirming, setConfirming] = useState(false);
  const [confirmed, setConfirmed] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const { data, isLoading, isError } = useQuery<{
    profile: {
      full_name?: string | null;
      city?: string | null;
      elder_confirmed_at?: string | null;
    } | null;
  }>({
    queryKey: ["/api/onboarding/state"],
  });

  const profile = data?.profile;
  const alreadyConfirmed = !!profile?.elder_confirmed_at || confirmed;

  const handleConfirm = async () => {
    if (confirming) return;
    setConfirming(true);
    setError(null);
    try {
      const res = await apiFetch("/api/onboarding/elder-confirm", {
        method: "POST",
        body: JSON.stringify({}),
      });
      if (!res.ok) {
        setError(await friendlyError(null, res));
        return;
      }
      queryClient.invalidateQueries({ queryKey: ["/api/onboarding/state"] });
      setConfirmed(true);
    } catch (err) {
      setError(await friendlyError(err));
    } finally {
      setConfirming(false);
    }
  };

  if (alreadyConfirmed) {
    return (
      <OnboardingChrome>
        <section className="text-center">
          <div className="setup-halo"><CheckCircle2 /><Sparkles /></div>
          <h1>{t("onboarding.elderConfirm.confirmedTitle")}</h1>
          <p className="mt-3">{t("onboarding.elderConfirm.confirmedSubtitle")}</p>
        </section>
        <button className="setup-primary mt-auto" data-testid="button-elder-confirm-go-consent"
          onClick={() => navigate("/onboarding/consent")}>{t("onboarding.elderConfirm.continueSetup")}</button>
      </OnboardingChrome>
    );
  }

  return (
    <OnboardingChrome>
      <section className="text-center">
        <div className="setup-halo"><UserCheck /><Sparkles /></div>
        <h1>{t("onboarding.elderConfirm.title")}</h1>
        <p className="mt-3">{t("onboarding.elderConfirm.defaultBody")}</p>
      </section>
      {profile?.full_name && <div className="setup-panel">
        <UserCheck className="shrink-0 text-vyva-purple" />
        <div><strong>{profile.full_name}</strong>{profile.city && <p>{profile.city}</p>}</div>
      </div>}
      <p className="setup-note"><ShieldCheck />{t("onboarding.elderConfirm.confirmPrompt")}</p>
      {isError && <p role="alert" className="text-red-700">{t("onboarding.consent.error")}</p>}
      {error && <p role="alert" data-testid="text-elder-confirm-error" className="text-red-700">{error}</p>}
      <div className="mt-auto">
        <button className="setup-primary" data-testid="button-elder-confirm-yes"
          disabled={confirming || isLoading || !profile} onClick={handleConfirm}>
          {t(confirming ? "onboarding.elderConfirm.confirming" : "onboarding.elderConfirm.yesAccount")}
        </button>
        <button className="setup-secondary" data-testid="button-elder-confirm-dismiss"
          onClick={() => navigate("/onboarding/profile")}>{t("onboarding.elderConfirm.reviewFirst")}</button>
      </div>
    </OnboardingChrome>
  );
}
