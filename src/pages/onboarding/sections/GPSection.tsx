import { useHomeMasterTheme } from "@/hooks/useHomeMasterTheme";
import { useState, useEffect, useRef, useCallback, useMemo } from "react";
import { useNavigate } from "react-router-dom";
import { useToast } from "@/hooks/use-toast";
import { ExternalLink, Mail, MapPin, Mic, Pencil, Phone, Stethoscope } from "lucide-react";
import { OnboardingCompanionModeChip } from "@/components/onboarding/OnboardingCompanionModeChip";
import { OnboardingCompanionTarget } from "@/components/onboarding/OnboardingCompanionTarget";
import "./doctorsProviders.css";
import { AutoSaveStatusBadge } from "@/components/onboarding/AutoSaveStatusBadge";
import { seniorInputClassName } from "@/components/onboarding/ProfileSectionHero";
import { ProfileStandaloneHeader, ProfileVoiceAction } from "@/components/onboarding/ProfileSectionControls";
import { ProfileVoiceDraftReview } from "@/components/onboarding/ProfileVoiceDraftReview";
import { useOnboardingAgent } from "@/components/onboarding/useOnboardingAgent";
import { useOnboardingElevenLabsSectionRuntime } from "@/components/onboarding/useOnboardingElevenLabsSectionRuntime";
import { createProfileOnboardingAgentSectionConfig } from "@/components/onboarding/profileOnboardingAgentSections";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { PlacesSearch, PlaceResult } from "@/components/onboarding/PlacesSearch";
import { useAutoSave } from "@/hooks/useAutoSave";
import { useQuery } from "@tanstack/react-query";
import { queryClient, apiFetch } from "@/lib/queryClient";
import { friendlyError } from "@/lib/apiError";
import type { ProfileVoiceDraft } from "@/lib/profileVoiceCompletion";

type GpProfile = {
  gp_name?: string;
  gp_phone?: string;
  gp_email?: string;
  gp_address?: string;
  gp_maps_url?: string;
  gp_place_id?: string;
};

const GP_COMPANION_TARGETS = {
  addByVoice: "gp-add-by-voice",
  draftReview: "gp-draft-review",
  reviewSave: "gp-review-save",
} as const;

const GPSection = () => {
  const navigate = useNavigate();
  const { isDark } = useHomeMasterTheme();
  const { toast } = useToast();
  const [place, setPlace] = useState<PlaceResult | null>(null);
  const [manualName, setManualName] = useState("");
  const [manualAddress, setManualAddress] = useState("");
  const [manualPhone, setManualPhone] = useState("");
  const [manualEmail, setManualEmail] = useState("");
  const [initialGp, setInitialGp] = useState<PlaceResult | null>(null);
  const [initialGpEmail, setInitialGpEmail] = useState("");
  const [saving, setSaving] = useState(false);
  const [confirmRemove, setConfirmRemove] = useState(false);
  const [removing, setRemoving] = useState(false);
  const [isChangingGP, setIsChangingGP] = useState(false);
  const [voiceDraft, setVoiceDraft] = useState<ProfileVoiceDraft | null>(null);
  const {
    mode: companionMode,
    setMode: setCompanionMode,
    setGuidance,
    clearGuidance,
    registerVoiceAction,
  } = useOnboardingAgent();
  const gpAgentSectionConfig = useMemo(
    () =>
      createProfileOnboardingAgentSectionConfig({
        sectionId: "gp",
        sectionLabel: "GP details",
        voicePrompt: "Tell VYVA your GP or practice name and any contact details you know.",
        expectedFields: ["name", "address", "phone", "email"],
        draftRowLabels: {
          name: "Practice / Surgery name",
          address: "Address",
          phone: "Phone",
          email: "Email",
        },
        targetIds: GP_COMPANION_TARGETS,
      }),
    [],
  );

  const gpDataRef = useRef({ manualName, manualAddress, manualPhone, manualEmail, place });
  useEffect(() => {
    gpDataRef.current = { manualName, manualAddress, manualPhone, manualEmail, place };
  }, [manualName, manualAddress, manualPhone, manualEmail, place]);

  const navTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => { if (navTimerRef.current) clearTimeout(navTimerRef.current); }, []);

  const { data, isLoading } = useQuery<{ profile: GpProfile | null }>({
    queryKey: ["/api/onboarding/state"],
  });

  useEffect(() => {
    if (data?.profile?.gp_name) {
      const p = data.profile;
      const saved: PlaceResult = {
        name: p.gp_name!,
        full_address: p.gp_address ?? "",
        phone: p.gp_phone ?? "",
        google_place_id: p.gp_place_id ?? "",
        google_maps_url: p.gp_maps_url ?? "",
      };
      setInitialGp(saved);
      setPlace(saved);
      setManualName(p.gp_name!);
      setManualAddress(p.gp_address ?? "");
      setManualPhone(p.gp_phone ?? "");
      setManualEmail(p.gp_email ?? "");
      setInitialGpEmail(p.gp_email ?? "");
    }
  }, [data]);

  const { autoSaveStatus, savedFading, retryCountdown, retryNow, scheduleAutoSave, cancelAutoSave, setAutoSaveStatus } = useAutoSave(
    async () => {
      const { manualName, manualAddress, manualPhone, manualEmail, place } = gpDataRef.current;
      if (!manualName.trim()) return;
      const res = await apiFetch("/api/onboarding/section/gp", {
        method: "POST",
        body: JSON.stringify({
          gp_name:     manualName,
          gp_phone:    manualPhone,
          gp_email:    manualEmail,
          gp_address:  manualAddress,
          gp_maps_url: place?.google_maps_url ?? "",
          gp_place_id: place?.google_place_id ?? "",
        }),
      });
      if (!res.ok) {
        const msg = await friendlyError(new Error(), res);
        throw new Error(msg);
      }
    },
    2000,
  );

  const usingSearch = !!place && place !== initialGp;
  // Existing GP edits can be cancelled, so only autosave a first entry.
  const scheduleFirstEntry = () => {
    if (!initialGp) scheduleAutoSave();
  };

  const { startRuntimeCapture } = useOnboardingElevenLabsSectionRuntime({
    sectionConfig: gpAgentSectionConfig,
    companionMode,
    setCompanionMode,
    setGuidance,
    setVoiceDraft,
    existingProfileSummary: () => {
      const current = gpDataRef.current;
      return [
        current.manualName ? `Current GP: ${current.manualName}` : "",
        current.manualAddress ? `Address: ${current.manualAddress}` : "",
        current.manualPhone ? `Phone: ${current.manualPhone}` : "",
        current.manualEmail ? `Email: ${current.manualEmail}` : "",
      ].filter(Boolean).join(". ") || undefined;
    },
    activeDraftId: () => voiceDraft?.id,
  });

  const startVoiceGpCapture = useCallback(() => {
    void startRuntimeCapture({
      fallback: () =>
        toast({
          title: "Voice is not ready",
          description: "Use the fields below, then save when the details look right.",
        }),
    });
  }, [startRuntimeCapture, toast]);

  useEffect(
    () =>
      registerVoiceAction({
        id: "profile-gp-voice-capture",
        label: "Tell VYVA",
        description: "Say the GP or practice name and contact details.",
        sectionId: "gp",
        sectionLabel: gpAgentSectionConfig.sectionLabel,
        targetId: gpAgentSectionConfig.targetIds?.addByVoice,
        sectionConfig: gpAgentSectionConfig,
        onStart: startVoiceGpCapture,
      }),
    [gpAgentSectionConfig, registerVoiceAction, startVoiceGpCapture],
  );

  useEffect(() => {
    if (companionMode !== "voice") {
      clearGuidance();
      return;
    }

    setGuidance({
      voiceStatus: "idle",
      draftStatus: voiceDraft ? "parsed-draft" : "idle",
      currentSectionId: gpAgentSectionConfig.sectionId,
      currentSectionLabel: gpAgentSectionConfig.sectionLabel,
      currentPrompt: voiceDraft
        ? "Review these GP details before adding them locally."
        : gpAgentSectionConfig.voicePrompt,
      activeTargetId: voiceDraft
        ? gpAgentSectionConfig.targetIds?.draftReview
        : gpAgentSectionConfig.targetIds?.addByVoice,
    });

    return () => clearGuidance();
  }, [clearGuidance, companionMode, gpAgentSectionConfig, setGuidance, voiceDraft]);

  const gpDraftRow = useCallback((draft: ProfileVoiceDraft, ids: string[]) => {
    const normalizedIds = new Set(ids.map((id) => id.toLowerCase()));
    return draft.rows.find((row) => normalizedIds.has(row.id.toLowerCase()))?.value ?? "";
  }, []);

  const confirmVoiceDraft = useCallback(() => {
    if (!voiceDraft) return;
    const metadata = voiceDraft.metadata ?? {};
    const name =
      metadata.name ||
      metadata.gp_name ||
      metadata.practice ||
      metadata.provider ||
      gpDraftRow(voiceDraft, ["name", "gp_name", "practice", "provider"]) ||
      voiceDraft.values[0] ||
      "";

    if (!name.trim()) {
      setGuidance({
        voiceStatus: "error",
        draftStatus: "needs-clarification",
        currentSectionId: gpAgentSectionConfig.sectionId,
        currentSectionLabel: gpAgentSectionConfig.sectionLabel,
        currentPrompt: "Please tell VYVA the GP or practice name before adding it.",
        activeTargetId: gpAgentSectionConfig.targetIds?.addByVoice,
      });
      return;
    }

    cancelAutoSave();
    setPlace(null);
    setManualName(name);
    setManualAddress(metadata.address || metadata.gp_address || gpDraftRow(voiceDraft, ["address", "gp_address"]));
    setManualPhone(metadata.phone || metadata.gp_phone || gpDraftRow(voiceDraft, ["phone", "gp_phone"]));
    setManualEmail(metadata.email || metadata.gp_email || gpDraftRow(voiceDraft, ["email", "gp_email"]));
    setConfirmRemove(false);
    setIsChangingGP(true);
    setVoiceDraft(null);
    setGuidance({
      voiceStatus: "thinking",
      draftStatus: "confirmed-locally",
      currentSectionId: gpAgentSectionConfig.sectionId,
      currentSectionLabel: gpAgentSectionConfig.sectionLabel,
      currentPrompt: "I added the GP details locally. Review them, then save when ready.",
      activeTargetId: gpAgentSectionConfig.targetIds?.reviewSave,
    });
  }, [cancelAutoSave, gpAgentSectionConfig, gpDraftRow, setGuidance, voiceDraft]);

  const handleSelect = (p: PlaceResult | null) => {
    if (!p) {
      clearLocalPlace();
      return;
    }
    setPlace(p);
    setManualName(p.name);
    setManualAddress(p.full_address);
    setManualPhone(p.phone);
    setManualEmail("");
    scheduleFirstEntry();
  };

  const clearLocalPlace = () => {
    cancelAutoSave();
    setPlace(null);
    setManualName("");
    setManualAddress("");
    setManualPhone("");
    setManualEmail("");
  };

  const handleCancelChange = () => {
    cancelAutoSave();
    if (initialGp) {
      setPlace(initialGp);
      setManualName(initialGp.name);
      setManualAddress(initialGp.full_address);
      setManualPhone(initialGp.phone);
      setManualEmail(initialGpEmail);
    }
    setIsChangingGP(false);
  };

  const removeGP = async () => {
    if (removing) return;
    cancelAutoSave();
    setRemoving(true);
    let res: Response | undefined;
    try {
      res = await apiFetch("/api/onboarding/section/gp", {
        method: "POST",
        body: JSON.stringify({ gp_name: "", gp_phone: "", gp_email: "", gp_address: "", gp_maps_url: "", gp_place_id: "" }),
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      setPlace(null);
      setInitialGp(null);
      setManualName("");
      setManualAddress("");
      setManualPhone("");
      setManualEmail("");
      setInitialGpEmail("");
      setIsChangingGP(false);
      setAutoSaveStatus("saved");
      await queryClient.invalidateQueries({ queryKey: ["/api/onboarding/state"] });
    } catch (err) {
      const msg = await friendlyError(err, res && !res.ok ? res : undefined);
      toast({ title: "Could not remove GP details", description: msg, variant: "destructive" });
    } finally {
      setConfirmRemove(false);
      setRemoving(false);
    }
  };

  const canSave = usingSearch || manualName.trim().length > 0;

  const handleSave = async () => {
    if (!canSave || saving) return;
    cancelAutoSave();
    setSaving(true);
    let navigating = false;
    let res: Response | undefined;
    try {
      res = await apiFetch("/api/onboarding/section/gp", {
        method: "POST",
        body: JSON.stringify({
          gp_name:     manualName,
          gp_phone:    manualPhone,
          gp_email:    manualEmail,
          gp_address:  manualAddress,
          gp_maps_url: place?.google_maps_url ?? "",
          gp_place_id: place?.google_place_id ?? "",
        }),
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      await queryClient.invalidateQueries({ queryKey: ["/api/onboarding/state"] });
      setAutoSaveStatus("saved");
      navigating = true;
      navTimerRef.current = setTimeout(() => navigate("/onboarding/complete/gp"), 300);
    } catch (err) {
      const msg = await friendlyError(err, res && !res.ok ? res : undefined);
      toast({ title: "Could not save GP details", description: msg, variant: "destructive" });
    } finally {
      if (!navigating) setSaving(false);
    }
  };

  const showSavedCard = !!initialGp && !isChangingGP;

  return (
    <div data-home-master-theme={isDark ? "dark" : "light"} className="home-master-profile-frame dp-screen min-h-screen flex flex-col">
      <ProfileStandaloneHeader title="GP details" backTestId="button-gp-back" onBack={() => navigate(window.location.pathname.startsWith("/dev/profile-overview/") ? "/dev/profile-overview/group/providers" : "/onboarding/profile/group/providers")} />

      <div className="mx-auto w-full max-w-[760px] flex-1 px-4 space-y-4">
        <OnboardingCompanionModeChip
          compact
          compactLabel="VYVA mode"
          voiceLabel="Voice"
          voiceDescription="VYVA can talk you through this page."
          tactileLabel="Touch"
          tactileDescription="Use touch or keyboard controls quietly."
          accessibleLabel="Choose voice or tactile help for GP details"
          statusLabels={{
            idle: "Ready",
            listening: "Listening",
            speaking: "Speaking",
            thinking: "Thinking",
            error: "Needs attention",
          }}
        />

        <AutoSaveStatusBadge autoSaveStatus={autoSaveStatus} savedFading={savedFading}
          retryCountdown={retryCountdown} onRetryNow={retryNow} testId="status-gp-autosave" />

        {companionMode !== "voice" ? (
          <OnboardingCompanionTarget targetId={GP_COMPANION_TARGETS.addByVoice}>
            <ProfileVoiceAction
              icon={Mic}
              title="Tell VYVA your GP details"
              description="Say the practice name, phone, email, or address."
              onClick={startVoiceGpCapture}
              testId="button-gp-voice"
              tone="purple"
              className="bg-white shadow-[0_8px_18px_rgba(53,28,87,0.06)]"
            />
          </OnboardingCompanionTarget>
        ) : null}

        {voiceDraft ? (
          <OnboardingCompanionTarget targetId={GP_COMPANION_TARGETS.draftReview}>
            <ProfileVoiceDraftReview
              draft={voiceDraft}
              confirmLabel="Add these details"
              tryAgainLabel="Try again"
              dismissLabel="Dismiss"
              onConfirm={confirmVoiceDraft}
              onTryAgain={() => {
                setVoiceDraft(null);
                startVoiceGpCapture();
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
              testId="panel-gp-elevenlabs-confirm"
            />
          </OnboardingCompanionTarget>
        ) : null}

        {showSavedCard ? (
          <section className="dp-card p-5" data-testid="card-gp-saved">
            <div className="flex items-center gap-3">
              <span className="dp-icon"><Stethoscope size={24} /></span>
              <h2 data-testid="text-gp-name" className="text-xl font-extrabold leading-tight">{initialGp.name}</h2>
            </div>
            <div className="my-4 space-y-3">
              {initialGp.full_address && (
                <p className="dp-line" data-testid="text-gp-address">
                  <MapPin /><span className="sr-only">Address</span>{initialGp.full_address}
                </p>
              )}
              {initialGp.phone && (
                <p className="dp-line" data-testid="text-gp-phone">
                  <Phone /><span className="sr-only">Phone</span>{initialGp.phone}
                </p>
              )}
              {initialGpEmail && (
                <p className="dp-line" data-testid="text-gp-email">
                  <Mail /><span className="sr-only">Email</span>{initialGpEmail}
                </p>
              )}
              {initialGp.google_maps_url && (
                <a className="dp-action" data-testid="link-gp-maps" href={initialGp.google_maps_url}
                  target="_blank" rel="noreferrer">
                  View on Google Maps <ExternalLink size={16} />
                </a>
              )}
            </div>
            {confirmRemove ? (
              <div className="dp-actions flex-col" role="group" aria-label="Remove GP">
                <strong>Remove this GP from your profile?</strong>
                <div className="flex gap-4">
                  <button className="dp-action" disabled={removing} onClick={() => setConfirmRemove(false)}>Keep GP</button>
                  <button className="dp-action dp-danger" disabled={removing} onClick={removeGP}>
                    {removing ? "Removing…" : "Remove GP"}
                  </button>
                </div>
              </div>
            ) : (
              <div className="dp-actions">
                <button data-testid="button-gp-change" onClick={() => setIsChangingGP(true)} className="dp-action">
                  <Pencil size={17} /> Edit details
                </button>
                <button data-testid="button-gp-remove" onClick={() => setConfirmRemove(true)} className="dp-action dp-danger">
                  Remove GP
                </button>
              </div>
            )}
          </section>
        ) : (
          <>
            <div className="dp-search">
              <h2 className="mb-2 font-bold">{initialGp ? "Find a different GP" : "Find your GP"}</h2>
              <div data-testid="search-gp-places">
                <PlacesSearch
                  category="doctor"
                  onSelect={handleSelect}
                  placeholder="Search by name"
                  initialValue={isChangingGP ? null : initialGp}
                />
              </div>
            </div>

            <div className="dp-card p-4 space-y-3" data-testid="form-gp-details">
              <div>
                <label className="dp-label" htmlFor="gp-name">Doctor or practice name</label>
                {isLoading ? (
                  <Skeleton className="h-10 w-full rounded-md" data-testid="skeleton-gp-name" />
                ) : (
                  <Input
                    id="gp-name" data-testid="input-gp-name"
                    value={manualName}
                    onChange={(e) => { setManualName(e.target.value); setPlace(null); scheduleFirstEntry(); }}
                    placeholder="e.g. Riverside Medical Centre"
                    className={seniorInputClassName}
                  />
                )}
              </div>
              <div>
                <label className="dp-label" htmlFor="gp-address">Address</label>
                {isLoading ? (
                  <Skeleton className="h-10 w-full rounded-md" data-testid="skeleton-gp-address" />
                ) : (
                  <Input
                    id="gp-address" data-testid="input-gp-address"
                    value={manualAddress}
                    onChange={(e) => { setManualAddress(e.target.value); if (place) setPlace(null); scheduleFirstEntry(); }}
                    className={seniorInputClassName}
                  />
                )}
              </div>
              <div>
                <label className="dp-label" htmlFor="gp-phone">Phone number</label>
                {isLoading ? (
                  <Skeleton className="h-10 w-full rounded-md" data-testid="skeleton-gp-phone" />
                ) : (
                  <Input
                    id="gp-phone" data-testid="input-gp-phone"
                    type="tel"
                    value={manualPhone}
                    onChange={(e) => { setManualPhone(e.target.value); scheduleFirstEntry(); }}
                    className={seniorInputClassName}
                  />
                )}
              </div>
              <div>
                <label className="dp-label" htmlFor="gp-email">Email</label>
                {isLoading ? (
                  <Skeleton className="h-10 w-full rounded-md" data-testid="skeleton-gp-email" />
                ) : (
                  <Input
                    id="gp-email" data-testid="input-gp-email"
                    type="email"
                    value={manualEmail}
                    onChange={(e) => { setManualEmail(e.target.value); scheduleFirstEntry(); }}
                    className={seniorInputClassName}
                  />
                )}
              </div>

              {usingSearch && place?.google_maps_url && (
                <a
                  data-testid="link-gp-maps"
                  href={place.google_maps_url}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex min-h-11 items-center rounded-full border border-[#E7DCF8] bg-white px-4 font-body text-[15px] font-black text-vyva-purple no-underline shadow-sm"
                >
                  View on Google Maps</a>
              )}
              {usingSearch && (
                <button
                  data-testid="button-gp-clear-place"
                  onClick={clearLocalPlace}
                  className="dp-action"
                >
                  Clear and enter manually
                </button>
              )}
            </div>
          </>
        )}
      </div>

      <div className="mx-auto w-full max-w-[760px] px-4 py-4 space-y-2">
        {!showSavedCard && (
          <OnboardingCompanionTarget targetId={GP_COMPANION_TARGETS.reviewSave}>
            <button
              data-testid="button-gp-save"
              onClick={handleSave}
              disabled={!canSave || saving}
              className="w-full rounded-full py-4 font-body text-[18px] font-black text-white shadow-[0_14px_28px_rgba(107,33,168,0.22)] disabled:opacity-40"
              style={{ background: "#6B21A8" }}
            >
              {saving ? "Saving..." : "Save GP details"}
            </button>
          </OnboardingCompanionTarget>
        )}
        {isChangingGP && (
          <button
            data-testid="button-gp-cancel-change"
            onClick={handleCancelChange}
            disabled={saving}
            className="w-full rounded-full border border-vyva-border bg-white py-3 font-body text-[15px] font-black text-vyva-text-2"
          >
            Cancel
          </button>
        )}
        {showSavedCard && (
          <button
            data-testid="button-gp-back-to-profile"
            onClick={() => navigate("/onboarding/profile")}
            className="w-full rounded-full py-4 font-body text-[18px] font-black text-white shadow-[0_14px_28px_rgba(107,33,168,0.22)]"
            style={{ background: "#6B21A8" }}
          >
            Back to profile
          </button>
        )}
      </div>
    </div>
  );
};

export default GPSection;
