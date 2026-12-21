// src/pages/onboarding/sections/EmergencySection.tsx
import { useState, useEffect, useCallback, useMemo } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { PhoneFrame } from "@/components/onboarding/PhoneFrame";
import { useHomeMasterTheme } from "@/hooks/useHomeMasterTheme";
import "./emergencyContact.css";
import { ProfileVoiceAction } from "@/components/onboarding/ProfileSectionControls";
import { OnboardingCompanionTarget } from "@/components/onboarding/OnboardingCompanionTarget";
import { ProfileVoiceDraftReview } from "@/components/onboarding/ProfileVoiceDraftReview";
import { useOnboardingAgent } from "@/components/onboarding/useOnboardingAgent";
import { useOnboardingElevenLabsSectionRuntime } from "@/components/onboarding/useOnboardingElevenLabsSectionRuntime";
import { createProfileOnboardingAgentSectionConfig } from "@/components/onboarding/profileOnboardingAgentSections";
import SpeakItOverlay from "@/components/onboarding/SpeakItOverlay";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { useQuery } from "@tanstack/react-query";
import { queryClient, apiFetch } from "@/lib/queryClient";
import { useToast } from "@/hooks/use-toast";
import { friendlyError } from "@/lib/apiError";
import { ChevronDown, MapPin, Mic, Pencil, Phone, ShieldCheck, UserRound } from "lucide-react";
import {
  applyProfileVoiceCorrection,
  parseProfileVoiceCommand,
  parseProfileVoiceTranscript,
  type ProfileVoiceDraft,
} from "@/lib/profileVoiceCompletion";

type EmergencyForm = {
  name: string;
  relationship: string;
  primary_phone: string;
  secondary_phone: string;
  address: string;
};

const RELATIONSHIPS = [
  "Spouse or partner",
  "Daughter",
  "Son",
  "Parent",
  "Sibling",
  "Friend",
  "Neighbour",
  "Caregiver",
  "Other",
] as const;

const COUNTRY_CODES = [
  { code: "+34", label: "Spain" },
  { code: "+44", label: "UK" },
  { code: "+1", label: "US / Canada" },
  { code: "+33", label: "France" },
  { code: "+49", label: "Germany" },
  { code: "+351", label: "Portugal" },
  { code: "+39", label: "Italy" },
  { code: "+31", label: "Netherlands" },
  { code: "+353", label: "Ireland" },
] as const;

function splitInternationalPhone(value: string | undefined, fallbackCode = "+34") {
  const trimmed = value?.trim() ?? "";
  const knownCode = [...COUNTRY_CODES]
    .sort((a, b) => b.code.length - a.code.length)
    .find(({ code }) => trimmed.startsWith(code))?.code;
  if (knownCode) return { code: knownCode, number: trimmed.slice(knownCode.length).trim() };
  const match = trimmed.match(/^(\+\d{1,4})\s+(.*)$/);
  return match ? { code: match[1], number: match[2] } : { code: fallbackCode, number: trimmed };
}

function formatInternationalPhone(code: string, number: string) {
  const value = number.trim();
  return value && code && !value.startsWith("+") ? `${code} ${value}` : value;
}

type ContactDraft = EmergencyForm & {
  primaryCode: string;
  secondaryCode: string;
};

function contactDraft(contact?: Partial<EmergencyForm> | null): ContactDraft {
  const primary = splitInternationalPhone(contact?.primary_phone);
  const secondary = splitInternationalPhone(contact?.secondary_phone);
  return {
    name: contact?.name ?? "",
    relationship: contact?.relationship ?? "",
    primary_phone: primary.number,
    primaryCode: primary.code,
    secondary_phone: secondary.number,
    secondaryCode: secondary.code,
    address: contact?.address ?? "",
  };
}

function PhoneField({ kind, draft, update, theme }: {
  kind: "primary" | "secondary";
  draft: ContactDraft;
  update: (changes: Partial<ContactDraft>) => void;
  theme: string;
}) {
  const required = kind === "primary";
  const label = required ? "Phone number" : "Backup phone";
  const key = required ? "primary_phone" : "secondary_phone";
  const codeKey = required ? "primaryCode" : "secondaryCode";
  const code = draft[codeKey];
  return (
    <div>
      <label className="em-label" htmlFor={key}>{label}</label>
      <div className="flex gap-2">
        <Select value={code} onValueChange={(value) => update({ [codeKey]: value })}>
          <SelectTrigger aria-label={`${label} country code, ${code}`}
            data-testid={`select-emergency-${kind}-country-code`} className="em-control em-code">
            <SelectValue>{code}</SelectValue>
          </SelectTrigger>
          <SelectContent className="em-menu" data-theme={theme}>
            {!COUNTRY_CODES.some((item) => item.code === code) && <SelectItem value={code}>{code}</SelectItem>}
            {COUNTRY_CODES.map((item) => (
              <SelectItem key={item.code} value={item.code}>{item.label} {item.code}</SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Input id={key} type="tel" inputMode="tel" autoComplete="off" required={required}
          data-testid={`input-emergency-${kind}-phone`} className="em-control min-w-0"
          value={draft[key]} onChange={(event) => {
            const number = event.target.value;
            // Pasted international numbers can include the prefix already shown in the picker.
            if (number.trim().startsWith("+")) {
              const parsed = splitInternationalPhone(number, code);
              if (parsed.number && !parsed.number.startsWith("+")) {
                update({ [codeKey]: parsed.code, [key]: parsed.number });
                return;
              }
            }
            update({ [key]: number });
          }} />
      </div>
    </div>
  );
}

function ContactSummary({ contact, onEdit }: { contact: ContactDraft; onEdit: () => void }) {
  return (
    <section className="em-card" data-testid="card-emergency-saved" aria-labelledby="contact-name">
      <div className="flex items-center gap-3">
        <span className="em-icon"><UserRound aria-hidden="true" size={26} /></span>
        <div className="min-w-0">
          <h2 className="text-[22px] font-extrabold leading-tight" id="contact-name">{contact.name}</h2>
          {contact.relationship && <p className="mt-1 text-[16px]">{contact.relationship}</p>}
        </div>
      </div>
      <dl className="em-details">
        <div>
          <dt><Phone /> Phone number</dt>
          <dd dir="ltr">{formatInternationalPhone(contact.primaryCode, contact.primary_phone)}</dd>
        </div>
        {contact.secondary_phone && (
          <div>
            <dt><Phone /> Backup phone</dt>
            <dd dir="ltr">{formatInternationalPhone(contact.secondaryCode, contact.secondary_phone)}</dd>
          </div>
        )}
        {contact.address && <div><dt><MapPin /> Address</dt><dd>{contact.address}</dd></div>}
      </dl>
      <button type="button" className="em-primary" data-testid="button-emergency-edit" onClick={onEdit}>
        <Pencil size={18} /> Edit contact
      </button>
    </section>
  );
}

export default function EmergencySection() {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const { toast } = useToast();
  const { theme } = useHomeMasterTheme();
  const [draft, setDraft] = useState<ContactDraft | null>(null);
  const [showExtras, setShowExtras] = useState(false);
  const [saving, setSaving] = useState(false);
  const [speakItOpen, setSpeakItOpen] = useState(false);
  const [voiceDraft, setVoiceDraft] = useState<ProfileVoiceDraft | null>(null);
  const {
    mode: companionMode,
    setMode: setCompanionMode,
    setGuidance,
    clearGuidance,
    registerVoiceAction,
  } = useOnboardingAgent();
  const emergencyAgentSectionConfig = useMemo(
    () =>
      createProfileOnboardingAgentSectionConfig({
        sectionId: "emergency",
        sectionLabel: "Emergency contact",
        voicePrompt: "Tell VYVA your emergency contact's name, relationship, and phone.",
        expectedFields: ["name", "relationship", "primary_phone", "secondary_phone", "address"],
        targetIds: {
          addByVoice: "emergency-add-by-voice",
          draftReview: "emergency-voice-draft",
          reviewSave: "emergency-review-save",
        },
      }),
    [],
  );
  const setVoiceGuidance = useCallback(
    (guidance: Parameters<typeof setGuidance>[0]) => {
      if (companionMode !== "voice") return;
      setGuidance(guidance);
    },
    [companionMode, setGuidance],
  );

  const { startRuntimeCapture } = useOnboardingElevenLabsSectionRuntime({
    sectionConfig: emergencyAgentSectionConfig,
    companionMode,
    setCompanionMode,
    setGuidance,
    setVoiceDraft,
    activeDraftId: () => voiceDraft?.id,
  });

  const startVoiceEmergencyCapture = useCallback(() => {
    void startRuntimeCapture({ fallback: () => setSpeakItOpen(true) });
  }, [startRuntimeCapture]);

  useEffect(() => {
    const unregister = registerVoiceAction({
      id: "profile-emergency-voice-capture",
      label: "Add by voice",
      description: "Say their name, relationship, and phone.",
      sectionConfig: emergencyAgentSectionConfig,
      targetId: emergencyAgentSectionConfig.targetIds?.addByVoice,
      onStart: startVoiceEmergencyCapture,
    });
    return unregister;
  }, [emergencyAgentSectionConfig, registerVoiceAction, startVoiceEmergencyCapture]);

  useEffect(() => {
    if (companionMode !== "voice") {
      clearGuidance();
      return;
    }

    setGuidance({
      voiceStatus: "idle",
      draftStatus: voiceDraft ? "parsed-draft" : "idle",
      currentSectionId: emergencyAgentSectionConfig.sectionId,
      currentSectionLabel: emergencyAgentSectionConfig.sectionLabel,
      currentPrompt: voiceDraft
        ? "Review this contact before adding it."
        : emergencyAgentSectionConfig.voicePrompt,
      activeTargetId: voiceDraft
        ? emergencyAgentSectionConfig.targetIds?.draftReview
        : emergencyAgentSectionConfig.targetIds?.addByVoice,
    });

    return () => clearGuidance();
  }, [clearGuidance, companionMode, emergencyAgentSectionConfig, setGuidance, voiceDraft]);

  const buildEmergencyPayload = (current: ContactDraft) => ({
    emergency_name: current.name,
    emergency_phone: formatInternationalPhone(current.primaryCode, current.primary_phone),
    emergency_role: current.relationship,
    secondary_phone: formatInternationalPhone(current.secondaryCode, current.secondary_phone),
    address: current.address,
  });

  const completePath = () => {
    const returnTo = searchParams.get("returnTo");
    return returnTo
      ? `/onboarding/complete/emergency?returnTo=${encodeURIComponent(returnTo)}`
      : "/onboarding/complete/emergency";
  };

  const { data, isLoading, isError, refetch } = useQuery<{ profile: { emergency_contact?: EmergencyForm } | null }>({
    queryKey: ["/api/onboarding/state"],
  });
  const saved = contactDraft(data?.profile?.emergency_contact);
  const hasContact = Boolean(saved.name.trim() && saved.primary_phone.trim());
  const form = draft ?? saved;
  const update = (changes: Partial<ContactDraft>) => {
    setDraft((previous) => ({ ...(previous ?? saved), ...changes }));
  };
  const cancelEdit = () => {
    setDraft(null);
    setShowExtras(false);
    setVoiceDraft(null);
  };

  const handleSpeakItDone = (transcript: string) => {
    setSpeakItOpen(false);
    const command = parseProfileVoiceCommand("emergency", transcript);
    if (command?.kind === "try-again") {
      startVoiceEmergencyCapture();
      return;
    }
    if (command?.kind === "skip") {
      setVoiceDraft(null);
      setVoiceGuidance({ voiceStatus: "idle", draftStatus: "idle", lastHeardText: transcript });
      return;
    }
    if (command?.kind === "remove" && voiceDraft) {
      const corrected = applyProfileVoiceCorrection(voiceDraft, command);
      setVoiceDraft(corrected);
      setVoiceGuidance({
        voiceStatus: "idle",
        draftStatus: corrected ? "corrected-draft" : "needs-clarification",
        lastHeardText: transcript,
        activeTargetId: corrected
          ? emergencyAgentSectionConfig.targetIds?.draftReview
          : emergencyAgentSectionConfig.targetIds?.addByVoice,
      });
      return;
    }

    const result = parseProfileVoiceTranscript("emergency", transcript);
    if (result.type === "draft") {
      setVoiceDraft(result.draft);
      setVoiceGuidance({
        voiceStatus: "idle",
        draftStatus: "parsed-draft",
        lastHeardText: transcript,
        activeTargetId: emergencyAgentSectionConfig.targetIds?.draftReview,
      });
      return;
    }

    setVoiceGuidance({
      voiceStatus: "error",
      draftStatus: "needs-clarification",
      lastHeardText: transcript,
      error: "VYVA could not find emergency contact details in that.",
      activeTargetId: emergencyAgentSectionConfig.targetIds?.addByVoice,
    });
  };

  const confirmVoiceDraft = () => {
    if (!voiceDraft) return;
    const metadata = voiceDraft.metadata ?? {};
    const primary = splitInternationalPhone(metadata.primary_phone, form.primaryCode);
    const secondary = splitInternationalPhone(metadata.secondary_phone, form.secondaryCode);
    update({
      name: metadata.name ?? form.name,
      relationship: metadata.relationship ?? form.relationship,
      primary_phone: primary.number || form.primary_phone,
      primaryCode: primary.number ? primary.code : form.primaryCode,
      secondary_phone: secondary.number || form.secondary_phone,
      secondaryCode: secondary.number ? secondary.code : form.secondaryCode,
      address: metadata.address ?? form.address,
    });
    setShowExtras(true);
    setVoiceDraft(null);
    setVoiceGuidance({
      voiceStatus: "idle",
      draftStatus: "confirmed-locally",
      activeTargetId: emergencyAgentSectionConfig.targetIds?.reviewSave,
    });
  };

  const isValid = form.name.trim() && /\d/.test(splitInternationalPhone(form.primary_phone).number);

  const handleSave = async () => {
    if (saving || !isValid || isLoading || isError) return;
    setSaving(true);
    let res: Response | undefined;
    try {
      res = await apiFetch("/api/onboarding/section/emergency", {
        method: "POST",
        body: JSON.stringify(buildEmergencyPayload(form)),
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      await queryClient.invalidateQueries({ queryKey: ["/api/onboarding/state"] });
      await queryClient.invalidateQueries({ queryKey: ["/api/profile/readiness"] });
      setVoiceGuidance({ voiceStatus: "idle", draftStatus: "saved" });
      navigate(completePath());
    } catch (err) {
      const msg = await friendlyError(err, res && !res.ok ? res : undefined);
      toast({ title: "Could not save emergency contact", description: msg, variant: "destructive" });
    } finally { setSaving(false); }
  };

  return (
    <PhoneFrame
      subtitle="Emergency contact"
      className="em-contact"
      showBack
      onBack={() => {
        if (saving) return;
        if (hasContact && draft) cancelEdit();
        else navigate("/onboarding/profile");
      }}
      homeMasterBackPath="/dev/home-master/profile"
    >
      <div className="mx-auto max-w-[500px] space-y-4 pb-4">
        {companionMode !== "voice" ? (
          <OnboardingCompanionTarget targetId="emergency-add-by-voice">
            <ProfileVoiceAction
              icon={Mic}
              title="Add by voice"
              description="Say their name, relationship, and phone."
              onClick={startVoiceEmergencyCapture}
              testId="button-emergency-speak-it"
              disabled={isLoading}
            />
          </OnboardingCompanionTarget>
        ) : null}

        {voiceDraft ? (
          <OnboardingCompanionTarget targetId="emergency-voice-draft">
            <ProfileVoiceDraftReview
              draft={voiceDraft}
              confirmLabel="Use these details"
              tryAgainLabel="Try again"
              dismissLabel="Dismiss"
              onConfirm={confirmVoiceDraft}
              onTryAgain={startVoiceEmergencyCapture}
              onDismiss={() => setVoiceDraft(null)}
              onRemoveRow={(value) => {
                const command = parseProfileVoiceCommand("emergency", `remove ${value}`);
                if (!command) return;
                setVoiceDraft((current) =>
                  current ? applyProfileVoiceCorrection(current, command) : current,
                );
                setVoiceGuidance({ voiceStatus: "idle", draftStatus: "corrected-draft" });
              }}
              testId="panel-emergency-voice-draft"
            />
          </OnboardingCompanionTarget>
        ) : null}

        {isLoading ? (
          <Skeleton className="h-64 rounded-[22px]" aria-label="Loading emergency contact" />
        ) : isError ? (
          <div className="em-card">
            <p role="alert">We couldn’t load your contact.</p>
            <button type="button" className="em-primary mt-4" onClick={() => void refetch()}>Try again</button>
          </div>
        ) : voiceDraft ? null : hasContact && !draft ? (
          <ContactSummary contact={saved} onEdit={() => {
            setDraft(saved);
            setShowExtras(Boolean(saved.relationship || saved.secondary_phone || saved.address));
          }} />
        ) : (
          <form onSubmit={(event) => { event.preventDefault(); void handleSave(); }} className="space-y-3">
            <fieldset disabled={saving} className="em-card min-w-0 space-y-3">
              <legend className="sr-only">{hasContact ? "Edit contact" : "Add contact"}</legend>
              {!hasContact && (
                <div className="flex items-center gap-3">
                  <span className="em-icon"><ShieldCheck size={25} aria-hidden="true" /></span>
                  <h2 className="text-[20px] font-extrabold leading-tight">Who should VYVA contact?</h2>
                </div>
              )}
              <div>
                <label htmlFor="emergency-name" className="em-label">Full name</label>
                <Input id="emergency-name" data-testid="input-emergency-name" className="em-control"
                  value={form.name} required autoComplete="off" onChange={(e) => update({ name: e.target.value })} />
              </div>
              <PhoneField kind="primary" draft={form} update={update} theme={theme} />
              <details className="em-extra" open={showExtras}
                onToggle={(event) => setShowExtras(event.currentTarget.open)}>
                <summary data-testid="button-emergency-extras">
                  <span>
                    <strong>Optional details</strong>
                    {!showExtras && <span className="block text-sm mt-0.5">Relationship, backup phone and address</span>}
                  </span>
                  <ChevronDown size={20} aria-hidden="true" />
                </summary>
                <div className="space-y-3">
                  <div>
                    <label className="em-label" htmlFor="emergency-relationship">Relationship to you</label>
                    <Select value={form.relationship || "none"}
                      onValueChange={(value) => update({ relationship: value === "none" ? "" : value })}>
                      <SelectTrigger id="emergency-relationship" data-testid="input-emergency-relationship" className="em-control">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent className="em-menu" data-theme={theme}>
                        <SelectItem value="none">Not specified</SelectItem>
                        {form.relationship && !RELATIONSHIPS.some((value) => value === form.relationship) && (
                          <SelectItem value={form.relationship}>{form.relationship}</SelectItem>
                        )}
                        {RELATIONSHIPS.map((relationship) => (
                          <SelectItem key={relationship} value={relationship}>{relationship}</SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                  <PhoneField kind="secondary" draft={form} update={update} theme={theme} />
                  <div>
                    <label className="em-label" htmlFor="emergency-address">Their address</label>
                    <Input id="emergency-address" data-testid="input-emergency-address" className="em-control"
                      value={form.address} autoComplete="off" onChange={(e) => update({ address: e.target.value })} />
                  </div>
                </div>
              </details>
            </fieldset>
            <div className="flex gap-2">
              {hasContact && (
                <button type="button" className="em-cancel" data-testid="button-emergency-cancel"
                  disabled={saving} onClick={cancelEdit}>
                  Cancel
                </button>
              )}
              <OnboardingCompanionTarget targetId="emergency-review-save" className="flex-1">
                <button type="submit" data-testid="button-emergency-save" disabled={!isValid || saving} className="em-primary">
                  {saving ? "Saving…" : hasContact ? "Save changes" : "Save contact"}
                </button>
              </OnboardingCompanionTarget>
            </div>
          </form>
        )}
      </div>
      {speakItOpen ? (
        <SpeakItOverlay
          title="Tell VYVA your emergency contact"
          hint='e.g. "My emergency contact is Sara, my daughter, phone +34 612 345 678"'
          onDone={handleSpeakItDone}
          onCancel={() => setSpeakItOpen(false)}
        />
      ) : null}
    </PhoneFrame>
  );
}
