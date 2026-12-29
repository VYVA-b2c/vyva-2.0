import { useNavigate } from "react-router-dom";
import { HeartPulse, CheckCircle2, Sparkles } from "lucide-react";
import { OnboardingChrome } from "@/components/onboarding/OnboardingChrome";
import { useLanguage } from "@/i18n";

import { useQuery } from "@tanstack/react-query";

const ActivationStep = () => {
  const navigate = useNavigate();
  const { t } = useLanguage();

  const { data } = useQuery<{ firstName?: string; preferredName?: string }>({ queryKey: ["/api/profile"] });
  const name = data?.preferredName || data?.firstName;
  return (
    <OnboardingChrome>
      <section className="text-center">
        <div className="setup-halo" data-testid="icon-activation-success"><CheckCircle2 /><Sparkles /></div>
        <h1>{name ? t("onboarding.activation.greeting").replace("{name}", name) : t("onboarding.activation.title")}</h1>
        <p className="mt-3">{t("onboarding.activation.subtitle")}</p>
      </section>
      <div className="setup-panel" data-testid="list-activation-setup">
        <HeartPulse className="shrink-0 text-pink-700" />
        <p>{t("onboarding.activation.items.profile")}</p>
      </div>
      <div className="mt-auto">
        <button
          data-testid="button-activation-complete-profile"
          onClick={() => navigate("/onboarding/profile")}
          className="setup-primary"
        >
          {t("onboarding.activation.completeProfile", "Complete my health profile")}

        </button>
        <button
          data-testid="button-activation-skip-home"
          onClick={() => navigate("/")}
          className="setup-secondary"
        >
          {t("onboarding.activation.later", "I'll do this later")}
        </button>
      </div>
    </OnboardingChrome>
  );
};

export default ActivationStep;
