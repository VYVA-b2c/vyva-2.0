import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { Shield, Lock, Eye } from "lucide-react";
import { OnboardingStepLayout } from "@/components/onboarding/OnboardingStepLayout";
import { apiFetch, queryClient } from "@/lib/queryClient";
import { useLanguage } from "@/i18n";
import { loadModules } from "@/lib/modules";

const CONSENTS = [
  {
    id: "conversation_summary",
    icon: Eye,
    iconBg: "#EDE9FE",
    iconColor: "#6B21A8",
    labelKey: "onboarding.consent.items.conversation.label",
    subKey: "onboarding.consent.items.conversation.sub",
    required: true,
  },
  {
    id: "health_conditions",
    icon: Shield,
    iconBg: "#ECFDF5",
    iconColor: "#0A7C4E",
    labelKey: "onboarding.consent.items.health.label",
    subKey: "onboarding.consent.items.health.sub",
    required: false,
  },
  {
    id: "caregiver_health_alerts",
    icon: Lock,
    iconBg: "#FEF2F2",
    iconColor: "#B91C1C",
    labelKey: "onboarding.consent.items.alerts.label",
    subKey: "onboarding.consent.items.alerts.sub",
    required: false,
  },
];

const DataConsentStep = () => {
  const navigate = useNavigate();
  const { t } = useLanguage();
  const [consents, setConsents] = useState<Record<string, boolean>>({
    conversation_summary: true,
    health_conditions: false,
    caregiver_health_alerts: false,
  });
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const toggle = (id: string, required: boolean) => {
    if (required) return;
    setConsents((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  const handleAgree = async () => {
    if (submitting) return;
    setSubmitting(true);
    setError(null);

    const entries = CONSENTS.filter((c) => consents[c.id]).map((c) => ({
      scope: c.id,
      action: "granted",
      channel: "web_form",
    }));

    try {
      const res = await apiFetch("/api/onboarding/consent", {
        method: "POST",
        body: JSON.stringify({ entries }),
      });

      if (res.status === 403) {
        const body = await res.json().catch(() => ({}));
        if (body?.code === "ELDER_CONFIRMATION_REQUIRED") {
          navigate("/onboarding/elder-confirm");
          return;
        }
        throw new Error("Not authorised");
      }

      if (!res.ok) throw new Error(`Server error ${res.status}`);

      queryClient.invalidateQueries({ queryKey: ["/api/onboarding/state"] });
      navigate((await loadModules()) ? "/onboarding/modules" : "/onboarding/activation");
    } catch {
      setError(t("onboarding.consent.error", "Something went wrong - please try again."));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <OnboardingStepLayout
      action={{
        testId: "button-consent-agree",
        label: t("onboarding.consent.agree", "Agree & continue"),
        savingLabel: t("onboarding.consent.saving", "Saving..."),
        isSaving: submitting,
        disabled: submitting,
        onClick: handleAgree,
      }}
      back={{ testId: "button-consent-back", onClick: () => navigate("/onboarding/channel") }}
      error={{ testId: "text-consent-error", message: error }}
      step={3}
      stepLabel={t("onboarding.consent.stepLabel", "Step 3 of 3")}
      subtitle={t(
        "onboarding.consent.subtitle",
        "VYVA only uses your data to provide care. You can change these choices at any time in Settings.",
      )}
      title={t("onboarding.consent.title", "Your data, your choice")}
    >
      <div
        className="setup-consents"
      >
        {CONSENTS.map((c) => {
          const Icon = c.icon;
          const on = consents[c.id];
          return (
            <div
              key={c.id}
              className="setup-panel"
            >
              <div
                className="flex h-10 w-10 flex-shrink-0 items-center justify-center rounded-[13px]"
                style={{ background: c.iconBg }}
              >
                <Icon size={20} style={{ color: c.iconColor }} />
              </div>
              <div className="min-w-0 flex-1">
                <p className="font-body text-[17px] font-bold text-vyva-text-1">{t(c.labelKey)}</p>
                <p className="font-body text-[16px] text-vyva-text-2">{t(c.subKey)}</p>
                {!c.required && <span className="text-base font-semibold text-vyva-purple">{t("onboarding.consent.optional")}</span>}
                {c.required && (
                  <span className="font-body text-[16px] font-bold text-vyva-purple" data-testid={`text-consent-required-${c.id}`}>
                    {t("onboarding.consent.required", "Required for VYVA to work")}
                  </span>
                )}
              </div>
              {!c.required && <button aria-label={t(c.labelKey)}
                data-testid={`toggle-consent-${c.id}`}
                onClick={() => toggle(c.id, c.required)}
                role="switch"
                aria-checked={on}
                className={`relative h-7 w-12 flex-shrink-0 rounded-full transition-colors ${on ? "bg-vyva-purple" : ""}`}
                style={!on ? { background: "#847891" } : {}}
              >
                <span
                  className={`absolute top-0.5 h-6 w-6 rounded-full bg-white shadow transition-transform ${
                    on ? "left-[22px]" : "left-0.5"
                  }`}
                />
              </button>}
            </div>
          );
        })}
      </div>

      <p className="setup-note">
        {t("onboarding.consent.footer", "Protected under GDPR. We never sell your data.")}
      </p>
    </OnboardingStepLayout>
  );
};

export default DataConsentStep;
