import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { Check, ChevronDown, CreditCard, Loader2, Clock3, ExternalLink } from "lucide-react";
import "./settings.css";
import { PhoneFrame } from "@/components/onboarding/PhoneFrame";
import { apiFetch } from "@/lib/queryClient";

type PlanEntitlement = {
  custom_features?: { monthly_minutes?: number };
  voice_assistant?: boolean;
  medication_tracking?: boolean;
  symptom_check?: boolean;
  concierge?: boolean;
  caregiver_dashboard?: boolean;
};

type SubscriptionPlan = {
  plan_id: string;
  name: string;
  description?: string | null;
  price_eur: number;
  price_gbp: number;
  billing_interval?: string | null;
  trial_days?: number | null;
  features?: string[] | null;
  entitlement?: PlanEntitlement | null;
};

type BillingStatus = {
  status: string;
  tier: string;
  trial_days_remaining: number;
  trial_ends_at?: string | null;
  billing_status?: string | null;
  has_billing_account?: boolean;
  plan?: SubscriptionPlan | null;
  minute_allowance?: { allowance_minutes: number; period_end: string } | null;
};

function formatPrice(plan: SubscriptionPlan, currency: "eur" | "gbp") {
  const amount = currency === "gbp" ? plan.price_gbp : plan.price_eur;
  if (!Number.isFinite(amount)) return null;
  return new Intl.NumberFormat("en-GB", {
    style: "currency",
    currency: currency.toUpperCase(),
  }).format(amount / 100);
}

function entitlementLabels(plan: SubscriptionPlan) {
  const ent = plan.entitlement ?? {};
  return [
    ent.voice_assistant ? "Voice assistant" : null,
    ent.medication_tracking ? "Medication tracking" : null,
    ent.symptom_check ? "Symptom checks" : null,
    ent.concierge ? "Concierge" : null,
    ent.caregiver_dashboard ? "Caregiver dashboard" : null,
  ].filter(Boolean) as string[];
}

const isPackage = (plan: SubscriptionPlan) => ["essential", "plus", "premium"].includes(plan.plan_id);

const featureNames: Record<string, string> = {
  companionship: "Companionship",
  brain_training: "Brain Coach",
  daily_checkin: "Daily check-ins",
  medication_mgmt: "Medication tracking",
  vital_scan: "Vital signs scan",
  health_research: "Health research",
  nutrition_coach: "Nutrition Coach",
  safety_agent: "Safety assistant",
  fall_detection: "Fall detection",
  concierge: "Concierge",
  caregiver_alerts: "Caregiver alerts",
  device_triage: "Device support",
  personalised_convos: "Personalised conversations",
};

function dateLabel(value?: string | null) {
  if (!value || !Number.isFinite(Date.parse(value))) return null;
  return new Date(value).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });
}

function priceLabel(plan: SubscriptionPlan, currency: "eur" | "gbp") {
  const price = formatPrice(plan, isPackage(plan) ? "eur" : currency);
  if (!price) return null;
  if (plan.price_eur === 0 && plan.price_gbp === 0) return "No charge";
  return price + " / " + (plan.billing_interval || "month");
}

function PlanFeatures({ plan }: { plan: SubscriptionPlan }) {
  const features = new Set([
    ...(plan.features ?? []).map((key) => featureNames[key] ?? key.replaceAll("_", " ")),
    ...entitlementLabels(plan),
  ]);
  return (
    <div className="space-y-3 pb-3 text-[15px] leading-snug text-vyva-text-2">
      {plan.description && !/^\d+ minutes of VYVA usage per month$/i.test(plan.description) && (
        <p>{plan.description}</p>
      )}
      <ul className="grid gap-2 sm:grid-cols-2">
        {Array.from(features).map((feature) => (
          <li key={feature} className="flex items-start gap-2">
            <Check size={17} aria-hidden className="mt-0.5 shrink-0 text-[#087568]" />
            {feature}
          </li>
        ))}
      </ul>
    </div>
  );
}

function minutes(plan?: SubscriptionPlan) {
  return plan?.entitlement?.custom_features?.monthly_minutes ??
    Number(plan?.description?.match(/^(\d+) minutes of VYVA usage per month$/i)?.[1]);
}

const SubscriptionSettings = () => {
  const navigate = useNavigate();
  const [plans, setPlans] = useState<SubscriptionPlan[]>([]);
  const [status, setStatus] = useState<BillingStatus | null>(null);
  const [currency, setCurrency] = useState<"eur" | "gbp">("eur");
  const [message, setMessage] = useState("");
  const [openingPortal, setOpeningPortal] = useState(false);
  const [loading, setLoading] = useState(true);
  const [loadingPlan, setLoadingPlan] = useState<string | null>(null);

  async function loadBilling() {
    const [plansRes, statusRes] = await Promise.all([
      apiFetch("/api/billing/plans"),
      apiFetch("/api/billing/status"),
    ]);
    const plansData = await plansRes.json().catch(() => ({}));
    const statusData = await statusRes.json().catch(() => ({}));
    if (!plansRes.ok) throw new Error(plansData.error ?? "Could not load plans");
    if (!statusRes.ok) throw new Error(statusData.error ?? "Could not load billing status");
    setPlans(plansData.plans ?? []);
    setStatus(statusData);
  }

  useEffect(() => {
    loadBilling()
      .catch((err) => setMessage(err instanceof Error ? err.message : "Could not load subscription"))
      .finally(() => setLoading(false));
  }, []);

  const current = status?.plan ?? plans.find((plan) => plan.plan_id === status?.tier);
  const alternatives = plans.filter((plan) => plan.plan_id !== status?.tier);
  const showCurrencies = alternatives.some((plan) => !isPackage(plan) && plan.price_gbp > 0);
  const hasSubscription = status?.has_billing_account && (
    !!status.minute_allowance || (status.status === "active" && !!current && current.price_eur > 0) || ["active", "trialing", "past_due", "unpaid"].includes(status.billing_status ?? "")
  );
  const trial = status?.status === "trial";
  const allowance = status?.minute_allowance;
  const trialEnd = dateLabel(status?.trial_ends_at);
  const periodEnd = dateLabel(allowance?.period_end);
  const currentPrice = current && priceLabel(current, "eur");
  const busy = openingPortal || loadingPlan !== null;

  async function manageBilling() {
    setOpeningPortal(true);
    setMessage("");
    try {
      const response = await apiFetch("/api/billing/portal");
      const data = await response.json();
      if (!response.ok || !data.url) throw new Error();
      window.location.assign(data.url);
    } catch {
      setMessage("Couldn’t open billing. Please try again.");
    } finally {
      setOpeningPortal(false);
    }
  }

  async function choosePlan(plan: SubscriptionPlan) {
    setLoadingPlan(plan.plan_id);
    setMessage("");
    try {
      const response = await apiFetch("/api/billing/create-checkout", {
        method: "POST",
        body: JSON.stringify({ plan_id: plan.plan_id, currency: isPackage(plan) ? "eur" : currency }),
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.error ?? "Could not start checkout");
      if (data.url) {
        window.location.href = data.url;
        return;
      }
      await loadBilling();
      setMessage(data.status === "plan_updated" ? "Your plan is active." : "Your trial is active.");
    } catch (err) {
      setMessage(err instanceof Error ? err.message : "Could not choose this plan");
    } finally {
      setLoadingPlan(null);
    }
  }

  return (
    <PhoneFrame layout="settings" className="settings-page" subtitle="Plan & billing" showBack onBack={() => navigate("/settings")}>
      <div className="mx-auto flex w-full max-w-[760px] flex-col gap-3 pb-14">
        {loading && <p role="status" className="p-5 text-center">Loading your plan…</p>}
        {message && (
          <p role="status" className="rounded-2xl border border-vyva-border bg-white p-4 font-semibold">
            {message}
          </p>
        )}
        {status && (
          <>
            <section
              className="rounded-[24px] border border-[#E6D6F9] bg-gradient-to-br from-[#F5EDFF] to-white px-4 pt-3 pb-2 shadow-sm"
              data-testid="banner-subscription-current-plan"
            >
              <div data-testid={current && `card-plan-${current.plan_id}`}>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2 text-[15px] font-bold text-vyva-purple">
                    <CreditCard size={19} aria-hidden /> Current plan
                  </div>
                  <span className="rounded-full bg-white px-3 py-1 text-[14px] font-bold capitalize text-vyva-purple">
                    {trial ? "Trial" : status.status?.replaceAll("_", " ")}
                  </span>
                </div>
                <div className="mt-1 flex flex-wrap items-baseline justify-between gap-x-2">
                  <h2 className="font-display text-[25px] font-semibold capitalize leading-tight" data-testid="text-subscription-current-plan">
                    {current?.name || status.tier || "No plan"}
                  </h2>
                  {currentPrice && (currentPrice !== "No charge" || current?.name !== "Free") && (
                    <p className="text-[15px] font-semibold text-vyva-text-2">
                      {currentPrice !== "No charge" && "List price · "}{currentPrice}
                    </p>
                  )}
                </div>
                {trial && (
                  <p className="mt-1 font-bold text-vyva-purple">
                    {trialEnd ? "Trial ends " + trialEnd : status.trial_days_remaining > 0
                      ? `${status.trial_days_remaining} trial ${status.trial_days_remaining === 1 ? "day" : "days"} left`
                      : "Check your trial status"}
                  </p>
                )}
                {(allowance || !!minutes(current)) && (
                  <div className="mt-2 flex items-start gap-2 text-[15px] leading-snug text-vyva-text-2">
                    <Clock3 size={18} aria-hidden className="mt-0.5 shrink-0 text-vyva-purple" />
                    <div>
                      <p>{allowance ? allowance.allowance_minutes + " minutes included" : minutes(current) + " minutes / month"}</p>
                      {periodEnd && <p>Billing period ends {periodEnd}</p>}
                    </div>
                  </div>
                )}
                {current && (
                  <details className="group mt-2 border-t border-[#E8DCF3]">
                    <summary className="flex min-h-12 list-none items-center justify-between font-bold text-vyva-purple">
                      What’s included <ChevronDown size={19} className="group-open:rotate-180" aria-hidden />
                    </summary>
                    <PlanFeatures plan={current} />
                  </details>
                )}
              </div>
              {status.has_billing_account && (
                <button
                  data-testid="button-billing-portal"
                  className="flex mb-1 min-h-[50px] w-full items-center justify-center gap-2 rounded-full bg-vyva-purple px-4 text-[17px] font-bold text-white disabled:opacity-70"
                  disabled={busy}
                  onClick={manageBilling}
                >
                  Manage billing {openingPortal ? <Loader2 className="animate-spin" size={18} /> : <ExternalLink size={17} aria-hidden />}
                </button>
              )}
            </section>
            {alternatives.length > 0 && (
              <section>
                <p className="mb-3 px-1 text-vyva-text-2">One VYVA subscription covers the services in your plan. Med Manager is included in Essential, Plus and Premium. Your seven-day VYVA trial is shared across eligible services and ends without an automatic charge.</p>
                <h2 className="mb-2 px-1 text-[18px] font-bold">{current ? "Other plans" : "Choose a plan"}</h2>
                {showCurrencies && (
                  <div className="mb-3 flex rounded-full border border-vyva-border bg-white p-1">
                    {(["eur", "gbp"] as const).map((value) => (
                      <button
                        key={value}
                        type="button"
                        aria-pressed={currency === value}
                        disabled={busy}
                        onClick={() => setCurrency(value)}
                        className={`min-h-11 flex-1 rounded-full font-bold ${currency === value ? "bg-vyva-purple text-white" : "text-vyva-text-2"}`}
                      >
                        {value.toUpperCase()}
                      </button>
                    ))}
                  </div>
                )}
                <div className="settings-list divide-y divide-[#EEE6F4]">
                  {alternatives.map((plan) => {
                    const price = priceLabel(plan, currency);
                    const free = plan.price_eur === 0 && plan.price_gbp === 0;
                    return (
                      <details key={plan.plan_id} className="group px-4" data-testid={`card-plan-${plan.plan_id}`}>
                        <summary className="flex min-h-[56px] list-none items-center gap-2 py-2.5">
                          <span className="flex min-w-0 flex-1 flex-wrap items-center justify-between gap-x-2 gap-y-1">
                            <span className="settings-heading">{plan.name}</span>
                            <span className="text-[15px] font-semibold text-vyva-purple">{price ?? "Price unavailable"}</span>
                            {!!minutes(plan) && <span className="basis-full text-[15px] text-vyva-text-2">{minutes(plan)} minutes / month</span>}
                          </span>
                          <ChevronDown size={19} className="shrink-0 text-vyva-purple group-open:rotate-180" aria-hidden />
                        </summary>
                        <PlanFeatures plan={plan} />
                        {hasSubscription ? (
                          <p className="pb-4 text-[15px] font-semibold">Use Manage billing to review changes to your subscription.</p>
                        ) : (
                          <div className="pb-4">
                            {!isPackage(plan) && !!plan.trial_days && <p className="mb-2">{plan.trial_days}-day trial</p>}
                            <button
                              data-testid={`button-subscription-choose-${plan.plan_id}`}
                              className="flex min-h-[52px] w-full items-center justify-center gap-2 rounded-full bg-vyva-purple px-4 text-[17px] font-bold text-white disabled:opacity-60"
                              disabled={busy || !price}
                              onClick={() => choosePlan(plan)}
                            >
                              {loadingPlan === plan.plan_id && <Loader2 size={17} className="animate-spin" />}
                              {free ? "Use " + plan.name : "Choose " + plan.name}
                            </button>
                          </div>
                        )}
                      </details>
                    );
                  })}
                </div>
              </section>
            )}
            {!current && !plans.length && <p>No plans are available right now.</p>}
            {status.has_billing_account && <p className="settings-help text-center">Payments managed by Stripe</p>}
          </>
        )}
      </div>
    </PhoneFrame>
  );
};

export default SubscriptionSettings;
