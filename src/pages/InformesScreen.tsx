import { useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { HomeMasterDetailShell } from "@/components/health/HomeMasterDetailShell";
import { useHomeMasterTheme } from "@/hooks/useHomeMasterTheme";
import { VyvaIcon } from "@/components/brand/VyvaIcon";
import { useQuery } from "@tanstack/react-query";
import {
  Activity,
  AlertTriangle,
  ArrowRight,
  BrainCircuit,
  Calendar,
  Car,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  ChevronLeft,
  ClipboardList,
  Droplets,
  ExternalLink,
  Gauge,
  Heart,
  Mail,
  Pill,
  PhoneCall,
  Send,
  ShieldCheck,
  ShoppingBasket,
  Stethoscope,
  Thermometer,
  Users,
  Wind,
  Zap,
  type LucideIcon,
} from "lucide-react";
import VoiceActionFulfillmentPanel from "@/components/VoiceActionFulfillmentPanel";
import { compactReportRecommendations } from "@/lib/reportRecommendations";
import { resolveSymptomAssessmentPresentation } from "@/design/screenPresentation";
import { PrototypeSymptomAssessmentShell } from "@/pages/HomeNavPrototypeScreens";
import { ReportScreen } from "@/pages/SymptomCheckScreen";
import type { BrainCoachProgress } from "@/lib/brainCoachReport";
import {
  translatedArea,
  hasBrainCoachData,
  strongestBrainCoachDomain,
} from "@/lib/brainCoachReport";
import {
  HealthWizardCard,
  HealthWizardHero,
  HealthWizardSectionLabel,
  HealthWizardShell,
  HealthWizardTopBar,
} from "@/components/health/HealthWizard";
import { getSymptomRecommendationActionKinds, type SymptomRecommendationActionKind } from "@/lib/symptomReportActions";
import type { TriageScanResult } from "../../shared/triageScans";
import { vitalsEvidenceFor } from "../../shared/vitalsEvidence";

type TriageReport = {
  id: string;
  chief_complaint: string;
  symptoms: string[];
  urgency: "urgent" | "routine" | "monitor";
  recommendations: string[];
  disclaimer: string;
  ai_summary: string | null;
  next_step_label: string | null;
  next_step_level: "emergency" | "doctor_today" | "doctor_24_48" | "monitor" | null;
  triage_reasons: string[];
  watch_signs: string[];
  profile_considerations: string[];
  vitals_notes: string[];
  interpretation?: string | null;
  possible_patterns?: Array<{ id: string; label: string; explanation: string; supportingAnswers: string[]; clarifyingSigns: string[] }>;
  uncertainty?: string[];
  reassessment_window?: string | null;
  change_plan_triggers?: string[];
  clinical_handoff?: { summary: string; keyPoints: string[]; questions: string[] } | null;
  scan_results?: TriageScanResult[];
  scan_notes?: string[];
  bpm: number | null;
  respiratory_rate: number | null;
  duration_seconds: number | null;
  created_at: string;
};

type VitalsReading = {
  id: string;
  bpm: number;
  respiratory_rate: number | null;
  recorded_at: string;
};

type SignalReading = {
  signal_type: string;
  value: string | number;
  recorded_at: string;
  source: string;
  context_tag: string | null;
};

type Summary = {
  latestTriage: TriageReport | null;
  latestVitals: VitalsReading | null;
  latestSignals?: SignalReading[];
  todayMeds: { taken: number; total: number; adherencePct: number | null };
};

type VitalsHistory = {
  readings: VitalsReading[];
  signalReadings?: SignalReading[];
};

type ProfileContactsResponse = {
  country?: string | null;
  gpName?: string | null;
  gpPhone?: string | null;
  gpEmail?: string | null;
} | null;

type ReportAction = {
  kind: SymptomRecommendationActionKind | "add_doctor_contact";
  label: string;
  ariaLabel: string;
  Icon: LucideIcon;
  href?: string;
  onClick?: () => void;
};

const cardShell = "rounded-[28px] border border-[#E8DED4] bg-white shadow-[0_12px_30px_rgba(63,45,35,0.07)]";

function urgencyConfig(urgency: TriageReport["urgency"]) {
  if (urgency === "urgent") return { icon: AlertTriangle, bg: "#FEE2E2", text: "#B91C1C", labelBg: "#FEE2E2" };
  if (urgency === "routine") return { icon: AlertTriangle, bg: "#FEF3C7", text: "#B45309", labelBg: "#FFF7ED" };
  return { icon: CheckCircle2, bg: "#D1FAE5", text: "#047857", labelBg: "#ECFDF5" };
}

function formatDate(iso?: string | null): string {
  if (!iso) return "--";
  try {
    return new Date(iso).toLocaleDateString(undefined, {
      day: "numeric",
      month: "short",
      year: "numeric",
    });
  } catch {
    return iso;
  }
}

function formatTime(iso?: string | null): string {
  if (!iso) return "--";
  try {
    return new Date(iso).toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit" });
  } catch {
    return "--";
  }
}

function formatDuration(seconds: number): string {
  if (seconds < 60) return `${seconds}s`;
  const minutes = Math.floor(seconds / 60);
  const rest = seconds % 60;
  return rest > 0 ? `${minutes}m ${rest}s` : `${minutes}m`;
}

const signalConfig: Record<string, { label: string; unit: string; Icon: LucideIcon; bg: string; color: string }> = {
  resting_hr_bpm: { label: "Pulse", unit: "bpm", Icon: Heart, bg: "#FFF1F2", color: "#BE123C" },
  respiratory_rate: { label: "Breathing", unit: "/min", Icon: Wind, bg: "#EFF6FF", color: "#0369A1" },
  oxygen_saturation: { label: "Oxygen", unit: "%", Icon: Wind, bg: "#ECFDF5", color: "#047857" },
  temperature_c: { label: "Temperature", unit: "C", Icon: Thermometer, bg: "#FFF7ED", color: "#B45309" },
  bp_systolic: { label: "BP top", unit: "mmHg", Icon: Gauge, bg: "#F5F3FF", color: "#6B21A8" },
  bp_diastolic: { label: "BP bottom", unit: "mmHg", Icon: Gauge, bg: "#F5F3FF", color: "#6B21A8" },
  glucose_mgdl: { label: "Glucose", unit: "mg/dL", Icon: Droplets, bg: "#ECFEFF", color: "#0E7490" },
  pain_score: { label: "Pain", unit: "/10", Icon: Activity, bg: "#FEF2F2", color: "#B91C1C" },
  energy_level: { label: "Energy", unit: "/10", Icon: Zap, bg: "#FFFBEB", color: "#B45309" },
};

function signalMeta(signalType: string) {
  return signalConfig[signalType] ?? { label: signalType.replace(/_/g, " "), unit: "", Icon: Activity, bg: "#F5F3FF", color: "#6B21A8" };
}

function signalDisplay(reading: SignalReading) {
  const meta = signalMeta(reading.signal_type);
  const numeric = Number(reading.value);
  const value = Number.isFinite(numeric) ? numeric.toString() : String(reading.value ?? "--");
  return `${value}${meta.unit ? ` ${meta.unit}` : ""}`;
}

function sourceLabel(source?: string | null) {
  return vitalsEvidenceFor(source).displayLabel;
}

function LineChart({ values, color }: { values: number[]; color: string }) {
  if (values.length < 2) return null;
  const min = Math.min(...values);
  const max = Math.max(...values);
  const range = max - min || 10;
  const width = 280;
  const height = 64;
  const points = values.map((value, index) => {
    const x = (index / (values.length - 1)) * width;
    const y = height - ((value - min) / range) * (height - 12) - 6;
    return `${x.toFixed(1)},${y.toFixed(1)}`;
  });

  return (
    <svg width="100%" height={height} viewBox={`0 0 ${width} ${height}`} preserveAspectRatio="none" aria-hidden="true">
      <path d={`M ${points.join(" L ")}`} fill="none" stroke={color} strokeWidth={3} strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

function SectionLabel({ children, action }: { children: React.ReactNode; action?: React.ReactNode }) {
  return <HealthWizardSectionLabel action={action}>{children}</HealthWizardSectionLabel>;
}

function EmptyCard({ icon: Icon, title, body }: { icon: typeof ClipboardList; title: string; body: string }) {
  return (
    <HealthWizardCard className="p-5">
      <div className="flex items-start gap-3">
        <div className="flex h-12 w-12 flex-shrink-0 items-center justify-center rounded-[18px] bg-[#F5F3FF] text-[#6B21A8]">
          <Icon size={21} />
        </div>
        <div className="min-w-0">
          <p className="font-body text-[16px] font-bold text-vyva-text-1">{title}</p>
          <p className="mt-1 font-body text-[13px] leading-relaxed text-vyva-text-2">{body}</p>
        </div>
      </div>
    </HealthWizardCard>
  );
}

function sanitizePhoneHref(phone?: string | null): string {
  const raw = phone?.trim();
  if (!raw) return "";
  const normalized = raw.replace(/[^\d+]/g, "");
  return `tel:${normalized || raw}`;
}

function emergencyContactForCountry(country?: string | null) {
  const countryCode = (country ?? "ES").trim().toUpperCase() || "ES";
  const emergencyNumberByCountry: Record<string, string> = {
    ES: "112",
    FR: "112",
    DE: "112",
    IT: "112",
    PT: "112",
    IE: "112",
    GB: "999",
    UK: "999",
    US: "911",
    CA: "911",
    AU: "000",
  };
  const number = emergencyNumberByCountry[countryCode];
  return number ? { label: number, telHref: `tel:${number}` } : null;
}

function reportDoctorNote(report: TriageReport, t: ReturnType<typeof useTranslation>["t"]) {
  return [
    `${t("health.symptomCheck.report.tellMainSymptom", "Main symptom")}: ${report.chief_complaint}`,
    report.symptoms.length ? `${t("health.symptomCheck.report.symptoms", "Symptoms noted")}: ${report.symptoms.join(", ")}` : "",
    report.next_step_label ? `${t("health.symptomCheck.report.nextStep", "Next step")}: ${report.next_step_label}` : "",
    report.triage_reasons?.length ? `${t("health.symptomCheck.report.whyThisStep", "Initial Assessment")}: ${report.triage_reasons.join(" ")}` : "",
    report.interpretation ? `${t("health.symptomCheck.report.whatAnswersMean", "What your answers mean")}: ${report.interpretation}` : "",
    report.possible_patterns?.length ? `${t("health.symptomCheck.report.possibleSituations", "Possible situations")}: ${report.possible_patterns.map((pattern) => `${pattern.label} — ${pattern.explanation}`).join(" ")}` : "",
    report.uncertainty?.length ? `${t("health.symptomCheck.report.whatWeCannotTell", "What we cannot tell")}: ${report.uncertainty.join(" ")}` : "",
    report.reassessment_window ? `${t("health.symptomCheck.report.whenToReassess", "When to reassess")}: ${report.reassessment_window}` : "",
    report.change_plan_triggers?.length ? `${t("health.symptomCheck.report.changePlanIf", "Change the plan if")}: ${report.change_plan_triggers.join(" ")}` : "",
    report.vitals_notes?.length ? `${t("health.symptomCheck.report.vitalsUsed", "Vitals used")}: ${report.vitals_notes.join(" ")}` : "",
    report.scan_notes?.length ? `${t("health.symptomCheck.report.scanNotes", "Scan notes")}: ${report.scan_notes.join(" ")}` : "",
    report.recommendations.length ? `${t("informes.reportDetail.recommendations", "What to do next")}: ${report.recommendations.join(" ")}` : "",
  ].filter(Boolean).join("\n");
}

export function DetailView({ report, onBack }: { report: TriageReport; onBack: () => void }) {
  const { t } = useTranslation();
  const [interactionMode, setInteractionMode] = useState<"touch" | "voice">("touch");
  const { data: profileContacts } = useQuery<ProfileContactsResponse>({
    queryKey: ["/api/profile"],
  });
  const presentation = resolveSymptomAssessmentPresentation("save_share_summary");
  const emergencyContact = emergencyContactForCountry(profileContacts?.country);

  return (
    <PrototypeSymptomAssessmentShell
      interactionMode={interactionMode}
      onInteractionModeChange={setInteractionMode}
      onBack={onBack}
      headerTitle={t("reportUI.check", "Symptom check")}
      shellContract={presentation.shell}
    >
      <div
        className="flex min-h-0 flex-1 flex-col"
        data-testid="symptom-check-shell"
        data-flow-id="health.symptom_assessment"
        data-stage-id="save_share_summary"
        data-registry-scene={presentation.registrySceneId}
        data-voice-presentation-id={presentation.voiceSceneId}
        data-touch-presentation-id={presentation.touchSceneId}
      >
        <ReportScreen
          summary={{
            chiefComplaint: report.chief_complaint,
            symptoms: report.symptoms,
            urgency: report.urgency,
            recommendations: report.recommendations,
            disclaimer: report.disclaimer,
            aiSummary: report.ai_summary ?? undefined,
            nextStepLabel: report.next_step_label ?? undefined,
            nextStepLevel: report.next_step_level ?? undefined,
            triageReasons: report.triage_reasons,
            watchSigns: report.watch_signs,
            profileConsiderations: report.profile_considerations,
            vitalsNotes: report.vitals_notes,
            interpretation: report.interpretation ?? undefined,
            possiblePatterns: report.possible_patterns ?? [],
            uncertainty: report.uncertainty ?? [],
            reassessmentWindow: report.reassessment_window ?? undefined,
            changePlanTriggers: report.change_plan_triggers ?? [],
            clinicalHandoff: report.clinical_handoff ?? undefined,
            scanResults: report.scan_results,
            scanNotes: report.scan_notes,
          }}
          bpm={report.bpm}
          respiratoryRate={report.respiratory_rate}
          durationSeconds={report.duration_seconds}
          reportId={report.id}
          reportSaveState="saved"
          savedReport={report}
          profileContacts={profileContacts}
          careTeamMembers={[]}
          emergencyContact={emergencyContact}
          refinementStatus={{ state: "idle" }}
          fromReports
          onDone={onBack}
        />
      </div>
    </PrototypeSymptomAssessmentShell>
  );
}

function LegacyDetailView({ report, onBack }: { report: TriageReport; onBack: () => void }) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const { data: profileContacts } = useQuery<ProfileContactsResponse>({
    queryKey: ["/api/profile"],
  });
  const cfg = urgencyConfig(report.urgency);
  const UrgencyIcon = cfg.icon;
  const triageReasons = report.triage_reasons ?? [];
  const watchSigns = report.watch_signs ?? [];
  const profileConsiderations = report.profile_considerations ?? [];
  const vitalsNotes = report.vitals_notes ?? [];
  const recommendations = compactReportRecommendations(report.recommendations, {
    max: 4,
    level: report.next_step_level ?? undefined,
  });
  const scanNotes = report.scan_notes ?? [];
  const doctorNote = reportDoctorNote({ ...report, recommendations }, t);
  const gpPhone = profileContacts?.gpPhone?.trim() ?? "";
  const gpEmail = profileContacts?.gpEmail?.trim() ?? "";
  const telHref = sanitizePhoneHref(gpPhone);
  const emergencyContact = emergencyContactForCountry(profileContacts?.country);
  const mailtoHref = gpEmail
    ? `mailto:${gpEmail}?subject=${encodeURIComponent(t("health.symptomCheck.report.actions.emailSubject", "VYVA symptom report"))}&body=${encodeURIComponent(doctorNote)}`
    : "";

  const openDoctorWithContext = () => {
    navigate("/health/doctor", {
      state: {
        autoStartVoice: true,
        latestSymptomReport: doctorNote,
      },
    });
  };

  const openConciergePrefill = (kind: "ride" | "appointment" | "home_care_quote", recommendation: string) => {
    const key = kind === "ride"
      ? "health.symptomCheck.report.actions.ridePrefill"
      : kind === "appointment"
        ? "health.symptomCheck.report.actions.appointmentPrefill"
        : "health.symptomCheck.report.actions.quotePrefill";
    const fallback = kind === "ride"
      ? "Please help me book a safe ride for this health recommendation: {{recommendation}}. Report: {{report}}. Ask me to confirm before booking."
      : kind === "appointment"
        ? "Please help me schedule care for this health recommendation: {{recommendation}}. Report: {{report}}. Ask me to confirm before booking."
        : "Please help me request a quote for someone to stay with me or support me at home: {{recommendation}}. Report: {{report}}. Ask me to confirm before requesting anything.";
    navigate("/concierge", {
      state: {
        conciergePrefill: {
          kind,
          message: t(key, fallback, { recommendation, report: doctorNote }),
          source: "symptom_report",
        },
      },
    });
  };

  const openHydrationOrder = (recommendation: string) => {
    navigate("/concierge/shopping", {
      state: {
        shoppingPrefill: {
          needText: t(
            "health.symptomCheck.report.actions.hydrationPrefill",
            "Hydration support for this health recommendation: {{recommendation}}. Please suggest easy delivery options such as water, oral rehydration salts, or electrolyte drinks.",
            { recommendation, report: doctorNote },
          ),
          category: "groceries",
          priorities: ["delivery", "simplicity"],
        },
      },
    });
  };

  const actionLabels: Record<SymptomRecommendationActionKind, string> = {
    call_emergency: emergencyContact?.telHref
      ? t("health.symptomCheck.report.callEmergencyNumber", "Call {{number}}", { number: emergencyContact.label })
      : t("health.symptomCheck.report.contactEmergencyServices", "Contact emergency services"),
    call_gp: t("health.symptomCheck.report.actions.callGp", "Call GP"),
    email_gp: t("health.symptomCheck.report.actions.emailGp", "Email GP"),
    doctor_help: t("health.symptomCheck.report.actions.doctorHelp", "Doctor help"),
    book_ride: t("health.symptomCheck.report.actions.bookRide", "Find transport"),
    schedule_appointment: t("health.symptomCheck.report.actions.scheduleAppointment", "Appointment"),
    online_order: t("health.symptomCheck.report.actions.onlineOrder", "Online order"),
    request_quote: t("health.symptomCheck.report.actions.requestQuote", "Request quote"),
  };
  const actionIcons: Record<SymptomRecommendationActionKind, LucideIcon> = {
    call_emergency: PhoneCall,
    call_gp: PhoneCall,
    email_gp: Mail,
    doctor_help: Stethoscope,
    book_ride: Car,
    schedule_appointment: Calendar,
    online_order: ShoppingBasket,
    request_quote: ClipboardList,
  };

  const recommendationActions = (recommendation: string): ReportAction[] => {
    const actions = getSymptomRecommendationActionKinds(recommendation, {
      hasEmergencyContact: Boolean(emergencyContact?.telHref),
      hasGpPhone: Boolean(gpPhone),
      hasGpEmail: Boolean(gpEmail),
    }).map((kind): ReportAction => {
      const label = actionLabels[kind];
      const base = {
        kind,
        label,
        ariaLabel: t("health.symptomCheck.report.actions.aria", "{{action}} for: {{recommendation}}", { action: label, recommendation }),
        Icon: actionIcons[kind],
      };
      if (kind === "call_emergency") return { ...base, href: emergencyContact?.telHref };
      if (kind === "call_gp") return { ...base, href: telHref };
      if (kind === "email_gp") return { ...base, href: mailtoHref };
      if (kind === "doctor_help") return { ...base, onClick: openDoctorWithContext };
      if (kind === "book_ride") return { ...base, onClick: () => openConciergePrefill("ride", recommendation) };
      if (kind === "schedule_appointment") return { ...base, onClick: () => openConciergePrefill("appointment", recommendation) };
      if (kind === "online_order") return { ...base, onClick: () => openHydrationOrder(recommendation) };
      return { ...base, onClick: () => openConciergePrefill("home_care_quote", recommendation) };
    }).filter((action) => action.href || action.onClick);

    const hasDoctorAction = actions.some((action) => action.kind === "doctor_help" || action.kind === "call_gp" || action.kind === "email_gp");
    if (hasDoctorAction && !gpPhone && !gpEmail) {
      actions.push({
        kind: "add_doctor_contact",
        label: t("health.symptomCheck.report.addDoctorContact", "Add doctor contact"),
        ariaLabel: t("health.symptomCheck.report.addDoctorContact", "Add doctor contact"),
        Icon: Users,
        onClick: () => navigate("/onboarding/profile/gp"),
      });
    }

    return actions;
  };
  const nextStepActions = report.next_step_label ? recommendationActions(report.next_step_label) : [];

  return (
    <HealthWizardShell contentClassName="pb-10">
      <HealthWizardTopBar
        title={report.chief_complaint}
        kicker={t("informes.reportDetail.title")}
        onBack={onBack}
        backLabel={t("informes.back", "Back")}
      />

      <section className="overflow-hidden rounded-[28px] bg-[#3D0D82] text-white shadow-[0_16px_36px_rgba(91,18,160,0.24)]">
        <div className="relative p-5">
          <div className="absolute -right-12 -top-12 h-40 w-40 rounded-full bg-white/10" />
          <div className="relative flex items-start gap-4">
            <div className="flex h-14 w-14 flex-shrink-0 items-center justify-center rounded-[20px]" style={{ background: "rgba(255,255,255,0.14)" }}>
              <UrgencyIcon size={25} />
            </div>
            <div className="min-w-0 flex-1">
              <span className="inline-flex rounded-full px-3 py-1 font-body text-[12px] font-bold" style={{ background: cfg.bg, color: cfg.text }}>
                {t(`informes.urgency.${report.urgency}`)}
              </span>
              <p className="mt-4 font-body text-[13px] text-white/65">{formatDate(report.created_at)} · {formatTime(report.created_at)}</p>
              {report.ai_summary && (
                <p className="mt-3 font-body text-[16px] font-semibold leading-relaxed text-white">{report.ai_summary}</p>
              )}
            </div>
          </div>
        </div>
      </section>

      <div className="mt-4 grid grid-cols-2 gap-3">
        {report.bpm != null && (
          <div className={`${cardShell} p-4`}>
            <Heart size={18} style={{ color: "#BE123C" }} />
            <p className="mt-3 font-body text-[28px] font-bold leading-none text-vyva-text-1">{report.bpm}<span className="ml-1 text-[13px] text-vyva-text-2">bpm</span></p>
          </div>
        )}
        {report.respiratory_rate != null && (
          <div className={`${cardShell} p-4`}>
            <Wind size={18} style={{ color: "#0369A1" }} />
            <p className="mt-3 font-body text-[28px] font-bold leading-none text-vyva-text-1">{report.respiratory_rate}<span className="ml-1 text-[13px] text-vyva-text-2">breaths/min</span></p>
          </div>
        )}
        {report.duration_seconds != null && report.duration_seconds > 0 && (
          <div className={`${cardShell} p-4`}>
            <ClipboardList size={18} style={{ color: "#6B21A8" }} />
            <p className="mt-3 font-body text-[18px] font-bold leading-tight text-vyva-text-1">{formatDuration(report.duration_seconds)}</p>
          </div>
        )}
      </div>

      {report.symptoms.length > 0 && (
        <section className={`${cardShell} mt-4 p-5`}>
          <p className="mb-3 font-body text-[13px] font-bold uppercase tracking-[0.12em] text-vyva-text-2">
            {t("informes.reportDetail.symptoms")}
          </p>
          <div className="flex flex-wrap gap-2">
            {report.symptoms.map((symptom) => (
              <span key={symptom} className="rounded-full bg-[#F5F3FF] px-3 py-2 font-body text-[13px] font-bold text-[#6B21A8]">
                {symptom}
              </span>
            ))}
          </div>
        </section>
      )}

      {(report.next_step_label || triageReasons.length > 0) && (
        <section className={`${cardShell} mt-4 p-5`} data-testid="report-detail-next-step">
          <div className="mb-4 flex items-start gap-3">
            <span className="flex h-11 w-11 flex-shrink-0 items-center justify-center rounded-[16px] bg-[#ECFDF5] text-[#047857]">
              <ArrowRight size={21} />
            </span>
            <div className="min-w-0">
              <p className="font-body text-[13px] font-bold uppercase tracking-[0.12em] text-vyva-text-2">
                {t("informes.reportDetail.nextStep", "Next step")}
              </p>
              {report.next_step_label && (
                <p className="mt-1 font-body text-[21px] font-black leading-tight text-vyva-text-1">
                  {report.next_step_label}
                </p>
              )}
            </div>
          </div>
          {triageReasons.length > 0 && (
            <div className="rounded-[20px] bg-[#F5F3FF] p-4 text-[#6B21A8]">
              <p className="font-body text-[12px] font-extrabold uppercase tracking-[0.1em]">
                {t("informes.reportDetail.whyThisStep", "Initial Assessment")}
              </p>
              <ul className="mt-3 grid gap-2">
                {triageReasons.slice(0, 3).map((reason, index) => (
                  <li key={`${index}-${reason}`} className="font-body text-[15px] font-bold leading-snug text-vyva-text-1">
                    {reason}
                  </li>
                ))}
              </ul>
            </div>
          )}
          {nextStepActions.length ? (
            <div className="mt-4 grid gap-2 sm:grid-cols-2" data-testid="report-detail-next-step-actions">
              {nextStepActions.map((action, index) => {
                const ActionIcon = action.Icon;
                const className = "vyva-tap inline-flex min-h-[50px] items-center justify-center gap-2 rounded-[17px] border border-[#E7DCF8] bg-white px-4 py-3 text-center font-body text-[14px] font-black leading-tight text-vyva-purple shadow-sm";
                if (action.href) {
                  return (
                    <a
                      key={`${action.kind}-${index}`}
                      href={action.href}
                      aria-label={action.ariaLabel}
                      data-testid={`button-report-detail-next-step-action-${index}-${action.kind}`}
                      className={className}
                    >
                      <ActionIcon size={18} />
                      <span>{action.label}</span>
                    </a>
                  );
                }
                return (
                  <button
                    key={`${action.kind}-${index}`}
                    type="button"
                    onClick={action.onClick}
                    aria-label={action.ariaLabel}
                    data-testid={`button-report-detail-next-step-action-${index}-${action.kind}`}
                    className={className}
                  >
                    <ActionIcon size={18} />
                    <span>{action.label}</span>
                  </button>
                );
              })}
            </div>
          ) : null}
        </section>
      )}

      {recommendations.length > 0 && (
        <section className={`${cardShell} mt-4 p-5`}>
          <p className="mb-4 font-body text-[13px] font-bold uppercase tracking-[0.12em] text-vyva-text-2">
            {t("informes.reportDetail.recommendations", "What to do next")}
          </p>
          <ol className="flex flex-col gap-3">
            {recommendations.map((recommendation, index) => {
              const actions = recommendationActions(recommendation);
              return (
                <li key={`${index}-${recommendation}`} className="rounded-[20px] bg-[#FFFCF8] p-3">
                  <div className="flex items-start gap-3">
                    <span className="flex h-7 w-7 flex-shrink-0 items-center justify-center rounded-full bg-[#6B21A8] font-body text-[12px] font-bold text-white">
                      {index + 1}
                    </span>
                    <span className="pt-1 font-body text-[15px] leading-relaxed text-vyva-text-1">{recommendation}</span>
                  </div>
                  {actions.length ? (
                    <div className="mt-3 grid gap-2 sm:grid-cols-2" data-testid={`report-detail-actions-${index}`}>
                      {actions.map((action) => {
                        const ActionIcon = action.Icon;
                        const className = "vyva-tap inline-flex min-h-[48px] items-center justify-center gap-2 rounded-[16px] border border-[#E7DCF8] bg-white px-4 py-3 text-center font-body text-[14px] font-black leading-tight text-vyva-purple shadow-sm";
                        if (action.href) {
                          return (
                            <a
                              key={action.kind}
                              href={action.href}
                              aria-label={action.ariaLabel}
                              data-testid={`button-report-detail-action-${index}-${action.kind}`}
                              className={className}
                            >
                              <ActionIcon size={18} />
                              <span>{action.label}</span>
                            </a>
                          );
                        }
                        return (
                          <button
                            key={action.kind}
                            type="button"
                            onClick={action.onClick}
                            aria-label={action.ariaLabel}
                            data-testid={`button-report-detail-action-${index}-${action.kind}`}
                            className={className}
                          >
                            <ActionIcon size={18} />
                            <span>{action.label}</span>
                          </button>
                        );
                      })}
                    </div>
                  ) : null}
                </li>
              );
            })}
          </ol>
        </section>
      )}

      {(watchSigns.length > 0 || profileConsiderations.length > 0 || vitalsNotes.length > 0 || scanNotes.length > 0) && (
        <section className={`${cardShell} mt-4 p-5`}>
          {watchSigns.length > 0 && (
            <div>
              <p className="font-body text-[13px] font-bold uppercase tracking-[0.12em] text-[#9A3412]">
                {t("informes.reportDetail.watchSigns", "Watch for")}
              </p>
              <ul className="mt-3 grid gap-2">
                {watchSigns.slice(0, 3).map((sign, index) => (
                  <li key={`${index}-${sign}`} className="font-body text-[15px] font-bold leading-snug text-vyva-text-1">
                    {sign}
                  </li>
                ))}
              </ul>
            </div>
          )}
          {[...profileConsiderations, ...vitalsNotes, ...scanNotes].length > 0 && (
            <div className={watchSigns.length > 0 ? "mt-5 border-t border-[#EADFD5] pt-5" : ""}>
              <p className="font-body text-[13px] font-bold uppercase tracking-[0.12em] text-[#6B21A8]">
                {t("informes.reportDetail.contextUsed", "What VYVA considered")}
              </p>
              <ul className="mt-3 grid gap-2">
                {[...profileConsiderations, ...vitalsNotes, ...scanNotes].slice(0, 6).map((note, index) => (
                  <li key={`${index}-${note}`} className="font-body text-[15px] font-bold leading-snug text-vyva-text-1">
                    {note}
                  </li>
                ))}
              </ul>
            </div>
          )}
        </section>
      )}

      {report.disclaimer && (
        <section className="mt-4 rounded-[22px] border border-[#FED7AA] bg-[#FFFBEB] p-4">
          <p className="font-body text-[12px] leading-relaxed text-[#92400E]">{report.disclaimer}</p>
        </section>
      )}

      <button
        data-testid="button-report-detail-chat"
        onClick={openDoctorWithContext}
        className="vyva-primary-action mt-5 w-full"
      >
        <Stethoscope size={18} />
        {t("informes.reportDetail.chatCta")}
      </button>
    </HealthWizardShell>
  );
}

function uniqueReportActions(actions: ReportAction[]) {
  const seen = new Set<string>();
  return actions.filter((action) => {
    if (seen.has(action.kind)) return false;
    seen.add(action.kind);
    return true;
  });
}

function ReportGlyph({ icon, color = "bg-[#F4EFFF]" }: { icon: LucideIcon; color?: string }) {
  return (
    <span className={`grid size-11 shrink-0 place-items-center rounded-full ${color}`} aria-hidden="true">
      <VyvaIcon icon={icon} size={25} accent="spark" />
    </span>
  );
}

function Trend({ title, unit, values, color }: { title: string; unit: string; values: number[]; color: string }) {
  const { t } = useTranslation();
  return (
    <div className="space-y-2 py-2">
      <div className="flex flex-wrap items-baseline justify-between gap-1">
        <h3 className="text-[17px] font-bold">{title}</h3>
        <span className="text-[15px] opacity-80">{t("informes.trends.readings", { count: values.length })}</span>
      </div>
      <LineChart values={values} color={color} />
      <div className="flex flex-wrap justify-between gap-1 text-[15px] font-semibold">
        <span>{t("informes.trends.min")} {Math.min(...values)} {unit}</span>
        <span>{t("informes.trends.max")} {Math.max(...values)} {unit}</span>
      </div>
    </div>
  );
}

const reportRow = "flex min-h-[80px] w-full cursor-pointer list-none items-center gap-3 px-4 py-3 text-left leading-tight [&::-webkit-details-marker]:hidden";
const rowTitle = "block text-[19px] font-bold";
const rowSummary = "mt-1 block text-[16px] font-medium leading-snug opacity-85";
const primaryAction = "vyva-tap flex min-h-[52px] w-full items-center justify-center gap-2 rounded-full bg-[#6B21A8] px-4 py-2 text-center text-[17px] font-bold text-white";

export function InformesMain() {
  const { t, i18n } = useTranslation();
  const navigate = useNavigate();
  const { isDark } = useHomeMasterTheme();
  const { id: selectedReportId } = useParams<{ id?: string }>();
  const shortDate = (iso: string) => {
    const date = new Date(iso);
    if (!Number.isFinite(date.getTime())) return "—";
    return date.toLocaleDateString(i18n?.resolvedLanguage, {
      day: "numeric", month: "short", year: date.getFullYear() === new Date().getFullYear() ? undefined : "numeric",
    });
  };

  const { data: summary, isLoading: summaryLoading, refetch: refetchSummary } = useQuery<Summary>({
    queryKey: ["/api/reports/summary"],
  });
  const { data: vitalsHistory } = useQuery<VitalsHistory>({
    queryKey: ["/api/reports/vitals/history"],
  });
  const { data: brainCoachProgress, isLoading: loadingProgress, isError: progressError } = useQuery<BrainCoachProgress>({
    queryKey: ["/api/games/progress"],
    retry: false,
  });
  const { data: profileContacts } = useQuery<ProfileContactsResponse>({
    queryKey: ["/api/profile"],
  });
  const { data: directReport, isLoading: directLoading, isError: directError } = useQuery<TriageReport>({
    queryKey: [`/api/reports/triage/${selectedReportId}`],
    enabled: !!selectedReportId,
    retry: 1,
  });

  const handleBack = () => {
    navigate("/informes");
  };

  const handleOverviewBack = () => {
    navigate("/health");
  };

  const signalHistory = vitalsHistory?.signalReadings ?? [];
  const signalHistoryValues = (signalType: string) =>
    signalHistory
      .filter((reading) => reading.signal_type === signalType)
      .map((reading) => Number(reading.value))
      .filter(Number.isFinite);
  const oldRespValues = vitalsHistory?.readings
    ?.filter((reading) => reading.respiratory_rate != null)
    .map((reading) => reading.respiratory_rate!) ?? [];
  const oldBpmValues = vitalsHistory?.readings?.map((reading) => reading.bpm) ?? [];
  const respSignalValues = signalHistoryValues("respiratory_rate");
  const bpmSignalValues = signalHistoryValues("resting_hr_bpm");
  const respValues = respSignalValues.length >= 2 ? respSignalValues : oldRespValues;
  const bpmValues = bpmSignalValues.length >= 2 ? bpmSignalValues : oldBpmValues;
  const hasRespHistory = respValues.length >= 2;
  const hasBpmHistory = bpmValues.length >= 2;
  const latestSignals = summary?.latestSignals ?? [];
  const primarySignal = latestSignals[0] ?? null;
  const pendingMeds = summary?.todayMeds.total ? Math.max(summary.todayMeds.total - summary.todayMeds.taken, 0) : 0;
  const brainCoachHasProgress = hasBrainCoachData(brainCoachProgress);
  const showFirstGame = !loadingProgress && !progressError && !brainCoachHasProgress;
  const brainCoachSummary = brainCoachProgress?.summary;
  const brainCoachStrongestDomain = strongestBrainCoachDomain(brainCoachProgress);
  const latestTriage = summary?.latestTriage ?? null;
  const latestDoctorNote = latestTriage ? reportDoctorNote(latestTriage, t) : "";
  const latestVitals = summary?.latestVitals ?? null;
  const latestVitalsNeedReview = Boolean(latestVitals && (latestVitals.bpm < 55 || latestVitals.bpm > 100 || (latestVitals.respiratory_rate != null && (latestVitals.respiratory_rate < 12 || latestVitals.respiratory_rate > 24))));
  const vitalsContext = latestVitals
    ? t(
      "informes.actions.vitalsContext",
      "Latest VYVA vitals: pulse {{bpm}} bpm{{resp}}. Please help me decide the safest next step.",
      {
        bpm: latestVitals.bpm,
        resp: latestVitals.respiratory_rate != null ? `, breathing ${latestVitals.respiratory_rate}/min` : "",
      },
    )
    : "";
  const medicationContext = summary?.todayMeds.total
    ? t(
      "informes.actions.medsContext",
      "Today's medication status: {{taken}} of {{total}} taken, {{pending}} still pending.",
      {
        taken: summary.todayMeds.taken,
        total: summary.todayMeds.total,
        pending: pendingMeds,
      },
    )
    : "";
  const gpPhone = profileContacts?.gpPhone?.trim() ?? "";
  const gpEmail = profileContacts?.gpEmail?.trim() ?? "";
  const gpName = profileContacts?.gpName?.trim() ?? "";
  const telHref = sanitizePhoneHref(gpPhone);
  const emergencyContact = emergencyContactForCountry(profileContacts?.country);
  const mailtoHref = gpEmail && latestDoctorNote
    ? `mailto:${gpEmail}?subject=${encodeURIComponent(t("health.symptomCheck.report.actions.emailSubject", "VYVA symptom report"))}&body=${encodeURIComponent(latestDoctorNote)}`
    : "";
  const callGpLabel = gpName
    ? t("meds.callGpNamed", "Call {{name}}", { name: gpName })
    : t("health.symptomCheck.report.actions.callGp", "Call GP");
  const vitalsMailtoHref = gpEmail && vitalsContext
    ? `mailto:${gpEmail}?subject=${encodeURIComponent(t("informes.actions.vitalsEmailSubject", "VYVA vitals report"))}&body=${encodeURIComponent(vitalsContext)}`
    : "";
  const medicationMailtoHref = gpEmail && medicationContext
    ? `mailto:${gpEmail}?subject=${encodeURIComponent(t("meds.adherenceService.doctorNoteTitle", "VYVA medication adherence report"))}&body=${encodeURIComponent(medicationContext)}`
    : "";

  const openLatestReport = () => {
    if (!latestTriage) return;
    navigate(`/informes/${latestTriage.id}`);
  };

  const openLatestDoctorWithContext = () => {
    if (!latestDoctorNote) return;
    navigate("/health/doctor", {
      state: {
        autoStartVoice: true,
        latestSymptomReport: latestDoctorNote,
      },
    });
  };

  const openLatestConciergePrefill = (kind: "ride" | "appointment" | "home_care_quote", recommendation: string) => {
    const key = kind === "ride"
      ? "health.symptomCheck.report.actions.ridePrefill"
      : kind === "appointment"
        ? "health.symptomCheck.report.actions.appointmentPrefill"
        : "health.symptomCheck.report.actions.quotePrefill";
    const fallback = kind === "ride"
      ? "Please help me book a safe ride for this health recommendation: {{recommendation}}. Report: {{report}}. Ask me to confirm before booking."
      : kind === "appointment"
        ? "Please help me schedule care for this health recommendation: {{recommendation}}. Report: {{report}}. Ask me to confirm before booking."
        : "Please help me request a quote for someone to stay with me or support me at home: {{recommendation}}. Report: {{report}}. Ask me to confirm before requesting anything.";
    navigate("/concierge", {
      state: {
        conciergePrefill: {
          kind,
          message: t(key, fallback, { recommendation, report: latestDoctorNote }),
          source: "symptom_report",
        },
      },
    });
  };

  const openLatestHydrationOrder = (recommendation: string) => {
    navigate("/concierge/shopping", {
      state: {
        shoppingPrefill: {
          needText: t(
            "health.symptomCheck.report.actions.hydrationPrefill",
            "Hydration support for this health recommendation: {{recommendation}}. Please suggest easy delivery options such as water, oral rehydration salts, or electrolyte drinks.",
            { recommendation, report: latestDoctorNote },
          ),
          category: "groceries",
          priorities: ["delivery", "simplicity"],
        },
      },
    });
  };

  const openVitalsDoctorHelp = () => {
    if (!vitalsContext) return;
    navigate("/health/doctor", {
      state: {
        autoStartVoice: true,
        latestSymptomReport: vitalsContext,
      },
    });
  };

  const openVitalsConciergePrefill = (kind: "appointment" | "ride") => {
    if (!vitalsContext) return;
    const key = kind === "appointment" ? "informes.actions.vitalsAppointmentPrefill" : "informes.actions.vitalsRidePrefill";
    const fallback = kind === "appointment"
      ? "Please help me schedule care to review these VYVA vitals. {{context}} Ask me to confirm before booking."
      : "Please help me find safe transport options for a medical visit to review these VYVA vitals. {{context}} Ask me to confirm before contacting anyone.";
    navigate("/concierge", {
      state: {
        conciergePrefill: {
          kind,
          message: t(key, fallback, { context: vitalsContext }),
          source: "vitals_safety",
        },
      },
    });
  };

  const openMedicationRefill = () => {
    if (!medicationContext) return;
    navigate("/meds/refills");
  };

  const openMedicationDoctorHelp = () => {
    if (!medicationContext) return;
    navigate("/health/doctor", {
      state: {
        autoStartVoice: true,
        latestSymptomReport: t(
          "informes.actions.medsDoctorContext",
          "VYVA medication support request. {{context}} Please help me decide if I should contact my doctor or pharmacist.",
          { context: medicationContext },
        ),
      },
    });
  };

  const openMedicationAppointment = () => {
    if (!medicationContext) return;
    navigate("/concierge", {
      state: {
        conciergePrefill: {
          kind: "appointment",
          message: t(
            "informes.actions.medsAppointmentPrefill",
            "Please help me schedule a medication review appointment. {{context}} Ask me to confirm before booking.",
            { context: medicationContext },
          ),
          source: "medication_support",
        },
      },
    });
  };

  const latestActionLabels: Record<SymptomRecommendationActionKind, string> = {
    call_emergency: emergencyContact?.telHref
      ? t("health.symptomCheck.report.callEmergencyNumber", "Call {{number}}", { number: emergencyContact.label })
      : t("health.symptomCheck.report.contactEmergencyServices", "Contact emergency services"),
    call_gp: t("health.symptomCheck.report.actions.callGp", "Call GP"),
    email_gp: t("health.symptomCheck.report.actions.emailGp", "Email GP"),
    doctor_help: t("health.symptomCheck.report.actions.doctorHelp", "Doctor help"),
    book_ride: t("health.symptomCheck.report.actions.bookRide", "Find transport"),
    schedule_appointment: t("health.symptomCheck.report.actions.scheduleAppointment", "Appointment"),
    online_order: t("health.symptomCheck.report.actions.onlineOrder", "Online order"),
    request_quote: t("health.symptomCheck.report.actions.requestQuote", "Request quote"),
  };
  const latestActionIcons: Record<SymptomRecommendationActionKind, LucideIcon> = {
    call_emergency: PhoneCall,
    call_gp: PhoneCall,
    email_gp: Mail,
    doctor_help: Stethoscope,
    book_ride: Car,
    schedule_appointment: Calendar,
    online_order: ShoppingBasket,
    request_quote: ClipboardList,
  };
  const latestReportActions = latestTriage ? uniqueReportActions(
    [
      latestTriage.next_step_label,
      ...latestTriage.recommendations,
    ].filter((text): text is string => Boolean(text?.trim())).flatMap((recommendation) => {
      const actions = getSymptomRecommendationActionKinds(recommendation, {
        hasEmergencyContact: Boolean(emergencyContact?.telHref),
        hasGpPhone: Boolean(gpPhone),
        hasGpEmail: Boolean(gpEmail),
      }).map((kind): ReportAction => {
        const label = latestActionLabels[kind];
        const base = {
          kind,
          label,
          ariaLabel: t("health.symptomCheck.report.actions.aria", "{{action}} for: {{recommendation}}", { action: label, recommendation }),
          Icon: latestActionIcons[kind],
        };
        if (kind === "call_emergency") return { ...base, href: emergencyContact?.telHref };
        if (kind === "call_gp") return { ...base, href: telHref };
        if (kind === "email_gp") return { ...base, href: mailtoHref };
        if (kind === "doctor_help") return { ...base, onClick: openLatestDoctorWithContext };
        if (kind === "book_ride") return { ...base, onClick: () => openLatestConciergePrefill("ride", recommendation) };
        if (kind === "schedule_appointment") return { ...base, onClick: () => openLatestConciergePrefill("appointment", recommendation) };
        if (kind === "online_order") return { ...base, onClick: () => openLatestHydrationOrder(recommendation) };
        return { ...base, onClick: () => openLatestConciergePrefill("home_care_quote", recommendation) };
      }).filter((action) => action.href || action.onClick);

      const hasDoctorAction = actions.some((action) => action.kind === "doctor_help" || action.kind === "call_gp" || action.kind === "email_gp");
      if (hasDoctorAction && !gpPhone && !gpEmail) {
        actions.push({
          kind: "add_doctor_contact",
          label: t("health.symptomCheck.report.addDoctorContact", "Add doctor contact"),
          ariaLabel: t("health.symptomCheck.report.addDoctorContact", "Add doctor contact"),
          Icon: Users,
          onClick: () => navigate("/onboarding/profile/gp"),
        });
      }

      return actions;
    }),
  ) : [];

  const voiceHighlights = [
    ...(summary?.latestTriage ? [{ label: t("informes.cards.symptom.title"), value: formatDate(summary.latestTriage.created_at), tone: "neutral" as const }] : []),
    ...(primarySignal ? [{ label: t("health.quickTiles.status.label", "Status"), value: signalDisplay(primarySignal), tone: "good" as const }] : summary?.latestVitals ? [{ label: t("health.quickTiles.status.label", "Status"), value: `${summary.latestVitals.bpm} bpm`, tone: "good" as const }] : []),
    ...(summary?.todayMeds.total ? [{ label: t("health.quickTiles.medication.label", "Medication"), value: `${summary.todayMeds.taken}/${summary.todayMeds.total}`, tone: pendingMeds ? "warning" as const : "good" as const }] : []),
    ...(brainCoachHasProgress ? [{ label: t("reports.brainCoach.title", "Brain Coach report"), value: `${brainCoachSummary?.completedSessions ?? 0}`, tone: "good" as const }] : []),
  ];

  if (selectedReportId) {
    if (directLoading) {
      return (
        <div className="flex min-h-screen items-center justify-center">
          <div className="h-12 w-12 animate-pulse rounded-full bg-[#E8DED4]" />
        </div>
      );
    }

    if (directError || !directReport) {
      return (
        <HealthWizardShell contentClassName="pb-10">
          <button
            data-testid="button-back-from-error"
            onClick={handleBack}
            className="mb-5 mt-2 flex h-12 w-12 items-center justify-center rounded-full bg-white shadow-[0_4px_14px_rgba(63,45,35,0.08)]"
            aria-label={t("informes.back")}
          >
            <ChevronLeft size={20} />
          </button>
          <EmptyCard icon={ClipboardList} title={t("informes.errorTitle")} body={t("informes.errorSub")} />
        </HealthWizardShell>
      );
    }

    return <DetailView report={directReport} onBack={handleBack} />;
  }

  const hasReadings = Boolean(latestVitals || latestSignals.length);
  const reviewSignals = latestSignals.filter(({ signal_type, value }) => {
    const n = Number(value);
    return (signal_type === "oxygen_saturation" && n <= 92)
      || (signal_type === "temperature_c" && n >= 38)
      || (signal_type === "pain_score" && n >= 8)
      || (signal_type === "resting_hr_bpm" && (n < 55 || n > 100));
  });
  const sameSourceAndDate = primarySignal && latestSignals.every((reading) =>
    reading.source === primarySignal.source && shortDate(reading.recorded_at) === shortDate(primarySignal.recorded_at),
  );
  const needsReview = latestVitalsNeedReview || reviewSignals.length > 0;
  const emergencyAction = latestReportActions.find((action) => action.kind === "call_emergency");
  const careActions = latestReportActions.filter((action) => action.kind !== "call_emergency");
  const isEmergency = latestTriage?.next_step_level === "emergency" || Boolean(emergencyAction);
  const urgent = isEmergency || latestTriage?.urgency === "urgent";
  const reportCard = `overflow-hidden rounded-[24px] border shadow-sm ${isDark ? "border-white/15 bg-[#2B2038]" : "border-[#EADDF4] bg-white"}`;
  const accent = isDark ? "text-[#E0CEFF]" : "text-vyva-purple";
  const border = isDark ? "border-white/15" : "border-[#EEE6F5]";
  const actionClass = `vyva-tap flex min-h-12 items-center justify-center gap-2 rounded-[16px] border px-3 py-2 text-center text-[16px] font-bold leading-tight ${accent} ${border}`;
  const chevron = `ml-auto shrink-0 group-open:rotate-180 ${accent}`;
  const actionTitle = t("reportUI.options", "Care options");

  return (
    <HomeMasterDetailShell
      testId="reports-overview-shell"
      title={<span className="[@media(max-width:370px)]:text-[19px]">{t("informes.title", "My Reports")}</span>}
      onBack={handleOverviewBack}
      backLabel={t("informes.back")}
      action={<ReportGlyph icon={ClipboardList} />}
    >
      <VoiceActionFulfillmentPanel
        domain="reports"
        actionTypes={["reports.history"]}
        title={t("informes.voiceContextTitle", "Report context ready")}
        description={t("informes.voiceContextSub", "VYVA can use recent reports, latest vitals, and medication summary when this page is opened.")}
        highlights={voiceHighlights}
        className="mb-4"
      />
      {summaryLoading ? (
        <div className="grid gap-3" aria-busy="true">
          {[0, 1, 2, 3].map((item) => <div key={item} className={`h-24 animate-pulse ${reportCard}`} />)}
        </div>
      ) : !summary ? (
        <div role="alert" className={`space-y-3 p-5 text-center ${reportCard}`}>
          <p className="text-[19px] font-bold">{t("informes.errorTitle")}</p>
          <button type="button" className={primaryAction} onClick={() => refetchSummary()}>
            {t("reportUI.retry", "Try again")}
          </button>
        </div>
      ) : (
        <div className="font-body [overflow-wrap:anywhere]">
          <div className="grid items-start gap-3 lg:grid-cols-2 lg:[&>section:last-child]:col-start-2 lg:[&>section:last-child]:row-start-1" data-testid="reports-latest-grid">
            {latestTriage ? (
              <section className={`rounded-[26px] text-white shadow-vyva-card ${urgent ? "bg-[#991B36]" : "bg-gradient-to-br from-[#7627B7] to-[#491582]"}`} data-testid="card-symptom-report">
                <button type="button" onClick={openLatestReport} data-testid="button-open-latest-symptom-report"
                  className="vyva-tap block w-full rounded-[26px] p-4 text-left leading-tight">
                  <span className="flex items-center gap-3">
                    <ReportGlyph icon={Activity} color="bg-white" />
                    <span className="min-w-0 flex-1">
                      <span className="block text-[15px] font-semibold text-white/90">{t("reportUI.check", "Symptom check")} · {shortDate(latestTriage.created_at)}</span>
                      <span className="mt-1 block text-[22px] font-bold">{latestTriage.chief_complaint || latestTriage.ai_summary || t("informes.cards.symptom.title")}</span>
                    </span>
                    <ChevronRight className="shrink-0" size={23} aria-hidden="true" />
                  </span>
                  <span className="mt-3 flex items-center gap-2 border-t border-white/25 pt-3 text-[17px] font-bold" data-testid="badge-symptom-urgency">
                    {latestTriage.urgency === "monitor" && !isEmergency ? <CheckCircle2 className="shrink-0" size={20} /> : <AlertTriangle className="shrink-0 text-[#FFE195]" size={20} />}
                    {latestTriage.next_step_label || t(`informes.urgency.${latestTriage.urgency}`)}
                  </span>
                  <span className="sr-only">{t("informes.cards.symptom.cta")}</span>
                </button>
                {isEmergency && (emergencyAction?.href || emergencyContact?.telHref) && (
                  <a href={emergencyAction?.href || emergencyContact?.telHref} data-testid="button-latest-report-service-call_emergency"
                    className="vyva-tap mx-4 mb-3 flex min-h-14 items-center justify-center gap-2 rounded-full bg-white px-3 text-[19px] font-bold text-[#991B36]">
                    <PhoneCall size={20} />{latestActionLabels.call_emergency}
                  </a>
                )}
                {careActions.length > 0 && (
                  <details className="group mx-4 border-t border-white/20" data-testid="latest-report-service-actions">
                    <summary className="flex min-h-12 cursor-pointer list-none items-center justify-between gap-2 text-[16px] font-bold [&::-webkit-details-marker]:hidden">
                      {actionTitle}<ChevronDown size={20} className="group-open:rotate-180" />
                    </summary>
                    <div className="grid gap-2 pb-4 sm:grid-cols-2">
                      {careActions.map(({ kind, href, onClick, label, ariaLabel, Icon }) => {
                        const props = {
                          "data-testid": `button-latest-report-service-${kind}`,
                          "aria-label": ariaLabel,
                          className: "vyva-tap flex min-h-12 items-center justify-center gap-2 rounded-[16px] bg-white px-3 py-2 text-center text-[16px] font-bold text-vyva-purple",
                        };
                        const content = <><Icon size={19} aria-hidden="true" />{label}</>;
                        return href ? <a key={kind} href={href} {...props}>{content}</a>
                          : <button key={kind} type="button" onClick={onClick} {...props}>{content}</button>;
                      })}
                    </div>
                  </details>
                )}
              </section>
            ) : (
              <button type="button" className={`${reportCard} ${reportRow}`} onClick={() => navigate("/health/symptom-check?fresh=1")}>
                <ReportGlyph icon={Activity} />
                <span className="flex-1">
                  <span className={rowTitle}>{t("reportUI.check", "Symptom check")}</span>
                  <span className={`${rowSummary} ${accent}`}>{t("reportUI.start", "Start a check")}</span>
                </span>
                <ChevronRight className={accent} size={21} />
              </button>
            )}

            <details className={`group ${reportCard}`} data-testid="card-vitals">
              <summary className={reportRow}>
                <ReportGlyph icon={Heart} color="bg-[#FFF0F4]" />
                <span className="min-w-0 flex-1">
                  <span className={rowTitle}>{t("reportUI.vitals", "Vital signs")}</span>
                  <span className={rowSummary}>
                    {needsReview ? t("reportUI.attention", "Review needed") : hasReadings || hasBpmHistory || hasRespHistory
                      ? t("reportUI.readings", "Readings & trends") : t("reportUI.noVitals", "No readings yet")}
                  </span>
                </span>
                {needsReview && <AlertTriangle className="shrink-0 text-amber-600" size={21} />}
                <ChevronDown className={chevron} size={21} />
              </summary>
              <div className={`mx-4 space-y-3 border-t pb-4 pt-3 ${border}`}>
                {hasReadings && (
                  <div className="space-y-2">
                    {sameSourceAndDate && <p className="text-[15px] opacity-80">{shortDate(primarySignal.recorded_at)} · {sourceLabel(primarySignal.source)}</p>}
                    {latestSignals.length ? latestSignals.map((reading) => {
                      const meta = signalMeta(reading.signal_type);
                      return (
                        <div key={reading.signal_type + reading.recorded_at} className="flex flex-wrap items-center justify-between gap-1">
                          <div>
                            <p className="text-[17px] font-bold">{t("reportUI." + reading.signal_type, meta.label)}</p>
                            {!sameSourceAndDate && <p className="text-[14px] opacity-80">{shortDate(reading.recorded_at)} · {sourceLabel(reading.source)}</p>}
                          </div>
                          <span className="rounded-xl px-2 py-1 text-[17px] font-bold" style={{ background: meta.bg, color: meta.color }}>
                            {reviewSignals.includes(reading) && <AlertTriangle size={17} className="mr-1 inline" />}
                            {signalDisplay(reading)}
                          </span>
                        </div>
                      );
                    }) : latestVitals && (
                      <>
                        <p>{shortDate(latestVitals.recorded_at)}</p>
                        <p className="font-bold">{t("informes.trends.heartRate")} · {latestVitals.bpm} bpm</p>
                        {latestVitals.respiratory_rate != null && <p className="font-bold">{t("informes.trends.respiratoryRate")} · {latestVitals.respiratory_rate}/min</p>}
                      </>
                    )}
                  </div>
                )}
                <div data-testid="reports-vitals-service-actions">
                  <div className="grid gap-2 sm:grid-cols-2">
                    <button
                      type="button"
                      onClick={() => navigate("/health/vitals", { state: { fromReports: true } })}
                      data-testid="button-reports-vitals-review"
                      className={primaryAction + " sm:col-span-2"}
                    >
                      <Activity size={18} />
                      <span>{t("informes.actions.reviewVitals", "Review vitals")}</span>
                    </button>
                    {latestVitalsNeedReview ? (
                      <>
                        {telHref ? (
                          <a
                            href={telHref}
                            data-testid="button-reports-vitals-call-gp"
                            className={actionClass}
                          >
                            <PhoneCall size={18} />
                            <span>{callGpLabel}</span>
                          </a>
                        ) : null}
                        {vitalsMailtoHref ? (
                          <a
                            href={vitalsMailtoHref}
                            data-testid="button-reports-vitals-email-gp"
                            className={actionClass}
                          >
                            <Mail size={18} />
                            <span>{t("health.symptomCheck.report.actions.emailGp", "Email GP")}</span>
                          </a>
                        ) : null}
                        <button
                          type="button"
                          onClick={openVitalsDoctorHelp}
                          data-testid="button-reports-vitals-doctor"
                          className={actionClass}
                        >
                          <Stethoscope size={18} />
                          <span>{t("informes.actions.doctorHelp", "Doctor help")}</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => openVitalsConciergePrefill("appointment")}
                          data-testid="button-reports-vitals-appointment"
                          className={actionClass}
                        >
                          <Calendar size={18} />
                          <span>{t("informes.actions.bookAppointment", "Appointment")}</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => openVitalsConciergePrefill("ride")}
                          data-testid="button-reports-vitals-ride"
                          className={actionClass}
                        >
                          <Car size={18} />
                          <span>{t("informes.actions.bookRide", "Find transport")}</span>
                        </button>
                      </>
                    ) : null}
                  </div>
                </div>
                {(hasBpmHistory || hasRespHistory) && (
                  <div className={`grid gap-3 border-t pt-2 ${border}`} data-testid="reports-trends-grid">
                    {hasBpmHistory && <div data-testid="chart-heart-rate"><Trend title={t("informes.trends.heartRate")} values={bpmValues} unit="bpm" color={isDark ? "#FDA4AF" : "#BE123C"} /></div>}
                    {hasRespHistory && <div data-testid="chart-respiratory-rate"><Trend title={t("informes.trends.respiratoryRate")} values={respValues} unit="/min" color={isDark ? "#7DD3FC" : "#0369A1"} /></div>}
                  </div>
                )}
              </div>
            </details>

            <details className={`group ${reportCard}`} data-testid="card-medication">
              <summary className={reportRow}>
                <ReportGlyph icon={Pill} color="bg-[#E1FBF1]" />
                <span className="min-w-0 flex-1">
                  <span className={rowTitle}>{t("reportUI.medicines", "Medicines")}</span>
                  <span className={rowSummary}>
                    {summary.todayMeds.total > 0
                      ? <>{t("informes.cards.meds.today")} · {t("informes.cards.meds.taken", { taken: summary.todayMeds.taken, total: summary.todayMeds.total })}</>
                      : t("reportUI.noMeds", "Nothing scheduled today")}
                  </span>
                </span>
                <ChevronDown className={chevron} size={21} />
              </summary>
              <div className={`mx-4 space-y-3 border-t pb-4 pt-3 ${border}`}>
                <button type="button" className={primaryAction} data-testid="button-meds-details"
                  onClick={() => navigate("/meds/adherence-report", { state: { fromReports: true } })}>
                  {t("reportUI.history", "Medicine history")}<ArrowRight size={20} />
                </button>
                <div data-testid="reports-meds-service-actions">
                  <div className="grid gap-2 sm:grid-cols-2">
                    <button
                      type="button"
                      onClick={() => navigate("/meds")}
                      data-testid="button-reports-meds-review"
                      className={actionClass}
                    >
                      <Pill size={18} />
                      <span>{t("informes.actions.reviewMeds", "Review meds")}</span>
                    </button>
                    {pendingMeds > 0 ? (
                      <>
                        <button
                          type="button"
                          onClick={openMedicationRefill}
                          data-testid="button-reports-meds-refill"
                          className={actionClass}
                        >
                          <ShoppingBasket size={18} />
                          <span>{t("informes.actions.prepareRefill", "Check refill need")}</span>
                        </button>
                        <details className="group/help sm:col-span-2">
                          <summary className={`flex min-h-12 cursor-pointer list-none items-center justify-between gap-2 text-[17px] font-bold [&::-webkit-details-marker]:hidden ${accent}`}>
                            {actionTitle}<ChevronDown size={20} className="group-open/help:rotate-180" />
                          </summary>
                          <div className="grid gap-2 sm:grid-cols-2">
                            {telHref ? (
                              <a
                                href={telHref}
                                data-testid="button-reports-meds-call-gp"
                                className={actionClass}
                              >
                                <PhoneCall size={18} />
                                <span>{callGpLabel}</span>
                              </a>
                            ) : null}
                            {medicationMailtoHref ? (
                              <a
                                href={medicationMailtoHref}
                                data-testid="button-reports-meds-email-gp"
                                className={actionClass}
                              >
                                <Mail size={18} />
                                <span>{t("health.symptomCheck.report.actions.emailGp", "Email GP")}</span>
                              </a>
                            ) : null}
                            <button
                              type="button"
                              onClick={openMedicationDoctorHelp}
                              data-testid="button-reports-meds-doctor"
                              className={actionClass}
                            >
                              <Stethoscope size={18} />
                              <span>{t("informes.actions.doctorHelp", "Doctor help")}</span>
                            </button>
                            <button
                              type="button"
                              onClick={openMedicationAppointment}
                              data-testid="button-reports-meds-appointment"
                              className={actionClass}
                            >
                              <Calendar size={18} />
                              <span>{t("informes.actions.bookAppointment", "Appointment")}</span>
                            </button>
                          </div>
                        </details>
                      </>
                    ) : null}
                  </div>
                </div>
              </div>
            </details>

            <section className={`${reportCard} flex flex-col gap-2 px-4 py-3`} data-testid="card-brain-coach-report">
              <div className="flex items-center gap-3">
                <span className="grid size-11 shrink-0 place-items-center rounded-full bg-[#F5F3FF]">
                  <VyvaIcon icon={BrainCircuit} size={27} accent="spark" />
                </span>
                <div className="min-w-0">
                  <h3 className="font-display text-[20px] font-semibold leading-tight text-inherit">{t("reports.brainCoach.title", "Brain Coach report")}</h3>
                  {brainCoachHasProgress && (
                    <p className="mt-1 text-[16px] font-semibold opacity-85">
                      {t("reports.brainCoach.gamesCount", "{{count}} games", { count: brainCoachSummary?.completedSessions ?? 0 })}
                      {brainCoachSummary?.lastPlayedAt && <> · {shortDate(brainCoachSummary.lastPlayedAt)}</>}
                    </p>
                  )}
                </div>
              </div>
              {brainCoachHasProgress && brainCoachStrongestDomain && brainCoachStrongestDomain.completedSessions > 0 && (
                <p className="text-[16px] opacity-85">
                  {t("reports.brainCoach.mostPracticed", "Most practiced")} · <strong className="text-inherit">{translatedArea(t, brainCoachStrongestDomain.domain)}</strong>
                </p>
              )}
              {showFirstGame && (
                <p className="text-[17px] leading-snug opacity-85">
                  {t("reports.brainCoach.emptyCard", "Finish a game to see your progress here.")}
                </p>
              )}
              <button
                type="button"
                onClick={() => navigate(showFirstGame ? "/mind-memory" : "/informes/brain-coach")}
                data-testid={showFirstGame ? "button-start-brain-coach-from-reports" : "button-open-brain-coach-report"}
                className="vyva-tap mt-auto inline-flex min-h-[48px] w-full items-center justify-center gap-2 rounded-full bg-vyva-purple px-4 text-[18px] font-bold text-white"
              >
                {showFirstGame ? t("reports.brainCoach.start", "Start a game") : t("reports.brainCoach.view", "View report")}
                <ArrowRight size={20} aria-hidden="true" />
              </button>
            </section>
          </div>
          <p className="mx-auto mt-5 flex max-w-sm items-start justify-center gap-2 text-[15px] leading-snug opacity-85">
            <ShieldCheck className="mt-0.5 shrink-0" size={19} />
            {t("reportUI.privacy", "You choose who to share your reports with.")}
          </p>
        </div>
      )}
    </HomeMasterDetailShell>
  );
}

export default function InformesScreen() {
  return <InformesMain />;
}
