import { useCallback, useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { useLocation, useNavigate } from "react-router-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { z } from "zod";
import "./careTeam.css";
import type { LucideIcon } from "lucide-react";
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Mail,
  HeartHandshake,
  Mic,
  ShieldCheck,
  Smartphone,
  Stethoscope,
  UserRoundPlus,
  Users,
} from "lucide-react";
import { apiFetch } from "@/lib/queryClient";
import { useToast } from "@/hooks/use-toast";
import { friendlyError } from "@/lib/apiError";
import { PhoneFrame } from "@/components/onboarding/PhoneFrame";
import { OnboardingCompanionTarget } from "@/components/onboarding/OnboardingCompanionTarget";
import { ProfileVoiceAction } from "@/components/onboarding/ProfileSectionControls";
import { ProfileVoiceDraftReview } from "@/components/onboarding/ProfileVoiceDraftReview";
import { ToggleRow } from "@/components/onboarding/ToggleRow";
import { useOnboardingAgent } from "@/components/onboarding/useOnboardingAgent";
import { useOnboardingElevenLabsSectionRuntime } from "@/components/onboarding/useOnboardingElevenLabsSectionRuntime";
import { createProfileOnboardingAgentSectionConfig } from "@/components/onboarding/profileOnboardingAgentSections";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { cn } from "@/lib/utils";
import type { ProfileVoiceDraft } from "@/lib/profileVoiceCompletion";

type Role = "family" | "carer" | "doctor";
type Step = 1 | 2 | 3 | 4 | 5;
type Mode = "roster" | "adding";

interface PersonForm {
  name: string;
  relationship: string;
  phone: string;
  whatsapp: string;
  email: string;
}

interface ConsentState {
  daily_summary: boolean;
  mood_updates: boolean;
  medication_alerts: boolean;
  health_reports: boolean;
  vital_signs: boolean;
  cognitive_results: boolean;
  emergency_alerts: boolean;
  dashboard_access: boolean;
}

interface TeamMember {
  id: string;
  invitee_name: string;
  invitee_phone: string | null;
  invitee_email: string | null;
  role: string;
  relationship: string | null;
  status: string;
  created_at: string;
  expires_at: string;
  accepted_at: string | null;
  latest_delivery_status: string | null;
  latest_delivery_channel: string | null;
  latest_delivery_at: string | null;
}

const defaultConsent = (role: Role): ConsentState => ({
  daily_summary: true,
  mood_updates: role !== "doctor",
  medication_alerts: role === "carer",
  health_reports: role === "doctor",
  vital_signs: role === "carer" || role === "doctor",
  cognitive_results: false,
  emergency_alerts: true,
  dashboard_access: false,
});

const ROLE_LABEL_KEYS: Record<string, string> = {
  family_member: "onboarding.careTeam.roles.familyMember",
  caregiver: "onboarding.careTeam.roles.caregiver",
  doctor: "onboarding.careTeam.roles.doctor",
  family: "onboarding.careTeam.roles.familyMember",
  carer: "onboarding.careTeam.roles.caregiver",
};

const STATUS_BADGE_CLASSES: Record<string, string> = {
  pending: "bg-amber-100 text-amber-800",
  accepted: "bg-green-100 text-green-800",
  declined: "bg-red-100 text-red-700",
  expired: "bg-gray-100 text-gray-600",
  revoked: "bg-red-100 text-red-700",
};

const STATUS_KEY_MAP: Record<string, string> = {
  pending: "onboarding.careTeam.status.pending",
  accepted: "onboarding.careTeam.status.accepted",
  declined: "onboarding.careTeam.status.declined",
  expired: "onboarding.careTeam.status.expired",
  revoked: "onboarding.careTeam.status.revoked",
};

const ROLE_OPTIONS: Array<{
  id: Role;
  icon: LucideIcon;
  titleKey: string;
  bg: string;
  iconColor: string;
}> = [
  {
    id: "family",
    icon: Users,
    titleKey: "onboarding.careTeam.roleOptions.family.title",
    bg: "#F3E8FF",
    iconColor: "#6B21A8",
  },
  {
    id: "carer",
    icon: HeartHandshake,
    titleKey: "onboarding.careTeam.roleOptions.carer.title",
    bg: "#ECFDF5",
    iconColor: "#0A7C4E",
  },
  {
    id: "doctor",
    icon: Stethoscope,
    titleKey: "onboarding.careTeam.roleOptions.doctor.title",
    bg: "#EFF6FF",
    iconColor: "#1D4ED8",
  },
];

const CARE_TEAM_RELATIONSHIP_KEYS = [
  { value: "son", labelKey: "onboarding.careTeam.relationships.son" },
  { value: "daughter", labelKey: "onboarding.careTeam.relationships.daughter" },
  { value: "spouse_partner", labelKey: "onboarding.careTeam.relationships.spousePartner" },
  { value: "sibling", labelKey: "onboarding.careTeam.relationships.sibling" },
  { value: "friend", labelKey: "onboarding.careTeam.relationships.friend" },
  { value: "neighbour", labelKey: "onboarding.careTeam.relationships.neighbour" },
  { value: "professional_carer", labelKey: "onboarding.careTeam.relationships.professionalCarer" },
  { value: "gp", labelKey: "onboarding.careTeam.relationships.gp" },
  { value: "specialist_doctor", labelKey: "onboarding.careTeam.relationships.specialistDoctor" },
  { value: "other", labelKey: "onboarding.careTeam.relationships.other" },
];

function initials(name: string) {
  return name
    .split(" ")
    .map((n) => n[0])
    .join("")
    .slice(0, 2)
    .toUpperCase() || "?";
}

function plainLabel(value: string) {
  return value.replace(/^[^\p{L}\p{N}]+/u, "");
}

const StepDots = ({ current }: { current: number }) => {
  const { t } = useTranslation();
  return (
    <div className="ct-progress">
      <span>{t("onboarding.careTeam.stepDots", { current })}</span>
      {[1, 2, 3, 4].map(n => <span key={n} aria-hidden="true" className={n <= current ? "is-filled" : ""} />)}
    </div>
  );
};

// These are the choices persisted by the invitation service. Its legacy
// cognitive_results field maps to can_view_journal_summaries.
const sharingGroups = [
  { title: "sectionUpdates", items: [
    ["daily_summary", "DailySummary"],
    ["mood_updates", "Mood"],
    ["emergency_alerts", "Emergency"],
  ] },
  { title: "sectionHealth", items: [
    ["medication_alerts", "Medication"],
    ["health_reports", "HealthReports"],
    ["vital_signs", "VitalSigns"],
    ["cognitive_results", "Journal"],
  ] },
  { title: "sectionDashboard", items: [["dashboard_access", "Dashboard"]] },
] as const;

const emailSchema = z.string().trim().email();

const CARE_TEAM_COMPANION_TARGETS = {
  addByVoice: "care-team-add-by-voice",
  draftReview: "care-team-draft-review",
  reviewSave: "care-team-review-save",
} as const;

function careTeamDraftRow(draft: ProfileVoiceDraft, ids: string[]) {
  const normalizedIds = new Set(ids.map((id) => id.toLowerCase()));
  return draft.rows.find((row) => normalizedIds.has(row.id.toLowerCase()))?.value ?? "";
}

function roleFromVoiceValue(value: string | undefined): Role | undefined {
  const cleaned = (value ?? "").toLowerCase();
  if (!cleaned) return undefined;
  if (cleaned.includes("doctor") || cleaned.includes("gp") || cleaned.includes("physician")) return "doctor";
  if (cleaned.includes("carer") || cleaned.includes("caregiver") || cleaned.includes("care")) return "carer";
  if (cleaned.includes("family") || cleaned.includes("relative")) return "family";
  return undefined;
}

export default function CareTeamFlow() {
  const navigate = useNavigate();
  const location = useLocation();
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const { t } = useTranslation();

  const getRoleLabel = (role: string) => {
    const key = ROLE_LABEL_KEYS[role];
    return key ? t(key) : role;
  };

  const getRelationshipLabel = (relationship: string) => {
    const entry = CARE_TEAM_RELATIONSHIP_KEYS.find((r) => r.value === relationship);
    return entry ? t(entry.labelKey) : relationship;
  };

  const getStatusLabel = (status: string) => {
    const key = STATUS_KEY_MAP[status];
    return key ? t(key) : status;
  };

  const getStatusClass = (status: string) => STATUS_BADGE_CLASSES[status] ?? STATUS_BADGE_CLASSES.pending;
  const careTeamTitle = t("profile.overview.sections.careTeam.title");
  const frame = { subtitle: plainLabel(t("onboarding.careTeam.rosterTitle")), layout: "settings", className: "care-team" } as const;
  const sharingLabel = (label: string) => t(`onboarding.careTeam.step3.toggle${label}Title`);

  const [mode, setMode] = useState<Mode>("roster");
  const [step, setStep] = useState<Step>(1);
  const [role, setRole] = useState<Role>("family");
  const [person, setPerson] = useState<PersonForm>({ name: "", relationship: "", phone: "", whatsapp: "", email: "" });
  const [consent, setConsent] = useState<ConsentState>(defaultConsent("family"));
  const emailValid = emailSchema.safeParse(person.email).success;
  const [deliveryIssue, setDeliveryIssue] = useState(false);
  const [saving, setSaving] = useState(false);
  const [confirmingRevokeId, setConfirmingRevokeId] = useState<string | null>(null);
  const [actionLoadingId, setActionLoadingId] = useState<string | null>(null);
  const [voiceDraft, setVoiceDraft] = useState<ProfileVoiceDraft | null>(null);
  const {
    mode: companionMode,
    setMode: setCompanionMode,
    setGuidance,
    clearGuidance,
    registerVoiceAction,
  } = useOnboardingAgent();
  const careTeamAgentSectionConfig = useMemo(
    () =>
      createProfileOnboardingAgentSectionConfig({
        sectionId: "care-team",
        sectionLabel: careTeamTitle,
        voicePrompt: "Tell VYVA who you want to add to your care team and their contact details.",
        expectedFields: ["name", "relationship", "role", "phone", "email"],
        draftRowLabels: {
          name: "Name",
          relationship: "Relationship",
          role: "Role",
          phone: "Phone",
          email: "Email",
        },
        targetIds: CARE_TEAM_COMPANION_TARGETS,
      }),
    [careTeamTitle],
  );
  const returnState = location.state && typeof location.state === "object"
    ? location.state as Record<string, unknown>
    : null;
  const conciergeReturnTo = returnState?.returnTo === "/concierge" ? "/concierge" : null;

  const setP = (field: keyof PersonForm, value: string) => setPerson((prev) => ({ ...prev, [field]: value }));
  const setC = (field: keyof ConsentState, value: boolean) => setConsent((prev) => ({ ...prev, [field]: value }));

  const selectRole = (nextRole: Role) => {
    setRole(nextRole);
    setConsent(defaultConsent(nextRole));
  };

  const { data: rosterData, isLoading: rosterLoading, isError: rosterError } = useQuery<{ members: TeamMember[] }>({
    queryKey: ["/api/onboarding/careteam"],
  });

  const members = rosterData?.members ?? [];

  const { startRuntimeCapture } = useOnboardingElevenLabsSectionRuntime({
    sectionConfig: careTeamAgentSectionConfig,
    companionMode,
    setCompanionMode,
    setGuidance,
    setVoiceDraft,
    existingProfileSummary: () =>
      members
        .map((member) =>
          [
            member.invitee_name,
            member.relationship ? getRelationshipLabel(member.relationship) : "",
            getRoleLabel(member.role),
          ].filter(Boolean).join(" - "),
        )
        .join("; ") || undefined,
    activeDraftId: () => voiceDraft?.id,
  });

  const startVoiceCareTeamCapture = useCallback(() => {
    setMode("adding");
    setStep(2);
    void startRuntimeCapture({
      fallback: () =>
        toast({
          title: "Voice is not ready",
          description: "Use the fields below, then review the invitation before sending.",
        }),
    });
  }, [startRuntimeCapture, toast]);

  useEffect(
    () =>
      registerVoiceAction({
        id: "profile-care-team-voice-capture",
        label: "Tell VYVA",
        description: "Say the care team member's name and contact details.",
        sectionId: "care-team",
        sectionLabel: careTeamAgentSectionConfig.sectionLabel,
        targetId: careTeamAgentSectionConfig.targetIds?.addByVoice,
        sectionConfig: careTeamAgentSectionConfig,
        onStart: startVoiceCareTeamCapture,
      }),
    [careTeamAgentSectionConfig, registerVoiceAction, startVoiceCareTeamCapture],
  );

  useEffect(() => {
    if (companionMode !== "voice") {
      clearGuidance();
      return;
    }

    setGuidance({
      voiceStatus: "idle",
      draftStatus: voiceDraft ? "parsed-draft" : "idle",
      currentSectionId: careTeamAgentSectionConfig.sectionId,
      currentSectionLabel: careTeamAgentSectionConfig.sectionLabel,
      currentPrompt: voiceDraft
        ? "Review this care team member before adding them locally."
        : careTeamAgentSectionConfig.voicePrompt,
      activeTargetId: voiceDraft
        ? careTeamAgentSectionConfig.targetIds?.draftReview
        : careTeamAgentSectionConfig.targetIds?.addByVoice,
    });

    return () => clearGuidance();
  }, [careTeamAgentSectionConfig, clearGuidance, companionMode, setGuidance, voiceDraft]);

  const startAddFlow = () => {
    setPerson({ name: "", relationship: "", phone: "", whatsapp: "", email: "" });
    setRole("family");
    setConsent(defaultConsent("family"));
    setStep(1);
    setMode("adding");
  };

  const confirmVoiceDraft = useCallback(() => {
    if (!voiceDraft) return;
    const metadata = voiceDraft.metadata ?? {};
    const name =
      metadata.name ||
      metadata.invitee_name ||
      metadata.contact ||
      careTeamDraftRow(voiceDraft, ["name", "invitee_name", "contact"]) ||
      voiceDraft.values[0] ||
      "";
    const phone =
      metadata.phone ||
      metadata.invitee_phone ||
      metadata.primary_phone ||
      careTeamDraftRow(voiceDraft, ["phone", "invitee_phone", "primary_phone"]);
    const relationship =
      metadata.relationship ||
      careTeamDraftRow(voiceDraft, ["relationship"]);
    const email =
      metadata.email ||
      metadata.invitee_email ||
      careTeamDraftRow(voiceDraft, ["email", "invitee_email"]);
    const nextRole = roleFromVoiceValue(
      metadata.role ||
      metadata.providerType ||
      metadata.provider_type ||
      careTeamDraftRow(voiceDraft, ["role", "providerType", "provider_type"]),
    );

    if (!name.trim()) {
      setGuidance({
        voiceStatus: "error",
        draftStatus: "needs-clarification",
        currentSectionId: careTeamAgentSectionConfig.sectionId,
        currentSectionLabel: careTeamAgentSectionConfig.sectionLabel,
        currentPrompt: "Please tell VYVA the person's name before adding them.",
        activeTargetId: careTeamAgentSectionConfig.targetIds?.addByVoice,
      });
      return;
    }

    setMode("adding");
    setStep(2);
    if (nextRole) {
      setRole(nextRole);
      setConsent(defaultConsent(nextRole));
    }
    setPerson((prev) => ({
      ...prev,
      name,
      relationship: relationship || prev.relationship,
      phone: phone || prev.phone,
      whatsapp: phone || prev.whatsapp,
      email: email || prev.email,
    }));
    setVoiceDraft(null);
    setGuidance({
      voiceStatus: "thinking",
      draftStatus: "confirmed-locally",
      currentSectionId: careTeamAgentSectionConfig.sectionId,
      currentSectionLabel: careTeamAgentSectionConfig.sectionLabel,
      currentPrompt: "I added the contact details locally. Review them before continuing.",
      activeTargetId: careTeamAgentSectionConfig.targetIds?.reviewSave,
    });
  }, [careTeamAgentSectionConfig, setGuidance, voiceDraft]);

  const backToRoster = () => {
    setStep(1);
    setMode("roster");
  };

  const revokeInvitation = async (id: string) => {
    setConfirmingRevokeId(null);
    setActionLoadingId(id);
    let res: Response | undefined;
    try {
      res = await apiFetch(`/api/onboarding/careteam/${id}`, { method: "PATCH" });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      await queryClient.invalidateQueries({ queryKey: ["/api/onboarding/careteam"] });
    } catch (err) {
      const msg = await friendlyError(err, res && !res.ok ? res : undefined);
      toast({ title: t("onboarding.careTeam.toastRemoveError"), description: msg, variant: "destructive" });
    } finally {
      setActionLoadingId(null);
    }
  };

  const resendInvitation = async (id: string) => {
    setActionLoadingId(id);
    let res: Response | undefined;
    try {
      res = await apiFetch(`/api/onboarding/careteam/${id}/resend`, { method: "POST" });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      await queryClient.invalidateQueries({ queryKey: ["/api/onboarding/careteam"] });
    } catch (err) {
      const msg = await friendlyError(err, res && !res.ok ? res : undefined);
      toast({ title: t("onboarding.careTeam.toastResendError"), description: msg, variant: "destructive" });
    } finally {
      setActionLoadingId(null);
    }
  };

  const handleSendInvite = async () => {
    if (saving) return;
    setMode("adding");
    setSaving(true);
    let res: Response | undefined;
    try {
      res = await apiFetch("/api/onboarding/section/careteam", {
        method: "POST",
        body: JSON.stringify({ role, person, consent, invite_channel: "sms" }),
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      await queryClient.invalidateQueries({ queryKey: ["/api/onboarding/careteam"] });
      const result = await res.json().catch(() => ({})) as { delivery?: { failed: number } };
      const failed = Boolean(result.delivery?.failed);
      setDeliveryIssue(failed);
      if (conciergeReturnTo) {
        if (failed) toast({ title: t("onboarding.careTeam.deliveryIssue"), variant: "destructive" });
        navigate(conciergeReturnTo, {
          state: {
            providerSetupHelpRequested: {
              setupReason: typeof returnState?.setupReason === "string" ? returnState.setupReason : "",
              conciergeResume: returnState?.conciergeResume ?? null,
              helperName: person.name.trim(),
            },
          },
        });
        return;
      }
      setStep(5);
    } catch (err) {
      const msg = await friendlyError(err, res && !res.ok ? res : undefined);
      toast({ title: t("onboarding.careTeam.toastInviteError"), description: msg, variant: "destructive" });
    } finally {
      setSaving(false);
    }
  };

  const effectiveMode: Mode = mode === "roster" && !rosterLoading && !rosterError && members.length === 0 ? "adding" : mode;

  useEffect(() => {
    document.querySelector(".care-team[data-testid=phone-frame]")?.scrollIntoView?.({ block: "start" });
  }, [effectiveMode, step]);

  if (effectiveMode === "roster") {
    if (rosterLoading) {
      return (
        <PhoneFrame {...frame} showBack onBack={() => navigate("/onboarding/profile/group/care-team")} homeMasterBackPath="/dev/home-master/profile">
          <div className="flex items-center justify-center py-20">
            <div className="font-body text-[15px] font-semibold text-vyva-text-3">{t("onboarding.careTeam.loading")}</div>
          </div>
        </PhoneFrame>
      );
    }

    if (rosterError) {
      return (
        <PhoneFrame {...frame} showBack onBack={() => navigate("/onboarding/profile/group/care-team")} homeMasterBackPath="/dev/home-master/profile">
          <div className="flex flex-col items-center gap-4 px-5 py-16 text-center">
            <div className="flex h-14 w-14 items-center justify-center rounded-2xl bg-red-50 text-red-600">
              <AlertTriangle size={28} />
            </div>
            <div>
              <p className="font-body text-[18px] font-black text-vyva-text-1">{t("onboarding.careTeam.errorTitle")}</p>
              <p className="mt-1 font-body text-[14px] leading-relaxed text-vyva-text-2">{t("onboarding.careTeam.errorMessage")}</p>
            </div>
            <Button
              data-testid="button-careteam-retry"
              variant="outline"
              onClick={() => queryClient.refetchQueries({ queryKey: ["/api/onboarding/careteam"] })}
              className="h-12 rounded-full border-purple-200 px-6 text-[15px] font-black text-purple-700"
            >
              {t("onboarding.careTeam.retry")}
            </Button>
          </div>
        </PhoneFrame>
      );
    }

    return (
      <PhoneFrame {...frame} showBack onBack={() => navigate("/onboarding/profile/group/care-team")} homeMasterBackPath="/dev/home-master/profile">
        <div className="ct-stack">
          <Button className="ct-primary" data-testid="button-careteam-add-another" onClick={startAddFlow}>
            <UserRoundPlus size={20} aria-hidden="true" /> {t("onboarding.careTeam.addAnother")}
          </Button>
          <div className="ct-panel ct-roster">
            {members.map(member => {
              const isLoading = actionLoadingId === member.id;
              const isConfirming = confirmingRevokeId === member.id;
              const canRevoke = member.status === "pending" || member.status === "accepted";
              const canResend = member.status === "pending" || member.status === "expired";
              const deliveryFailed = member.latest_delivery_status === "failed" && member.status === "pending";
              const delivering = ["queued", "sending"].includes(member.latest_delivery_status ?? "") && member.status === "pending";
              const detail = member.relationship ? getRelationshipLabel(member.relationship) : getRoleLabel(member.role);
              return (
                <details
                  key={member.id}
                  data-testid={`card-careteam-member-${member.id}`}
                  onToggle={event => {
                    if (!event.currentTarget.open && isConfirming) setConfirmingRevokeId(null);
                  }}
                >
                  <summary className="ct-person">
                    <span className="ct-avatar" data-role={member.role} aria-hidden="true">{initials(member.invitee_name)}</span>
                    <span className="ct-person-text">
                      <strong>{member.invitee_name}</strong>
                      <span>{detail}</span>
                    </span>
                    <span className={cn("ct-badge", getStatusClass(deliveryFailed ? "declined" : member.status))}>
                      {deliveryFailed ? t("onboarding.careTeam.failed") : delivering ? t("onboarding.careTeam.step4.sending") : getStatusLabel(member.status)}
                    </span>
                    <ChevronDown size={18} aria-hidden="true" />
                  </summary>
                  <div className="ct-member-details">
                    {member.relationship && getRoleLabel(member.role) !== detail && <p>{getRoleLabel(member.role)}</p>}
                    {member.invitee_phone && <p>{member.invitee_phone}</p>}
                    {member.invitee_email && <p>{member.invitee_email}</p>}
                    {deliveryFailed && <p className="ct-danger">{t("onboarding.careTeam.deliveryIssue")}</p>}
                    {isConfirming ? (
                      <div className="ct-confirm">
                        <p>{member.status === "accepted"
                          ? t("onboarding.careTeam.confirmRemoveAccess", { name: member.invitee_name })
                          : t("onboarding.careTeam.confirmCancelInvite", { name: member.invitee_name })}</p>
                        <div className="ct-actions">
                          <button type="button" data-testid={`button-careteam-revoke-cancel-${member.id}`} onClick={() => setConfirmingRevokeId(null)}>
                            {t("onboarding.careTeam.keep")}
                          </button>
                          <button type="button" className="ct-danger" disabled={isLoading}
                            data-testid={`button-careteam-revoke-confirm-${member.id}`} onClick={() => revokeInvitation(member.id)}>
                            {isLoading ? t("onboarding.careTeam.removing") : member.status === "accepted" ? t("onboarding.careTeam.yesRemove") : t("onboarding.careTeam.yesCancel")}
                          </button>
                        </div>
                      </div>
                    ) : (canResend || canRevoke) && (
                      <div className="ct-actions">
                        {canResend && (
                          <button type="button" data-testid={`button-careteam-resend-${member.id}`}
                            disabled={isLoading} onClick={() => resendInvitation(member.id)}>
                            {isLoading ? t("onboarding.careTeam.resending") : t("onboarding.careTeam.resendInvite")}
                          </button>
                        )}
                        {canRevoke && (
                          <button type="button" className="ct-danger" data-testid={`button-careteam-revoke-${member.id}`}
                            disabled={isLoading} onClick={() => setConfirmingRevokeId(member.id)}>
                            {member.status === "accepted" ? t("onboarding.careTeam.removeAccess") : t("onboarding.careTeam.cancelInvite")}
                          </button>
                        )}
                      </div>
                    )}
                  </div>
                </details>
              );
            })}
          </div>
          <button type="button" className="ct-sharing-link" onClick={() => navigate("/settings/privacy")}>
            <ShieldCheck size={22} /> {t("onboarding.careTeam.manageSharing")} <ChevronRight className="ml-auto" size={18} />
          </button>
          <button type="button" className="ct-link" onClick={() => navigate("/onboarding/profile")}>
            {t("onboarding.careTeam.doneBack")}
          </button>
        </div>
      </PhoneFrame>
    );
  }

  if (step === 1) {
    return (
      <PhoneFrame
        {...frame}
        showBack
        onBack={() => (members.length > 0 ? backToRoster() : navigate("/onboarding/profile"))}
        homeMasterBackPath={members.length === 0 ? "/dev/home-master/profile" : undefined}
        showAllSections
        onAllSections={() => navigate("/onboarding/profile")}
      >
        <div className="ct-stack ct-invite-start">
          <StepDots current={1} />
          <h2>{plainLabel(t("onboarding.careTeam.step1.heading"))}</h2>
          <div className="grid gap-3">
            {ROLE_OPTIONS.map(opt => {
              const Icon = opt.icon;
              const selected = role === opt.id;
              return (
                <button key={opt.id} type="button" aria-pressed={selected}
                  data-testid={`button-careteam-role-${opt.id}`} className="ct-role" onClick={() => selectRole(opt.id)}>
                  <span className="ct-avatar" style={{ background: opt.bg, color: opt.iconColor }}><Icon size={24} /></span>
                  <span>{t(opt.titleKey)}</span>
                  {selected ? <CheckCircle2 size={22} className="ml-auto" /> : <span className="ct-radio ml-auto" />}
                </button>
              );
            })}
          </div>
          <p className="ct-note"><ShieldCheck size={20} />{t("onboarding.careTeam.step1.infoBanner")}</p>
          <Button className="ct-primary" data-testid="button-careteam-step1-continue" onClick={() => setStep(2)}>
            {t("onboarding.careTeam.step1.continue")}
          </Button>
        </div>
      </PhoneFrame>
    );
  }

  if (step === 2) {
    return (
      <PhoneFrame {...frame} showBack onBack={() => setStep(1)}>
        <div className="ct-stack">
          <StepDots current={2} />
          <h2>{t("onboarding.careTeam.step2.heading")}</h2>
          {companionMode !== "voice" ? (
            <OnboardingCompanionTarget targetId={CARE_TEAM_COMPANION_TARGETS.addByVoice}>
              <ProfileVoiceAction
                icon={Mic}
                title={t("onboarding.careTeam.voiceAction.title", "Tell VYVA")}
                description={t(
                  "onboarding.careTeam.voiceAction.description",
                  "Say their name, relationship, and contact details.",
                )}
                onClick={startVoiceCareTeamCapture}
                testId="button-careteam-voice"
                tone="purple"
                className="bg-white shadow-[0_8px_18px_rgba(53,28,87,0.06)]"
              />
            </OnboardingCompanionTarget>
          ) : null}

          {voiceDraft ? (
            <OnboardingCompanionTarget targetId={CARE_TEAM_COMPANION_TARGETS.draftReview}>
              <ProfileVoiceDraftReview
                draft={voiceDraft}
                confirmLabel={t("onboarding.careTeam.voiceDraft.confirm", "Add these details")}
                tryAgainLabel={t("onboarding.careTeam.voiceDraft.tryAgain", "Try again")}
                dismissLabel={t("onboarding.careTeam.voiceDraft.dismiss", "Dismiss")}
                onConfirm={confirmVoiceDraft}
                onTryAgain={() => {
                  setVoiceDraft(null);
                  startVoiceCareTeamCapture();
                }}
                onDismiss={() => setVoiceDraft(null)}
                onRemoveRow={(value) =>
                  setVoiceDraft((current) => current
                    ? {
                        ...current,
                        rows: current.rows.filter((row) => row.value !== value),
                        values: current.values.filter((rowValue) => rowValue !== value),
                      }
                    : current)
                }
                testId="panel-careteam-elevenlabs-confirm"
              />
            </OnboardingCompanionTarget>
          ) : null}

          <div className="ct-panel ct-fields">
            <label>
              <span>{t("onboarding.careTeam.step2.labelName")}</span>
              <Input data-testid="input-careteam-name" required value={person.name}
                onChange={event => setP("name", event.target.value)} />
            </label>
            <label>
              <span>{t("onboarding.careTeam.step2.labelPhone")}</span>
              <Input data-testid="input-careteam-phone" type="tel" required value={person.phone}
                onChange={event => setP("phone", event.target.value)} />
            </label>
            <label>
              <span>{t("onboarding.careTeam.step2.labelEmail")}</span>
              <Input data-testid="input-careteam-email" type="email" required value={person.email}
                aria-invalid={Boolean(person.email && !emailValid)} aria-describedby={person.email && !emailValid ? "careteam-email-hint" : undefined}
                onChange={event => setP("email", event.target.value)} />
              {person.email && !emailValid && (
                <small id="careteam-email-hint" className="ct-danger">{t("onboarding.careTeam.checkEmail")}</small>
              )}
            </label>
            <details open={Boolean(person.relationship || person.whatsapp) || undefined}>
              <summary>{t("onboarding.careTeam.moreDetails")} <ChevronDown size={18} /></summary>
              <Select value={person.relationship} onValueChange={value => setP("relationship", value)}>
                <SelectTrigger aria-label={t("onboarding.careTeam.step2.labelRelationship")}><SelectValue placeholder={t("onboarding.careTeam.step2.labelRelationship")} /></SelectTrigger>
                <SelectContent>
                  {CARE_TEAM_RELATIONSHIP_KEYS.map(item => (
                    <SelectItem key={item.value} value={item.value}>{t(item.labelKey)}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <label>
                <span>{t("onboarding.careTeam.step2.labelWhatsapp")}</span>
                <Input type="tel" value={person.whatsapp} onChange={event => setP("whatsapp", event.target.value)} />
              </label>
            </details>
          </div>
          <OnboardingCompanionTarget targetId={CARE_TEAM_COMPANION_TARGETS.reviewSave}>
            <Button className="ct-primary" data-testid="button-careteam-step2-continue" onClick={() => setStep(3)}
              disabled={!person.name.trim() || !person.phone.trim() || !emailValid}>
              {t("onboarding.careTeam.step2.continue")}
            </Button>
          </OnboardingCompanionTarget>
        </div>
      </PhoneFrame>
    );
  }

  if (step === 3) {
    return (
      <PhoneFrame {...frame} showBack onBack={() => setStep(2)}>
        <div className="ct-stack ct-permissions">
          <StepDots current={3} />
          <h2>{t("onboarding.careTeam.step3.heading", { name: person.name })}</h2>
          {sharingGroups.map(group => (
            <section key={group.title} className="ct-panel">
              <h3>{plainLabel(t(`onboarding.careTeam.step3.${group.title}`))}</h3>
              {group.items.map(([key, label]) => (
                <ToggleRow key={key} title={sharingLabel(label)}
                  description={t(`onboarding.careTeam.step3.toggle${label}Desc`, { name: person.name })}
                  checked={consent[key]} onChange={value => setC(key, value)} />
              ))}
            </section>
          ))}
          <p className="ct-note"><ShieldCheck size={20} />{t("onboarding.careTeam.step3.footerNote")}</p>
          <Button className="ct-primary" onClick={() => setStep(4)}>{t("onboarding.careTeam.step3.confirm")}</Button>
        </div>
      </PhoneFrame>
    );
  }

  if (step === 4) {
    const selected = sharingGroups.flatMap(group => group.items.filter(([key]) => consent[key]));
    return (
      <PhoneFrame {...frame} showBack onBack={() => setStep(3)}>
        <div className="ct-stack">
          <StepDots current={4} />
          <h2>{t("onboarding.careTeam.step4.heading", { name: person.name })}</h2>
          <div className="ct-panel">
            <div className="ct-person">
              <span className="ct-avatar" aria-hidden="true">{initials(person.name)}</span>
              <div className="ct-person-text">
                <strong>{person.name}</strong>
                <span>{getRoleLabel(role)}</span>
              </div>
              <button type="button" className="ct-link ml-auto" aria-label={t("onboarding.careTeam.step2.heading") + " · " + t("common.edit", "Edit")} onClick={() => setStep(2)}>{t("common.edit", "Edit")}</button>
            </div>
            <div className="ct-contacts">
              <p><Smartphone size={18} />{person.phone.trim()}</p>
              <p><Mail size={18} />{person.email.trim()}</p>
            </div>
          </div>
          <section className="ct-panel ct-review">
            <div className="flex items-center justify-between gap-2">
              <h3>{t("onboarding.careTeam.shared")}</h3>
              <button type="button" className="ct-link" aria-label={t("onboarding.careTeam.shared") + " · " + t("common.edit", "Edit")} onClick={() => setStep(3)}>{t("common.edit", "Edit")}</button>
            </div>
            <ul>
              {selected.map(([key, label]) => <li key={key}><Check size={17} />{sharingLabel(label)}</li>)}
            </ul>
            {!selected.length && <p>{t("onboarding.careTeam.none")}</p>}
          </section>
          <p className="ct-note"><ShieldCheck size={20} />{t("onboarding.careTeam.step4.subtitle", { name: person.name })}</p>
          <Button className="ct-primary" onClick={handleSendInvite} disabled={saving}>
            {saving ? t("onboarding.careTeam.step4.sending") : t("onboarding.careTeam.step4.sendInvitation")}
          </Button>
        </div>
      </PhoneFrame>
    );
  }

  return (
    <PhoneFrame {...frame}>
      <div className="ct-stack ct-result">
        <div className="ct-panel" role="status">
          <span className="ct-result-icon">{deliveryIssue ? <AlertTriangle size={32} /> : <CheckCircle2 size={36} />}</span>
          <h2>{deliveryIssue ? t("onboarding.careTeam.deliveryIssue") : t("onboarding.careTeam.step5.heading", { name: person.name })}</h2>
          <p>{deliveryIssue ? t("onboarding.careTeam.retryDelivery") : t("onboarding.careTeam.step5.infoBanner", { name: person.name })}</p>
        </div>
        <Button className="ct-primary" onClick={backToRoster}>{t("onboarding.careTeam.step5.done")}</Button>
        <button type="button" className="ct-link" data-testid="button-careteam-add-another-done" onClick={startAddFlow}>
          <UserRoundPlus size={19} /> {t("onboarding.careTeam.step5.addAnother")}
        </button>
      </div>
    </PhoneFrame>
  );
}
