import "./caregiver.css";
import { lazy, type ReactNode, useEffect, useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  ArrowLeft, ChevronRight, House, LayoutGrid, NotebookPen, UserRound, Settings, CircleHelp, UsersRound, Plus, Activity, LockKeyhole,
  AlertTriangle,
  Bell,
  Brain,
  Car,
  CalendarDays,
  CheckCircle2,
  ChevronDown,
  Clock,
  Copy,
  HeartPulse,
  Mail,
  MessageSquare,
  PhoneCall,
  Pill,
  PackageOpen,
  RefreshCw,
  ShieldCheck,
  Stethoscope,
  StickyNote,
  type LucideIcon,
} from "lucide-react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { CaregiverBrainCoachPanel } from "@/components/CaregiverBrainCoachPanel";
import { VyvaWordmark } from "@/components/VyvaWordmark";
import { useAuth } from "@/contexts/AuthContext";
import { isCaregiverRoutingUser } from "@/lib/onboardingRoute";
import ServiceGateRoute from "@/components/ServiceGateRoute";
import { apiFetch } from "@/lib/queryClient";
import MedicationRefillAlertCard, { type MedicationRefillAlertResponse } from "@/features/medications/MedicationRefillAlertCard";

type SafetyStatus = "steady" | "recheck" | "share_with_caregiver" | "contact_doctor" | "urgent_help";
type WorkflowStatus = "new" | "acknowledged" | "contacted" | "watching" | "resolved";

type CaregiverAlert = {
  id: string;
  alert_type: string;
  severity: string;
  message: string;
  sent_to?: string[] | null;
  resolved_at?: string | null;
  created_at?: string | null;
};

type CaregiverSafetyResponse = {
  alerts: CaregiverAlert[];
  latest_analysis: {
    safety_status?: SafetyStatus | string | null;
    recommended_action?: SafetyStatus | string | null;
    senior_message?: string | null;
    caregiver_note?: string | null;
    risk_score?: number | null;
    risk_tier?: string | null;
    acknowledged_action?: string | null;
    acknowledged_at?: string | null;
    analysed_at?: string | null;
  } | null;
};

type DailyCheckinToday = {
  status: "completed" | "upcoming" | "due_now" | "overdue" | "not_scheduled";
  latest_checkin: {
    completed_at: string;
    feeling_label: string | null;
    highlight: string | null;
  } | null;
  no_response: {
    overdue: boolean;
    alert_created: boolean;
    can_alert_caregiver: boolean;
    reason: string | null;
  };
  caregiver_alert?: CaregiverAlert | null;
  message: string;
};

type TodayMedication = {
  id: string;
  medication_name: string;
  dosage?: string | null;
  frequency?: string | null;
  scheduled_times: string[];
  takenCountToday: number;
  scheduledCountToday: number;
  takenToday: boolean;
};

type MissedDose = {
  medication_name: string;
  scheduled_time: string;
  date: string;
};

type CaregiverMedsResponse = {
  today?: {
    medications: TodayMedication[];
  } | null;
  sevenDayAdherence?: {
    totalScheduled?: number | null;
    totalTaken?: number | null;
    missedDoses?: MissedDose[];
  };
};

type CaregiverRefillsResponse = {
  permissions?: MedicationRefillAlertResponse["permissions"];
  alerts?: MedicationRefillAlertResponse["alerts"];
  medicines?: Array<{
    medicineId: string;
    medicineName: string;
    daysRemaining: number | null;
    status: "setup_needed" | "on_track" | "refill_soon" | "refill_now" | "uncertain";
    updatedBy: { name: string; role: string } | null;
  }>;
};

type VitalsMetricSummary = {
  latest_value: string | null;
  latest_recorded_at: string | null;
  trend: (string | null)[];
  has_data: boolean;
};

type CaregiverVitalsResponse = {
  summary: Record<string, VitalsMetricSummary>;
  compliance_days: boolean[];
};

type AlertWorkflowEntry = {
  status: WorkflowStatus;
  acknowledgedAt?: string;
  contactedAt?: string;
  watchingAt?: string;
  resolvedAt?: string;
};

type AlertWorkflowState = Record<string, AlertWorkflowEntry>;

type ContactTarget = {
  label: string;
  href?: string;
  kind: "call" | "email" | "record";
};

type ProfileContactsResponse = {
  profileId?: string | null;
  firstName?: string | null;
  lastName?: string | null;
  preferredName?: string | null;
  fullName?: string | null;
  avatarUrl?: string | null;
  whatsapp?: string | null;
  email?: string | null;
  phone?: string | null;
  relationship?: string | null;
  caregiverName?: string | null;
  caregiverContact?: string | null;
  gpName?: string | null;
  gpPhone?: string | null;
  gpEmail?: string | null;
} | null;

type CaregiverDashboardNote = {
  id: string;
  note: string;
  concernTag?: string | null;
  caregiverName?: string | null;
  createdAt?: string | null;
  updatedAt?: string | null;
};

type CaregiverDashboardResponse = {
  activeProfile: {
    profileId: string;
    role?: string | null;
    profileCount?: number | null;
    needsProfileSelection?: boolean;
    relationship?: string | null;
    displayName?: string | null;
  };
  profile: NonNullable<ProfileContactsResponse>;
  contacts?: {
    primaryPhone?: string | null;
    whatsapp?: string | null;
    caregiver?: {
      name?: string | null;
      contact?: string | null;
    };
    gp?: {
      name?: string | null;
      phone?: string | null;
      email?: string | null;
    };
  };
  notes: CaregiverDashboardNote[];
  latestNote?: CaregiverDashboardNote | null;
};

type CaregiverAlertNavigationActionKind = "doctor_help" | "schedule_appointment" | "book_ride";
type CaregiverAlertServiceActionKind = "call_gp" | "email_gp" | CaregiverAlertNavigationActionKind;

type CaregiverAlertDirectAction = {
  kind: "call_gp" | "email_gp";
  label: string;
  Icon: LucideIcon;
  href: string;
};

type CaregiverAlertNavigationAction = {
  kind: CaregiverAlertNavigationActionKind;
  label: string;
  Icon: LucideIcon;
  href?: undefined;
};

type CaregiverAlertServiceAction = CaregiverAlertDirectAction | CaregiverAlertNavigationAction;

const WORKFLOW_STORAGE_KEY = "vyva_caregiver_alert_workflow_v1";
const ONE_WEEK_MS = 7 * 24 * 60 * 60 * 1000;

function normalizeStatus(value: unknown): SafetyStatus {
  const raw = String(value ?? "").toLowerCase();
  if (raw === "urgent_help" || raw === "urgent") return "urgent_help";
  if (raw === "contact_doctor" || raw === "doctor_today") return "contact_doctor";
  if (raw === "share_with_caregiver" || raw === "notify") return "share_with_caregiver";
  if (raw === "recheck" || raw === "watch") return "recheck";
  return "steady";
}

function statusMeta(status: SafetyStatus) {
  if (status === "urgent_help") return { label: "Urgent help", color: "#DC2626", bg: "#FEF2F2", Icon: AlertTriangle };
  if (status === "contact_doctor") return { label: "Contact doctor", color: "#B45309", bg: "#FFF7ED", Icon: HeartPulse };
  if (status === "share_with_caregiver") return { label: "Caregiver aware", color: "#6B21A8", bg: "#F5F3FF", Icon: Bell };
  if (status === "recheck") return { label: "Recheck", color: "#0369A1", bg: "#EFF6FF", Icon: Clock };
  return { label: "Steady", color: "#047857", bg: "#ECFDF5", Icon: ShieldCheck };
}

function workflowMeta(status: WorkflowStatus) {
  if (status === "resolved") return { label: "Locally resolved", color: "#047857", bg: "#ECFDF5" };
  if (status === "contacted") return { label: "Contacted", color: "#6B21A8", bg: "#F5F3FF" };
  if (status === "watching") return { label: "Watching", color: "#0369A1", bg: "#EFF6FF" };
  if (status === "acknowledged") return { label: "Acknowledged", color: "#B45309", bg: "#FFF7ED" };
  return { label: "New", color: "#B91C1C", bg: "#FEF2F2" };
}

function resolvedAlertMeta() {
  return { label: "Resolved", color: "#047857", bg: "#ECFDF5" };
}

function formatTime(value?: string | null) {
  if (!value) return "No recent update";
  return new Date(value).toLocaleString(undefined, { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" });
}

function formatDate(value?: string | null) {
  if (!value) return "No date";
  return new Date(`${value}T00:00:00`).toLocaleDateString(undefined, { month: "short", day: "numeric" });
}

const VITAL_METRICS = [
  { key: "hr", label: "Heart rate", unit: "bpm" },
  { key: "bp", label: "Blood pressure", unit: "mmHg" },
  { key: "rr", label: "Breathing rate", unit: "breaths/min" },
] as const;

function sourceLabel(alertType: string) {
  const raw = alertType.replace(/_/g, " ").trim();
  if (!raw) return "Caregiver alert";
  if (alertType === "vitals_safety_check") return "Vitals safety";
  if (alertType === "triage_report") return "Symptom report";
  if (alertType === "daily_checkin_no_response") return "Daily check-in";
  return raw.replace(/\b\w/g, (letter) => letter.toUpperCase());
}

function severityRank(severity: string) {
  const raw = severity.toLowerCase();
  if (raw.includes("urgent") || raw.includes("critical") || raw === "emergency") return 4;
  if (raw.includes("doctor") || raw.includes("warning")) return 3;
  if (raw.includes("caregiver") || raw.includes("info")) return 2;
  return 1;
}

function createdTime(alert: CaregiverAlert) {
  return alert.created_at ? new Date(alert.created_at).getTime() : 0;
}

function isRecent(alert: CaregiverAlert) {
  if (!alert.created_at) return false;
  return Date.now() - new Date(alert.created_at).getTime() <= ONE_WEEK_MS;
}

function loadWorkflowState(storageKey: string): AlertWorkflowState {
  if (typeof window === "undefined") return {};
  try {
    const saved = window.localStorage.getItem(storageKey);
    return saved ? JSON.parse(saved) as AlertWorkflowState : {};
  } catch {
    return {};
  }
}

function contactTargetFor(rawValue: string): ContactTarget | null {
  const value = rawValue.trim();
  if (!value) return null;
  if (/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value)) return { label: value, href: `mailto:${value}`, kind: "email" };

  const dialable = value.replace(/[^\d+]/g, "");
  if (dialable.length >= 7) return { label: value, href: `tel:${dialable}`, kind: "call" };

  return { label: value, kind: "record" };
}

function contactsFor(alert: CaregiverAlert): ContactTarget[] {
  return Array.from(new Set(alert.sent_to ?? []))
    .map(contactTargetFor)
    .filter((target): target is ContactTarget => Boolean(target));
}

function alertTextForMatching(alert: CaregiverAlert) {
  return `${alert.alert_type} ${alert.severity} ${alert.message}`.toLowerCase();
}

function missedDoseAlertFor(dose: MissedDose): CaregiverAlert {
  return {
    id: `missed-dose-${dose.medication_name}-${dose.date}-${dose.scheduled_time}`,
    alert_type: "medication_adherence",
    severity: "warning",
    message: `Missed dose: ${dose.medication_name} at ${dose.scheduled_time} on ${formatDate(dose.date)}.`,
    sent_to: [],
    created_at: `${dose.date}T00:00:00.000Z`,
    resolved_at: null,
  };
}

export function caregiverAlertServiceActionKindsFor(alert: CaregiverAlert, status?: SafetyStatus): CaregiverAlertServiceActionKind[] {
  if (alert.resolved_at) return [];
  const text = alertTextForMatching(alert);
  const needsClinicalFollowUp =
    status === "urgent_help"
    || status === "contact_doctor"
    || severityRank(alert.severity) >= 3
    || /\b(urgent|emergency|doctor|medic|clinician|clinic|hospital|triage|symptom|vitals|chest|pain|breath|fall|help now)\b/.test(text);

  return needsClinicalFollowUp ? ["doctor_help", "schedule_appointment", "book_ride"] : [];
}

export function caregiverAlertContext(alert: CaregiverAlert, statusLabel = "Caregiver alert") {
  return [
    "VYVA caregiver alert",
    `Status: ${statusLabel}`,
    `Source: ${sourceLabel(alert.alert_type)}`,
    `Severity: ${alert.severity}`,
    alert.created_at ? `Created: ${formatTime(alert.created_at)}` : "",
    `Alert: ${alert.message}`,
  ].filter(Boolean).join("\n");
}

const CAREGIVER_ALERT_SERVICE_ACTIONS: Record<CaregiverAlertNavigationActionKind, CaregiverAlertNavigationAction> = {
  doctor_help: { kind: "doctor_help", label: "Doctor help", Icon: Stethoscope },
  schedule_appointment: { kind: "schedule_appointment", label: "Appointment", Icon: CalendarDays },
  book_ride: { kind: "book_ride", label: "Find transport", Icon: Car },
};

export function caregiverAlertServiceActionsFor(
  alert: CaregiverAlert,
  status?: SafetyStatus,
  profileContacts: ProfileContactsResponse = null,
): CaregiverAlertServiceAction[] {
  const navigationKinds = caregiverAlertServiceActionKindsFor(alert, status);
  if (navigationKinds.length === 0) return [];

  const statusLabel = status ? statusMeta(status).label : "Caregiver alert";
  const context = caregiverAlertContext(alert, statusLabel);
  const actions: CaregiverAlertServiceAction[] = [];
  const gpPhoneTarget = profileContacts?.gpPhone ? contactTargetFor(profileContacts.gpPhone) : null;
  const gpName = profileContacts?.gpName?.trim();
  const gpEmail = profileContacts?.gpEmail?.trim();

  if (gpPhoneTarget?.href && gpPhoneTarget.kind === "call") {
    actions.push({
      kind: "call_gp",
      label: gpName ? `Call ${gpName}` : "Call GP",
      Icon: PhoneCall,
      href: gpPhoneTarget.href,
    });
  }

  if (gpEmail && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(gpEmail)) {
    actions.push({
      kind: "email_gp",
      label: "Email GP",
      Icon: Mail,
      href: `mailto:${gpEmail}?subject=${encodeURIComponent("VYVA caregiver alert")}&body=${encodeURIComponent(context)}`,
    });
  }

  navigationKinds.forEach((kind) => actions.push(CAREGIVER_ALERT_SERVICE_ACTIONS[kind]));
  return actions;
}

function buildDigest(alerts: CaregiverAlert[], statusLabel: string, checkinMessage: string) {
  const recentAlerts = alerts.filter(isRecent);
  const openCount = alerts.filter((alert) => !alert.resolved_at).length;
  const severeCount = recentAlerts.filter((alert) => severityRank(alert.severity) >= 3).length;
  const alertLines = recentAlerts
    .slice(0, 3)
    .map((alert) => `- ${sourceLabel(alert.alert_type)}: ${alert.message.split("\n")[0]}`)
    .join("\n");

  return [
    "Weekly caregiver digest",
    `Current safety status: ${statusLabel}`,
    `Open alerts: ${openCount}`,
    `Higher-priority alerts this week: ${severeCount}`,
    `Daily check-in: ${checkinMessage}`,
    alertLines ? `Recent alerts:\n${alertLines}` : "Recent alerts: none",
  ].join("\n");
}

function profileLabel(profile: ProfileContactsResponse) {
  const firstName = profile?.preferredName?.trim() || profile?.firstName?.trim();
  const fullName = [profile?.firstName, profile?.lastName]
    .map((part) => part?.trim())
    .filter(Boolean)
    .join(" ");
  return firstName || fullName || profile?.fullName?.trim() || "Care profile";
}

function statusHeadline(status: SafetyStatus, name: string) {
  if (status === "urgent_help") return "Urgent help may be needed";
  if (status === "contact_doctor") return "Doctor follow-up is recommended";
  if (status === "recheck") return `${name} needs a recheck`;
  if (status === "share_with_caregiver") return `${name} has an update`;
  return `${name} is steady today`;
}

const RefillManager = lazy(() => import("./MedicationRefillsScreen"));

function CareRow({ icon: Icon, title, detail, onClick, color = "" }: {
  icon: LucideIcon; title: string; detail?: string; onClick?: () => void; color?: string;
}) {
  const content = <><span className={"cg-icon " + color}><Icon size={22} /></span>
    <span>{title} {detail && <small>{detail}</small>}</span>
    {onClick && <ChevronRight className="ml-auto" size={19} />}</>;
  return onClick ? <button className="cg-row" onClick={onClick}>{content}</button> : <div className="cg-row">{content}</div>;
}

const titles: Record<string, string> = {
  alerts: "Alerts", resolved: "Alerts", alert: "Alert details", more: "More", meds: "Medication",
  refills: "Refills", vitals: "Vitals", checkin: "Check-in", notes: "Care notes", write: "New care note",
  week: "Weekly summary", brain: "Brain Coach", follow: "Follow-up", stock: "Medication supply",
};

export default function CaregiverDashboardPage() {
  const { user } = useAuth();
  const scope = JSON.stringify([user?.id, user?.activeProfileId]);
  return <CareWorkspace key={scope} scope={scope} restricted={isCaregiverRoutingUser(user)} />;
}

function CareWorkspace({ scope, restricted }: { scope: string; restricted: boolean }) {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const storageKey = WORKFLOW_STORAGE_KEY + ":" + scope;
  const [workflow, setWorkflow] = useState<AlertWorkflowState>(() => loadWorkflowState(storageKey));
  const [copiedAlertId, setCopiedAlertId] = useState<string | null>(null);
  const [digestCopied, setDigestCopied] = useState(false);
  const [noteDraft, setNoteDraft] = useState("");
  const [params, setParams] = useSearchParams();
  const view = params.get("view") || "today";
  const alertId = params.get("alert");
  const [feedback, setFeedback] = useState("");
  const go = (next: string, id?: string) => setParams({ view: next, ...(id ? { alert: id } : {}) });
  useEffect(() => {
    document.getElementById("care-view")?.focus({ preventScroll: true });
    document.documentElement.scrollTop = 0;
    setFeedback("");
  }, [params]);
  const { data, isLoading, isError, refetch, dataUpdatedAt } = useQuery<CaregiverSafetyResponse>({
    queryKey: ["/api/vitals-engine/caregiver/latest-alerts", scope],
    refetchInterval: 60_000,
    queryFn: async () => {
      const response = await apiFetch("/api/vitals-engine/caregiver/latest-alerts");
      if (!response.ok) throw new Error("Could not load caregiver safety alerts");
      return response.json();
    },
    retry: false,
  });
  const { data: dailyCheckin, isError: checkinError, isLoading: checkinLoading } = useQuery<DailyCheckinToday>({
    queryKey: ["/api/checkins/today", scope],
    refetchInterval: 60_000,
    queryFn: async () => {
      const response = await apiFetch("/api/checkins/today");
      if (!response.ok) throw new Error("Could not load check-in status");
      return response.json();
    },
    retry: false,
  });
  const {
    data: dashboardData,
    isLoading: isDashboardLoading,
    isError: isDashboardError, refetch: reloadDashboard,
  } = useQuery<CaregiverDashboardResponse>({
    queryKey: ["/api/caregiver/dashboard", scope],
    queryFn: async () => {
      const response = await apiFetch("/api/caregiver/dashboard");
      if (!response.ok) throw new Error("Could not load caregiver dashboard data");
      return response.json();
    },
    retry: false,
    staleTime: 2 * 60 * 1000,
  });
  const saveNoteMutation = useMutation({
    mutationFn: async (note: string) => {
      const response = await apiFetch("/api/caregiver/dashboard/notes", {
        method: "POST",
        body: JSON.stringify({ note, concernTag: "caregiver_note" }),
      });
      if (!response.ok) throw new Error("Could not save caregiver note");
      return response.json();
    },
    onSuccess: () => {
      setNoteDraft("");

      void queryClient.invalidateQueries({ queryKey: ["/api/caregiver/dashboard", scope] });
    },
  });
  const profileContacts = dashboardData?.profile ?? null;
  const caregiverNotes = dashboardData?.notes ?? [];

  const caregiverProfileId = profileContacts?.profileId || dashboardData?.activeProfile?.profileId || "me";
  const caregiverProfileReady = !isDashboardLoading && !isDashboardError;
  const { data: medsData, isLoading: medsLoading, isError: medsIsError } = useQuery<CaregiverMedsResponse>({
    queryKey: ["/api/meds/caregiver", caregiverProfileId, "summary", scope],
    queryFn: async () => {
      const response = await apiFetch(`/api/meds/caregiver/${encodeURIComponent(caregiverProfileId)}/summary`);
      if (!response.ok) throw new Error("Could not load caregiver medication summary");
      return response.json();
    },
    enabled: caregiverProfileReady,
    retry: false,
  });
  const refillUrl = `/api/meds/refills/${encodeURIComponent(caregiverProfileId)}`;
  const { data: refillResult, isError: refillFailed, isLoading: refillLoading } = useQuery<CaregiverRefillsResponse>({
    queryKey: [refillUrl, scope],
    queryFn: async () => {
      const response = await apiFetch(refillUrl);
      if (!response.ok) throw new Error(`refill-summary ${response.status}`);
      return response.json();
    },
    enabled: caregiverProfileReady,
    retry: false,
  });
  const refillData = refillFailed ? undefined : refillResult;
  const refillPermissions = refillData?.permissions ?? {};
  const refillAlerts = Array.isArray(refillData?.alerts) ? refillData.alerts : [];
  const refillMedicines = Array.isArray(refillData?.medicines) ? refillData.medicines : [];
  const canManageRefills = refillPermissions.manage_inventory === true;
  const canReceiveRefillAlerts = refillPermissions.receive_refill_alerts === true;
  const canViewRefills = canManageRefills || canReceiveRefillAlerts;
  const { data: vitalsData, isLoading: vitalsLoading, isError: vitalsIsError } = useQuery<CaregiverVitalsResponse>({
    queryKey: ["/api/vitals/caregiver", caregiverProfileId, scope],
    queryFn: async () => {
      const response = await apiFetch(`/api/vitals/caregiver/${encodeURIComponent(caregiverProfileId)}`);
      if (!response.ok) throw new Error("Could not load caregiver vitals summary");
      return response.json();
    },
    enabled: caregiverProfileReady,
    retry: false,
  });

  const analysis = data?.latest_analysis ?? null;
  const status = normalizeStatus(analysis?.recommended_action ?? analysis?.safety_status);
  const meta = statusMeta(status);

  const alerts = useMemo(
    () => [...(data?.alerts ?? [])].sort((left, right) => createdTime(right) - createdTime(left)),
    [data?.alerts],
  );
  const openAlerts = alerts.filter(alert => !alert.resolved_at).sort((a,b) => severityRank(b.severity) - severityRank(a.severity));
  const recentAlerts = alerts.filter(isRecent);
  const checkinMessage = dailyCheckin?.latest_checkin?.feeling_label ?? dailyCheckin?.message ?? "No check-in update";
  const digestText = buildDigest(alerts, analysis ? meta.label : "No recent analysis", checkinMessage);
  const medicationsToday = medsData?.today?.medications ?? [];
  const totalDosesToday = medicationsToday.reduce((sum, medication) => sum + medication.scheduledCountToday, 0);
  const takenDosesToday = medicationsToday.reduce((sum, medication) => sum + medication.takenCountToday, 0);
  const missedDoses = medsData?.sevenDayAdherence?.missedDoses ?? [];
  const missedDoseCount = missedDoses.length;
  const hasFullMedicationSchedule = Boolean(medsData?.today);
  const vitalsMetrics = VITAL_METRICS.map((metric) => ({
    ...metric,
    entry: vitalsData?.summary?.[metric.key],
  }));
  const caredForName = profileLabel(profileContacts);
  const caredForInitial = caredForName.trim().charAt(0).toUpperCase() || "M";
  const caredForCallTarget = profileContacts?.phone ? contactTargetFor(profileContacts.phone) : null;
  function persistWorkflow(next: AlertWorkflowState) {
    setWorkflow(next);
    if (typeof window !== "undefined") {
      try { window.localStorage.setItem(storageKey, JSON.stringify(next)); }
      catch { setFeedback("Status could not be saved to this device."); }
    }
  }

  function updateWorkflow(alertId: string, statusValue: WorkflowStatus) {
    const now = new Date().toISOString();
    const current = workflow[alertId] ?? { status: "new" as WorkflowStatus };
    const nextEntry: AlertWorkflowEntry = { ...current, status: statusValue };

    if (statusValue === "acknowledged" && !nextEntry.acknowledgedAt) nextEntry.acknowledgedAt = now;
    if (statusValue === "contacted") nextEntry.contactedAt = now;
    if (statusValue === "watching") nextEntry.watchingAt = now;
    if (statusValue === "resolved") nextEntry.resolvedAt = now;

    persistWorkflow({ ...workflow, [alertId]: nextEntry });
  }

  async function copyAlert(alert: CaregiverAlert) {
    const text = `${sourceLabel(alert.alert_type)}\n${alert.message}`;
    try { await navigator.clipboard.writeText(text); } catch { setFeedback("Could not copy. Select the text to copy it manually."); return; }
    setCopiedAlertId(alert.id);
    window.setTimeout(() => setCopiedAlertId(null), 1800);
  }

  async function copyDigest() {
    try { await navigator.clipboard.writeText(digestText); } catch { setFeedback("Could not copy. Select the summary to copy it manually."); return; }
    setDigestCopied(true);
    window.setTimeout(() => setDigestCopied(false), 1800);
  }

  function saveCaregiverNote() {
    const note = noteDraft.trim();
    if (!note || saveNoteMutation.isPending) return;
    saveNoteMutation.mutate(note, { onSuccess: () => {
      if (view === "write") setParams({ view: "notes" }, { replace: true });
    } });
  }

  function openCaregiverAlertServiceAction(alert: CaregiverAlert, action: CaregiverAlertNavigationActionKind) {
    const context = caregiverAlertContext(alert, meta.label);
    if (action === "doctor_help") {
      navigate("/health/doctor", {
        state: {
          autoStartVoice: true,
          latestSymptomReport: context,
          source: "caregiver_alert",
        },
      });
      return;
    }

    navigate("/concierge", {
      state: {
        conciergePrefill: {
          kind: action === "schedule_appointment" ? "appointment" : "ride",
          message: action === "schedule_appointment"
            ? `Please help prepare a care appointment based on this caregiver alert. Ask me to confirm before booking.\n\n${context}`
            : `Please help prepare safe transport for follow-up on this caregiver alert. Ask me to confirm before booking.\n\n${context}`,
          source: "caregiver_alert",
        },
      },
    });
  }
  const current = alerts.find(a => a.id === alertId);
  const closed = alerts.filter(a => a.resolved_at);
  const first = openAlerts[0];
  const urgent = status === "urgent_help" || (first && severityRank(first.severity) >= 4);
  const overdue = dailyCheckin?.status === "overdue";
  const needsReview = status !== "steady" || first || overdue || (!medsIsError && missedDoseCount > 0);
  const name = profileContacts?.fullName || [profileContacts?.firstName, profileContacts?.lastName].filter(Boolean).join(" ") || caredForName;
  const call = caredForCallTarget?.kind === "call" ? caredForCallTarget.href : undefined;
  const callButton = call && <a className="cg-primary" href={call}><PhoneCall size={20}/> Call {caredForName}</a>;
  const followup = "These status updates are stored on this device only.";
  const backTo = () => {
    if (view === "write" && current) return go("alert", current.id);
    if (view === "follow" && current) return go("alert", current.id);
    if (view === "brain" && params.has("panel")) return go("brain");
    go(({ alert: current?.resolved_at ? "resolved" : "alerts", write: "notes", week: "more", refills: "meds", stock: "refills" } as Record<string,string>)[view] || "today");
  };

  function services(alert: CaregiverAlert) {
    return caregiverAlertServiceActionsFor(alert, status, profileContacts).map(action => {
      const label = <><action.Icon size={20}/>{action.label}</>;
      const testId = "button-caregiver-alert-service-" + alert.id + "-" + action.kind;
      const kind = action.kind;
      if (kind === "call_gp" || kind === "email_gp") return <a className="cg-link" key={action.kind} data-testid={testId} href={action.href}>{label}</a>;
      if (restricted) return null;
      return <button className="cg-link" key={action.kind} data-testid={testId}
        onClick={() => openCaregiverAlertServiceAction(alert, kind)}>{label}</button>;
    });
  }

  function alertCard(alert: CaregiverAlert, single = false) {
    const local = workflow[alert.id]?.status ?? "new";
    const state = alert.resolved_at ? resolvedAlertMeta() : workflowMeta(local);
    return <article className={"cg-banner " + (alert.resolved_at ? "good" : severityRank(alert.severity) >= 4 ? "urgent" : "warn")} key={alert.id}>
      <strong><Bell size={20}/> {state.label} · {formatTime(alert.created_at)}</strong>
      <h2>{sourceLabel(alert.alert_type)}</h2>
      <p className="whitespace-pre-line">{alert.message}</p>
      {!single && <button className="cg-primary" onClick={() => go("alert", alert.id)}>Review alert <ChevronRight size={20}/></button>}
    </article>;
  }

  const checkText = checkinLoading ? "Loading…" : checkinError ? "Update unavailable" :
    overdue ? "Overdue" : dailyCheckin?.latest_checkin?.feeling_label || dailyCheckin?.message || "No update yet";
  const medText = medsLoading ? "Loading…" : medsIsError ? "Medication access unavailable" :
    hasFullMedicationSchedule ? (totalDosesToday ? takenDosesToday + " of " + totalDosesToday + " doses recorded" : "No scheduled doses today") : "Missed-dose alerts only";
  const latest = vitalsMetrics.map(m => m.entry?.latest_recorded_at).filter(Boolean).sort().at(-1);
  const refillRow = canViewRefills && <CareRow icon={PackageOpen} title="Medication refills" color="pink"
    detail={refillAlerts.length ? "Review supply alerts" : "View supply"} onClick={() => go("refills")}/>;
  const switchProfile = () => navigate("/profiles/select?switch=1");
  const unavailable = isError || isDashboardError || !dashboardData || !data;
  const waiting = isLoading || isDashboardLoading;
  const activeTab = view === "resolved" ? "alerts" : view;

  function content(): ReactNode {
    if (waiting) return <p role="status">Loading care information…</p>;
    if (unavailable && view !== "more") return <>
      <div className="cg-banner warn" role="alert"><h1>Updates unavailable</h1><p>We couldn’t load the latest care information.</p></div>
      <button className="cg-primary" onClick={() => { void refetch(); void reloadDashboard(); }}><RefreshCw/> Try again</button>
      <button className="cg-link" onClick={switchProfile}>Choose profile</button>
      <button className="cg-link" onClick={() => navigate("/settings/help")}>Help & support</button>
    </>;
    switch(view) {
      case "today": return <>
        <div className="cg-person">
          <button aria-label={"Selected profile " + caredForName} onClick={switchProfile}>
            <span className="cg-icon">{caredForInitial}</span>
            <span>{name} <ChevronDown size={18}/><small>Updated {formatTime(new Date(dataUpdatedAt).toISOString())}</small></span>
          </button>
          {call && <a className="cg-primary" href={call} aria-label={"Call " + caredForName}><PhoneCall size={19}/> Call</a>}
        </div>
        <section className={"cg-banner " + (urgent ? "urgent" : needsReview ? "warn" : "good")}>
          <strong>{needsReview ? <AlertTriangle size={20}/> : <CheckCircle2 size={20}/>}
            {urgent ? "Urgent help" : needsReview ? "Needs attention" : "No open alerts"}
            {first && " · " + openAlerts.length + " open"}
          </strong>
          {status !== "steady" && (!first || status === "urgent_help" || status === "contact_doctor") && <h2>{statusHeadline(status, caredForName)}</h2>}
          {first && <p className="whitespace-pre-line">{first.message}</p>}
          {analysis && (!first || status === "urgent_help" || status === "contact_doctor") && (analysis.caregiver_note || analysis.senior_message) && <p>{analysis.caregiver_note || analysis.senior_message}</p>}
          {!first && status === "steady" && (overdue || (!medsIsError && missedDoseCount > 0)) &&
            <button className="cg-primary" onClick={() => go(overdue ? "checkin" : "meds")}>
              {overdue ? "Review overdue check-in" : "Review missed doses"}
            </button>}
          {!needsReview && !analysis?.caregiver_note && !analysis?.senior_message && <p>{checkText}</p>}
          {first && <button className="cg-primary" onClick={() => go("alert", first.id)}>Review alert <ChevronRight size={20}/></button>}
          {!first && status !== "steady" && <button className="cg-primary" onClick={() => go("alerts")}>Review update</button>}
        </section>
        <h2>Today</h2>
        <div className="cg-list">
          <CareRow icon={MessageSquare} color="green" title="Check-in" detail={checkText} onClick={() => go("checkin")}/>
          <CareRow icon={Pill} color="pink" title="Medication" detail={!medsIsError && missedDoseCount ? missedDoseCount + " missed this week · " + medText : medText} onClick={() => go("meds")}/>
          <CareRow icon={HeartPulse} title="Vitals" detail={vitalsLoading ? "Loading…" : vitalsIsError ? "Readings unavailable" : latest ? "Last reading " + formatTime(latest) : "No recent readings"} onClick={() => go("vitals")}/>
          <CareRow icon={Brain} color="gold" title="Brain Coach" detail="Practice and progress" onClick={() => go("brain")}/>
        </div>
      </>;
      case "more": return <>
        {!unavailable && <>
        <h2>Care tools</h2>
        <div className="cg-list">
          <CareRow icon={NotebookPen} color="green" title="Care notes" onClick={() => go("notes")}/>
          <CareRow icon={CalendarDays} title="Weekly summary" onClick={() => go("week")}/>
          <CareRow icon={Brain} color="gold" title="Brain Coach" onClick={() => go("brain")}/>
          {refillRow}
        </div>
        </>}
        <h2>Account</h2>
        <div className="cg-list">
          <CareRow icon={UsersRound} title="Switch profile" detail={unavailable ? undefined : name} onClick={switchProfile}/>
          <CareRow icon={Settings} title="Settings" onClick={() => navigate("/settings")}/>
          <CareRow icon={CircleHelp} color="green" title="Help & support" onClick={() => navigate("/settings/help")}/>
        </div>
      </>;
      case "alerts":
      case "resolved": {
        const list = view === "alerts" ? openAlerts : closed;
        return <>
          <div className="cg-tabs">
            <button aria-pressed={view === "alerts"} onClick={() => go("alerts")}>Open · {openAlerts.length}</button>
            <button aria-pressed={view === "resolved"} onClick={() => go("resolved")}>Resolved · {closed.length}</button>
          </div>
          {view === "alerts" && analysis && <section className="cg-banner">
            <strong><meta.Icon size={20}/>{meta.label}</strong>
            <p>{analysis.caregiver_note || analysis.senior_message}</p>
            <small>{formatTime(analysis.analysed_at)}{analysis.acknowledged_at && " · Acknowledged"}</small>
          </section>}
          {list.map(alert => alertCard(alert))}
          {!list.length && <p>{view === "alerts" ? "No open alerts." : "No resolved alerts."}</p>}
          {view === "alerts" && !medsIsError && missedDoseCount > 0 && <CareRow icon={Pill} title="Missed doses" detail={missedDoseCount + " this week"} onClick={() => go("meds")}/>}
          {view === "alerts" && overdue && <CareRow icon={Clock} title="Check-in overdue" onClick={() => go("checkin")}/>}
        </>;
      }
      case "follow":
      case "alert": {
        if (!current) return <button className="cg-link" onClick={() => go("alerts")}>Return to alerts</button>;
        const local = workflow[current.id]?.status || "new";
        if (view === "follow" && !current.resolved_at) return <>
          <h1>Update status</h1>
          <div className="cg-list">{(["new","acknowledged","contacted","watching","resolved"] as const).map(value =>
            <button key={value} className="cg-row" aria-pressed={local === value} onClick={() => {
              updateWorkflow(current.id, value);
              setParams({ view: "alert", alert: current.id }, { replace: true });
            }}>{workflowMeta(value).label}{local === value && <CheckCircle2/>}</button>)}</div>
          <p>{followup} They don’t close the shared alert.</p>
        </>;
        return <>
          {alertCard(current, true)}
          {callButton}
          <button className="cg-link" onClick={() => go("write", current.id)}><NotebookPen/>Add a care note</button>
          <div className="cg-list">
            {!current.resolved_at && <CareRow icon={Clock} title="Follow-up status" detail={workflowMeta(local).label} onClick={() => go("follow", current.id)}/>}
            <CareRow icon={Copy} color="green" title={copiedAlertId === current.id ? "Copied" : "Copy alert"} onClick={() => void copyAlert(current)}/>
          </div>
          <small>{followup}</small>
          <div className="cg-services">{services(current)}
            {contactsFor(current).map(contact => contact.href ?
              <a className="cg-link" key={contact.href} href={contact.href}>{contact.kind === "call" ? "Call " : "Email "}{contact.label}</a>
              : <p key={contact.label}>{contact.label}</p>)}
          </div>
          {!current.resolved_at && local !== "resolved" && <button className="cg-primary" onClick={() => updateWorkflow(current.id, "resolved")}>Mark locally resolved</button>}
          {!current.resolved_at && local === "resolved" && <p>The shared alert remains open.</p>}
        </>;
      }
      case "checkin": return <>
        <div className={"cg-banner " + (overdue ? "warn" : dailyCheckin?.status === "completed" ? "good" : "")}>
          <strong><MessageSquare/> Today’s check-in</strong>
          <h2>{checkText}</h2>
          {!checkinError && dailyCheckin?.latest_checkin && <>
            <p>{dailyCheckin.latest_checkin.highlight}</p><small>{formatTime(dailyCheckin.latest_checkin.completed_at)}</small>
          </>}
        </div>
        <div className="cg-list">
          <CareRow icon={Bell} title="Alerts" onClick={() => go("alerts")}/>
          <CareRow icon={StickyNote} color="green" title="Care notes" onClick={() => go("notes")}/>
        </div>{callButton}
      </>;
      case "meds": return <section data-testid="caregiver-meds-card">
        <h1>Today’s medication</h1>
        <div className="cg-banner"><strong><Pill/>{medText}</strong></div>
        {!medsLoading && !medsIsError && <>
          {!hasFullMedicationSchedule && <p><LockKeyhole size={18}/> The full schedule isn’t shared with you.</p>}
          {!!medicationsToday.length && <div className="cg-list">{medicationsToday.map(m =>
            <CareRow key={m.id} icon={Pill} color="pink" title={m.medication_name}
              detail={[m.dosage, m.scheduled_times?.join(", "), m.takenCountToday + " of " + m.scheduledCountToday + " recorded"].filter(Boolean).join(" · ")}/>)}</div>}
          <h2>Last 7 days</h2>
          {medsData?.sevenDayAdherence?.totalScheduled != null && medsData.sevenDayAdherence.totalTaken != null &&
            <p>{medsData.sevenDayAdherence.totalTaken} of {medsData.sevenDayAdherence.totalScheduled} scheduled doses recorded</p>}
          {missedDoseCount > 0 ? <>
            <strong>{missedDoseCount} missed {missedDoseCount === 1 ? "dose" : "doses"} this week</strong>
            {missedDoses.map((dose,i) => <div key={i} className="cg-banner warn">
              <strong>{dose.medication_name} · {dose.scheduled_time}</strong>
              <p>{formatDate(dose.date)}</p>{services(missedDoseAlertFor(dose))}
            </div>)}
          </> : <p>No missed doses reported in this view.</p>}
        </>}
        {refillRow}
      </section>;
      case "stock":
      case "refills": {
        if (refillLoading) return <p>Loading medication supply…</p>;
        if (!canViewRefills) return <p>Refill information isn’t available.</p>;
        const manage = () => go("stock");

        return <section data-testid="caregiver-refill-access">
          <h1>Medication supply</h1>
          {refillAlerts.map((alert,index) => <MedicationRefillAlertCard key={index} alert={alert}
            canManage={canManageRefills} onOpen={manage} testId={"caregiver-refill-alert-" + index}/>)}
          <div className="cg-list">{refillMedicines.map(m =>
            <CareRow icon={PackageOpen} key={m.medicineId} title={m.medicineName}
              detail={m.daysRemaining == null ? "Supply setup needed" : "About " + m.daysRemaining + " days remaining"}/>)}</div>
          {!refillMedicines.length && <p>No supply details to show.</p>}
          {canManageRefills && refillMedicines.length > 0 && <button className="cg-primary" data-testid="button-caregiver-manage-refills" onClick={manage}>Manage refills</button>}
        </section>;
      }
      case "vitals": return <section data-testid="caregiver-vitals-card">
        <h1>Latest readings</h1>
        {vitalsLoading ? <p>Loading readings…</p> : vitalsIsError ? <p>Vitals access unavailable.</p> : <>
          <div className="cg-list">{vitalsMetrics.map(({key,label,entry,unit}) =>
            <CareRow key={key} icon={key === "hr" ? HeartPulse : Activity} title={label}
              detail={entry?.latest_value ? entry.latest_value + " " + unit + " · " + formatTime(entry.latest_recorded_at) : "No reading"}/>)}</div>
          <h2>Last 7 days</h2>
          {vitalsMetrics.map(({key,label,entry,unit}) => {
            const values = entry?.trend ?? [];
            const max = Math.max(1,...values.map(v => Number(v) || 0));
            return <details key={key} open={key === "hr"} className="cg-trend">
              <summary>{label}</summary>
              {values.some(Boolean) ? <div className="cg-chart">{values.map((v,i) =>
                <div key={i}>{key !== "bp" && <span style={{ height: Math.max(0,Number(v) || 0) / max * 64 }}/>}
                  {v ? v + " " + unit : "—"}</div>)}</div> : <p>No recent readings.</p>}
            </details>;
          })}
        </>}
      </section>;
      case "notes": return <section data-testid="caregiver-notes-card">
        <h1>Recent notes</h1>
        <div className="cg-list">{caregiverNotes.map(n => <CareRow key={n.id} icon={NotebookPen} color="green"
          title={(n.caregiverName || "Caregiver") + " · " + formatTime(n.createdAt)} detail={n.note}/>)}</div>
        {!caregiverNotes.length && <p>No saved care notes yet.</p>}
        <button className="cg-primary" onClick={() => go("write")}><Plus/>Add a note</button>
      </section>;
      case "write": return <>
        <h1>Add a note</h1>
        <textarea value={noteDraft} aria-label="Add caregiver note" placeholder={"Add a note about " + caredForName}
          disabled={saveNoteMutation.isPending} maxLength={1000} rows={6} onChange={event => setNoteDraft(event.target.value)}/>
        <small>{noteDraft.length} / 1,000</small>
        {saveNoteMutation.isError && <p role="alert">Could not save this note. Try again.</p>}
        <button className="cg-primary" disabled={!noteDraft.trim() || saveNoteMutation.isPending} onClick={saveCaregiverNote}>
          {saveNoteMutation.isPending ? "Saving…" : "Save note"}
        </button>
        <button className="cg-link" disabled={saveNoteMutation.isPending} onClick={() => {setNoteDraft(""); backTo();}}>Cancel</button>
      </>;
      case "week": return <>
        <h1>Last 7 days</h1>
        <div className="cg-banner"><strong>{recentAlerts.length} alerts · {recentAlerts.filter(a => severityRank(a.severity) >= 3).length} higher priority</strong></div>
        <div className="cg-list">{recentAlerts.map(a => <CareRow key={a.id} icon={Bell} title={sourceLabel(a.alert_type)}
          detail={formatTime(a.created_at) + (a.resolved_at ? " · Resolved" : " · Open")} onClick={() => go("alert", a.id)}/>)}</div>
        <details><summary>Weekly caregiver digest</summary><p className="whitespace-pre-line">{digestText}</p></details>
        <p>Only share this summary with people authorised to see it.</p>
        <button className="cg-primary" onClick={() => void copyDigest()}><Copy/>{digestCopied ? "Copied" : "Copy summary"}</button>
      </>;
      case "brain": return <CaregiverBrainCoachPanel scope={scope}/>;
      default: return <button className="cg-link" onClick={() => go("today")}>Back to Today</button>;
    }
  }

  if (view === "stock" && !waiting && !unavailable && canManageRefills) {
    return <ServiceGateRoute service="medications">
      <RefillManager caregiverProfileId={caregiverProfileId} caregiverName={name} caregiverScope={scope}/>
    </ServiceGateRoute>;
  }

  return <main className="cg-page">
    <div className="cg-shell" id="care-view" tabIndex={-1}>
      {view === "today" ? <header>
        <VyvaWordmark className="w-[105px]"/>
        <button className="cg-chip" onClick={() => go("more")}><UserRound size={18}/>Caregiver</button>
      </header> : <header>
        <button aria-label="Back" onClick={backTo}><ArrowLeft/></button>
        <div>{titles[view] || "Caregiver"}{!waiting && !unavailable && <small>{name}</small>}</div>
        <button aria-label="Today" onClick={() => go("today")}><House/></button>
      </header>}
      {feedback && <p role="status">{feedback}</p>}
      {content()}
      {["today","alerts","more"].includes(activeTab) && <nav aria-label="Caregiver navigation">
        {([["today","Today",House],["alerts","Alerts",Bell],["more","More",LayoutGrid]] as const).map(([id,label,Icon]) =>
          <button key={id} aria-current={activeTab === id ? "page" : undefined} onClick={() => go(id)}><Icon/>{label}</button>)}
      </nav>}
    </div>
  </main>;
}
