// src/pages/onboarding/sections/CognitiveSection.tsx
import { useState, useEffect, useRef, useCallback, useMemo } from "react";
import { useNavigate } from "react-router-dom";
import { PhoneFrame } from "@/components/onboarding/PhoneFrame";
import { ProfileSectionHero } from "@/components/onboarding/ProfileSectionHero";
import { SeniorChoiceChips, type SeniorChoiceOption } from "@/components/onboarding/SeniorChoiceChips";
import { ProfileVoiceAction } from "@/components/onboarding/ProfileSectionControls";
import { ProfileVoiceDraftReview } from "@/components/onboarding/ProfileVoiceDraftReview";
import { OnboardingCompanionTarget } from "@/components/onboarding/OnboardingCompanionTarget";
import { useOnboardingAgent } from "@/components/onboarding/useOnboardingAgent";
import { useOnboardingElevenLabsSectionRuntime } from "@/components/onboarding/useOnboardingElevenLabsSectionRuntime";
import { createProfileOnboardingAgentSectionConfig } from "@/components/onboarding/profileOnboardingAgentSections";
import SpeakItOverlay from "@/components/onboarding/SpeakItOverlay";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import { useQuery } from "@tanstack/react-query";
import { queryClient, apiFetch } from "@/lib/queryClient";
import type { AutoSaveStatus } from "@/hooks/useAutoSave";
import { useToast } from "@/hooks/use-toast";
import { friendlyError } from "@/lib/apiError";
import {
  activateB2CBrainCoachAssignment,
  createB2CBrainCoachAssignmentIntent,
  defaultB2CBrainCoachAssignmentChoices,
  loadCurrentB2CBrainCoachAssignment,
  previewB2CBrainCoachAssignment,
  type B2CBrainCoachAssignmentChoices,
  type BrainCoachAssignmentVersionView,
} from "@/lib/brainCoachAssignments";
import {
  BRAIN_COACH_THEMES,
  type BrainCoachCompiledAssignment,
  type BrainCoachGoal,
  type BrainCoachMode,
  type BrainCoachModePolicy,
  type BrainCoachTheme,
  type BrainCoachThemePriority,
} from "../../../../shared/brainCoachAssignment";
import { BadgeCheck, Brain, Clock3, MessagesSquare, Mic, Moon, Repeat, Sparkles, Sun } from "lucide-react";
import {
  applyProfileVoiceCorrection,
  createSimpleChoiceVoiceDraft,
  parseProfileVoiceCommand,
  type ProfileVoiceDraft,
} from "@/lib/profileVoiceCompletion";

type CognitiveForm = {
  memory_difficulties: string;
  cognitive_diagnosis: string;
  session_length_mins: number;
  training_time: string;
  pace: string;
  variety: string;
  communication_style: string;
};

const MEMORY_OPTIONS: SeniorChoiceOption[] = [
  { value: "none", label: "No concerns", description: "VYVA can keep a normal pace.", icon: <BadgeCheck size={17} /> },
  { value: "mild", label: "Mild support", description: "Helpful prompts and reminders.", icon: <Brain size={17} /> },
  { value: "moderate", label: "More support", description: "Simpler steps and more repetition.", icon: <MessagesSquare size={17} /> },
];

const DIAGNOSIS_OPTIONS: SeniorChoiceOption[] = [
  { value: "none", label: "None", icon: <BadgeCheck size={17} /> },
  { value: "mci", label: "MCI", description: "Mild cognitive impairment.", icon: <Brain size={17} /> },
  { value: "early_dementia", label: "Early dementia", icon: <Brain size={17} /> },
  { value: "alzheimers", label: "Alzheimer's", icon: <Brain size={17} /> },
  { value: "parkinsons", label: "Parkinson's", icon: <Brain size={17} /> },
  { value: "other", label: "Other", icon: <Sparkles size={17} /> },
];

const SESSION_OPTIONS: SeniorChoiceOption[] = [
  { value: "5", label: "5 min", icon: <Clock3 size={17} /> },
  { value: "10", label: "10 min", icon: <Clock3 size={17} /> },
  { value: "15", label: "15 min", icon: <Clock3 size={17} /> },
  { value: "20", label: "20 min", icon: <Clock3 size={17} /> },
];

const TRAINING_TIME_OPTIONS: SeniorChoiceOption[] = [
  { value: "morning", label: "Morning", icon: <Sun size={17} /> },
  { value: "afternoon", label: "Afternoon", icon: <Sun size={17} /> },
  { value: "no_preference", label: "Any time", icon: <Clock3 size={17} /> },
];

const PACE_OPTIONS: SeniorChoiceOption[] = [
  { value: "normal", label: "Normal", icon: <BadgeCheck size={17} /> },
  { value: "slower", label: "Slower", icon: <MessagesSquare size={17} /> },
  { value: "very_slow", label: "Very slow", icon: <MessagesSquare size={17} /> },
];

const VARIETY_OPTIONS: SeniorChoiceOption[] = [
  { value: "variety", label: "Prefer variety", icon: <Sparkles size={17} /> },
  { value: "repeating", label: "Enjoy repeating", icon: <Repeat size={17} /> },
];

const STYLE_OPTIONS: SeniorChoiceOption[] = [
  { value: "standard", label: "Standard", icon: <MessagesSquare size={17} /> },
  { value: "simpler", label: "Simpler language", icon: <MessagesSquare size={17} /> },
  { value: "very_simple", label: "Very simple", description: "More repetition and shorter steps.", icon: <Moon size={17} /> },
];

const GOAL_OPTIONS: SeniorChoiceOption[] = [
  { value: "general_stimulation", label: "Keep my mind active", icon: <Sparkles size={17} /> },
  { value: "memory_support", label: "Support memory", icon: <Brain size={17} /> },
  { value: "attention_support", label: "Improve focus", icon: <BadgeCheck size={17} /> },
  { value: "language", label: "Practise words", icon: <MessagesSquare size={17} /> },
  { value: "mixed", label: "A balanced mix", icon: <Repeat size={17} /> },
];

const MODE_OPTIONS: SeniorChoiceOption[] = [
  { value: "touch", label: "Touch", description: "Use activities on the screen.", icon: <BadgeCheck size={17} /> },
  { value: "voice", label: "Voice", description: "Listen and answer aloud.", icon: <Mic size={17} /> },
  { value: "either", label: "Either", description: "Choose Touch or Voice each session.", icon: <Sparkles size={17} /> },
];

const FREQUENCY_OPTIONS: SeniorChoiceOption[] = [
  { value: "1", label: "Once a week", icon: <Clock3 size={17} /> },
  { value: "3", label: "3 days a week", icon: <Clock3 size={17} /> },
  { value: "5", label: "5 days a week", icon: <Clock3 size={17} /> },
];

const DIFFICULTY_OPTIONS: SeniorChoiceOption[] = [
  { value: "gentler", label: "Gentler", description: "Build confidence gradually.", icon: <Moon size={17} /> },
  { value: "balanced", label: "Balanced", description: "Adjust automatically over time.", icon: <BadgeCheck size={17} /> },
  { value: "challenging", label: "More challenge", description: "Progress when results support it.", icon: <Sparkles size={17} /> },
];

const THEME_LABELS: Record<BrainCoachTheme, string> = {
  memory: "Memory",
  focus_attention: "Focus & attention",
  language_verbal: "Language & words",
  reasoning_problem_solving: "Reasoning",
  everyday_thinking: "Everyday thinking",
  orientation: "Orientation",
};

const PRIORITY_LABELS: Record<BrainCoachThemePriority, string> = {
  off: "Off",
  standard: "Included",
  high: "Priority",
};

function nextThemePriority(value: BrainCoachThemePriority): BrainCoachThemePriority {
  if (value === "off") return "standard";
  if (value === "standard") return "high";
  return "off";
}

export default function CognitiveSection() {
  const navigate = useNavigate();
  const { toast } = useToast();
  const [form, setForm] = useState<CognitiveForm>({
    memory_difficulties: "none",
    cognitive_diagnosis: "none",
    session_length_mins: 15,
    training_time: "morning",
    pace: "normal",
    variety: "variety",
    communication_style: "standard",
  });
  const [saving, setSaving] = useState(false);
  const [assignmentChoices, setAssignmentChoices] = useState<B2CBrainCoachAssignmentChoices>(
    () => defaultB2CBrainCoachAssignmentChoices(),
  );
  const [assignmentPreview, setAssignmentPreview] = useState<BrainCoachCompiledAssignment | null>(null);
  const [assignmentBusy, setAssignmentBusy] = useState<"preview" | "activate" | null>(null);
  const [assignmentError, setAssignmentError] = useState<string | null>(null);
  const [speakItOpen, setSpeakItOpen] = useState(false);
  const [voiceDraft, setVoiceDraft] = useState<ProfileVoiceDraft | null>(null);
  const [autoSaveStatus, setAutoSaveStatus] = useState<AutoSaveStatus>("idle");
  const {
    mode: companionMode,
    setMode: setCompanionMode,
    setGuidance,
    clearGuidance,
    registerVoiceAction,
  } = useOnboardingAgent();
  const cognitiveAgentSectionConfig = useMemo(
    () =>
      createProfileOnboardingAgentSectionConfig({
        sectionId: "cognitive",
        sectionLabel: "Cognitive profile",
        voicePrompt: "Tell VYVA your memory support, pace, and brain coach preferences.",
        expectedFields: [
          "memory_difficulties",
          "cognitive_diagnosis",
          "session_length_mins",
          "training_time",
          "pace",
          "variety",
          "communication_style",
        ],
        targetIds: {
          addByVoice: "cognitive-add-by-voice",
          draftReview: "cognitive-voice-draft",
          reviewSave: "cognitive-review-save",
        },
      }),
    [],
  );
  const savedFading = false;
  const retryCountdown = null;
  const retryNow = () => undefined;
  const cancelAutoSave = () => undefined;

  const formRef = useRef(form);
  const assignmentLoadedRef = useRef(false);
  useEffect(() => { formRef.current = form; }, [form]);

  const { data, isLoading } = useQuery<{ profile: { cognitive?: CognitiveForm } | null }>({
    queryKey: ["/api/onboarding/state"],
  });

  const currentAssignmentQuery = useQuery<{ assignment: BrainCoachAssignmentVersionView | null }>({
    queryKey: ["/api/brain-coach/assignments/current"],
    queryFn: loadCurrentB2CBrainCoachAssignment,
    retry: false,
  });

  useEffect(() => {
    const saved = (data?.profile as { cognitive?: CognitiveForm } | null)?.cognitive;
    if (saved) {
      setForm((prev) => ({ ...prev, ...saved }));
    }
  }, [data]);

  useEffect(() => {
    if (assignmentLoadedRef.current || currentAssignmentQuery.isLoading) return;
    assignmentLoadedRef.current = true;
    const active = currentAssignmentQuery.data?.assignment;
    if (!active) return;
    setAssignmentChoices({
      goal: active.intent.goal,
      themePriorities: active.intent.themePriorities,
      modePolicy: active.intent.modePolicy,
      sessionsPerWeek: active.intent.cadence.sessionsPerWeek,
      difficultyGuidance: {
        touch: active.intent.difficulty.touch?.guidance ?? "balanced",
        voice: active.intent.difficulty.voice?.guidance ?? "balanced",
      },
    });
    setForm((current) => ({
      ...current,
      session_length_mins: active.intent.session.targetMinutes,
      training_time: active.intent.cadence.preferredTime,
      pace: active.intent.interaction?.pace ?? current.pace,
      variety: active.intent.interaction?.variety ?? current.variety,
      communication_style: active.intent.interaction?.communicationStyle ?? current.communication_style,
    }));
  }, [currentAssignmentQuery.data?.assignment, currentAssignmentQuery.isLoading]);

  const setVoiceGuidance = useCallback(
    (guidance: Parameters<typeof setGuidance>[0]) => {
      if (companionMode !== "voice") return;
      setGuidance(guidance);
    },
    [companionMode, setGuidance],
  );

  const { startRuntimeCapture } = useOnboardingElevenLabsSectionRuntime({
    sectionConfig: cognitiveAgentSectionConfig,
    companionMode,
    setCompanionMode,
    setGuidance,
    setVoiceDraft,
    activeDraftId: () => voiceDraft?.id,
  });

  const startVoiceCognitiveCapture = useCallback(() => {
    void startRuntimeCapture({ fallback: () => setSpeakItOpen(true) });
  }, [startRuntimeCapture]);

  useEffect(() => {
    const unregister = registerVoiceAction({
      id: "profile-cognitive-voice-capture",
      label: "Add by voice",
      description: "Say pace, memory, or session preferences.",
      sectionConfig: cognitiveAgentSectionConfig,
      targetId: cognitiveAgentSectionConfig.targetIds?.addByVoice,
      onStart: startVoiceCognitiveCapture,
    });
    return unregister;
  }, [cognitiveAgentSectionConfig, registerVoiceAction, startVoiceCognitiveCapture]);

  useEffect(() => {
    if (companionMode !== "voice") {
      clearGuidance();
      return;
    }

    setGuidance({
      voiceStatus: "idle",
      draftStatus: voiceDraft ? "parsed-draft" : "idle",
      currentSectionId: cognitiveAgentSectionConfig.sectionId,
      currentSectionLabel: cognitiveAgentSectionConfig.sectionLabel,
      currentPrompt: voiceDraft ? "Review these brain coach preferences before applying them." : cognitiveAgentSectionConfig.voicePrompt,
      activeTargetId: voiceDraft
        ? cognitiveAgentSectionConfig.targetIds?.draftReview
        : cognitiveAgentSectionConfig.targetIds?.addByVoice,
    });

    return () => clearGuidance();
  }, [clearGuidance, cognitiveAgentSectionConfig, companionMode, setGuidance, voiceDraft]);

  const set = (field: string, value: string | number) => {
    setForm((prev) => ({ ...prev, [field]: value }));
    setAutoSaveStatus("idle");
  };

  const assignmentIntent = useMemo(() => createB2CBrainCoachAssignmentIntent({
    choices: assignmentChoices,
    preferences: {
      sessionLengthMins: form.session_length_mins,
      trainingTime: form.training_time,
      pace: form.pace,
      variety: form.variety,
      communicationStyle: form.communication_style,
    },
    language: typeof navigator === "undefined" ? "en-GB" : navigator.language,
    timezone: Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC",
  }), [assignmentChoices, form.communication_style, form.pace, form.session_length_mins, form.training_time, form.variety]);

  useEffect(() => {
    setAssignmentPreview(null);
    setAssignmentError(null);
  }, [assignmentIntent]);

  const updateGoal = (goal: BrainCoachGoal) => {
    const defaults = defaultB2CBrainCoachAssignmentChoices(goal);
    setAssignmentChoices((current) => ({
      ...current,
      goal,
      themePriorities: defaults.themePriorities,
    }));
  };

  const updateTheme = (theme: BrainCoachTheme) => {
    setAssignmentChoices((current) => ({
      ...current,
      themePriorities: {
        ...current.themePriorities,
        [theme]: nextThemePriority(current.themePriorities[theme]),
      },
    }));
  };

  const handleAssignmentPreview = async () => {
    setAssignmentBusy("preview");
    setAssignmentError(null);
    try {
      const result = await previewB2CBrainCoachAssignment(assignmentIntent);
      setAssignmentPreview(result.preview);
    } catch (error) {
      setAssignmentError(error instanceof Error ? error.message : "Brain Coach plan could not be checked");
    } finally {
      setAssignmentBusy(null);
    }
  };

  const handleAssignmentActivation = async () => {
    if (!assignmentPreview || assignmentPreview.status === "red") return;
    setAssignmentBusy("activate");
    setAssignmentError(null);
    try {
      const result = await activateB2CBrainCoachAssignment(assignmentIntent, assignmentPreview.status === "amber");
      queryClient.setQueryData(["/api/brain-coach/assignments/current"], { assignment: result.assignment });
      toast({ title: `Brain Coach plan v${result.assignment.version} is active` });
    } catch (error) {
      setAssignmentError(error instanceof Error ? error.message : "Brain Coach plan could not be activated");
    } finally {
      setAssignmentBusy(null);
    }
  };

  const createCognitiveDraft = (transcript: string) => {
    const lower = transcript.toLowerCase();
    const metadata: Record<string, string> = {};
    if (lower.includes("mild")) metadata.memory_difficulties = "mild";
    if (lower.includes("moderate") || lower.includes("more support")) metadata.memory_difficulties = "moderate";
    if (lower.includes("no concerns") || lower.includes("no memory")) metadata.memory_difficulties = "none";
    if (lower.includes("mci")) metadata.cognitive_diagnosis = "mci";
    if (lower.includes("dementia")) metadata.cognitive_diagnosis = "early_dementia";
    if (lower.includes("alzheimer")) metadata.cognitive_diagnosis = "alzheimers";
    if (lower.includes("parkinson")) metadata.cognitive_diagnosis = "parkinsons";
    const session = lower.match(/\b(5|10|15|20)\s*(?:minute|min)\b/);
    if (session?.[1]) metadata.session_length_mins = session[1];
    if (lower.includes("morning")) metadata.training_time = "morning";
    if (lower.includes("afternoon")) metadata.training_time = "afternoon";
    if (lower.includes("any time") || lower.includes("no preference")) metadata.training_time = "no_preference";
    if (lower.includes("very slow")) metadata.pace = "very_slow";
    else if (lower.includes("slower") || lower.includes("slow")) metadata.pace = "slower";
    else if (lower.includes("normal pace")) metadata.pace = "normal";
    if (lower.includes("repeat")) metadata.variety = "repeating";
    if (lower.includes("variety")) metadata.variety = "variety";
    if (lower.includes("very simple")) metadata.communication_style = "very_simple";
    else if (lower.includes("simple") || lower.includes("simpler")) metadata.communication_style = "simpler";
    else if (lower.includes("standard")) metadata.communication_style = "standard";

    const labels: Record<string, string> = {
      none: "No concerns",
      mild: "Mild support",
      moderate: "More support",
      mci: "MCI",
      early_dementia: "Early dementia",
      alzheimers: "Alzheimer's",
      parkinsons: "Parkinson's",
      no_preference: "Any time",
      very_slow: "Very slow",
      slower: "Slower",
      normal: "Normal",
      repeating: "Enjoy repeating",
      variety: "Prefer variety",
      very_simple: "Very simple",
      simpler: "Simpler language",
      standard: "Standard",
      morning: "Morning",
      afternoon: "Afternoon",
    };
    const rows = Object.entries(metadata).map(([field, value]) => `${field}: ${labels[value] ?? value}`);
    return createSimpleChoiceVoiceDraft({
      section: "cognitive",
      kind: "cognitive",
      title: "Review cognitive preferences",
      helper: "VYVA found these brain coach settings. Apply them only if they look right.",
      label: "Preference",
      values: rows,
      metadata,
    });
  };

  const handleSpeakItDone = (transcript: string) => {
    setSpeakItOpen(false);
    const command = parseProfileVoiceCommand("cognitive", transcript);
    if (command?.kind === "try-again") {
      startVoiceCognitiveCapture();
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
      setVoiceGuidance({ voiceStatus: "idle", draftStatus: corrected ? "corrected-draft" : "needs-clarification" });
      return;
    }
    const draft = createCognitiveDraft(transcript);
    if (!draft) {
      setVoiceGuidance({
        voiceStatus: "error",
        draftStatus: "needs-clarification",
        lastHeardText: transcript,
        error: "VYVA could not find cognitive preferences in that.",
        activeTargetId: cognitiveAgentSectionConfig.targetIds?.addByVoice,
      });
      return;
    }
    setVoiceDraft(draft);
    setVoiceGuidance({
      voiceStatus: "idle",
      draftStatus: "parsed-draft",
      lastHeardText: transcript,
      activeTargetId: cognitiveAgentSectionConfig.targetIds?.draftReview,
    });
  };

  const confirmVoiceDraft = () => {
    if (!voiceDraft) return;
    const metadata = voiceDraft.metadata ?? {};
    setForm((prev) => ({
      ...prev,
      ...metadata,
      session_length_mins: metadata.session_length_mins
        ? Number(metadata.session_length_mins)
        : prev.session_length_mins,
    }));
    setVoiceDraft(null);
    setAutoSaveStatus("idle");
    setVoiceGuidance({
      voiceStatus: "idle",
      draftStatus: "confirmed-locally",
      activeTargetId: cognitiveAgentSectionConfig.targetIds?.reviewSave,
    });
  };

  const handleSave = async () => {
    if (saving) return;
    cancelAutoSave();
    setSaving(true);
    let res: Response | undefined;
    try {
      res = await apiFetch("/api/onboarding/section/cognitive", {
        method: "POST",
        body: JSON.stringify(form),
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      await queryClient.invalidateQueries({ queryKey: ["/api/onboarding/state"] });
      setAutoSaveStatus("saved");
      setVoiceGuidance({ voiceStatus: "idle", draftStatus: "saved" });
      navigate("/onboarding/complete/cognitive");
    } catch (err) {
      const msg = await friendlyError(err, res && !res.ok ? res : undefined);
      toast({ title: "Could not save cognitive profile", description: msg, variant: "destructive" });
    } finally {
      setSaving(false);
    }
  };

  const SelectSkeleton = () => <Skeleton className="h-11 w-full rounded-lg" />;

  return (
    <PhoneFrame subtitle="Interaction preferences" showBack onBack={() => navigate("/onboarding/profile/group/preferences")}>
      <div className="flex flex-col gap-7 px-1 pb-6 pt-5 sm:px-2 md:px-3">
        <ProfileSectionHero
          hideTitle
          icon={Brain}
          title="Brain coach"
          kicker="Personal pace"
          description="Help VYVA choose the right pace, language, and brain-training rhythm for calmer daily support."
          badges={[
            { label: "Memory support", color: "purple" },
            { label: "Gentle coaching", color: "blue" },
            { label: "Private by default", color: "green" },
          ]}
          autoSave={{ autoSaveStatus, savedFading, retryCountdown, onRetryNow: retryNow, testId: "status-cognitive-autosave" }}
        />

        {companionMode !== "voice" ? (
          <OnboardingCompanionTarget targetId="cognitive-add-by-voice">
            <ProfileVoiceAction
              icon={Mic}
              title="Add by voice"
              description="Say pace, memory, or brain coach preferences."
              onClick={startVoiceCognitiveCapture}
              testId="button-cognitive-speak-it"
              disabled={isLoading}
            />
          </OnboardingCompanionTarget>
        ) : null}

        {voiceDraft ? (
          <OnboardingCompanionTarget targetId="cognitive-voice-draft">
            <ProfileVoiceDraftReview
              draft={voiceDraft}
              confirmLabel="Apply preferences"
              tryAgainLabel="Try again"
              dismissLabel="Dismiss"
              onConfirm={confirmVoiceDraft}
              onTryAgain={startVoiceCognitiveCapture}
              onDismiss={() => setVoiceDraft(null)}
              onRemoveRow={(value) => {
                const command = parseProfileVoiceCommand("cognitive", `remove ${value}`);
                if (!command) return;
                setVoiceDraft((current) => current ? applyProfileVoiceCorrection(current, command) : current);
                setVoiceGuidance({ voiceStatus: "idle", draftStatus: "corrected-draft" });
              }}
              testId="panel-cognitive-voice-draft"
            />
          </OnboardingCompanionTarget>
        ) : null}

        <section className="space-y-5 rounded-[18px] border border-[#E5D7F2] bg-[#FBF8FE] p-4" data-testid="brain-coach-assignment-config">
          <div>
            <p className="text-[12px] font-black uppercase tracking-[0.12em] text-[#6b21a8]">Your Brain Coach plan</p>
            <h2 className="mt-1 text-[19px] font-black text-gray-800">Choose how you want to practise</h2>
            <p className="mt-1 text-[13px] font-semibold leading-relaxed text-gray-600">
              VYVA checks your choices against activities that are ready in your language before anything is activated.
            </p>
            {currentAssignmentQuery.data?.assignment ? (
              <p className="mt-2 text-[12px] font-bold text-emerald-700" data-testid="brain-coach-current-assignment">
                Plan v{currentAssignmentQuery.data.assignment.version} · {currentAssignmentQuery.data.assignment.state}
              </p>
            ) : null}
          </div>

          <div className="space-y-3">
            <Label className="text-[15px] font-extrabold text-gray-700">What would you like to support?</Label>
            <SeniorChoiceChips
              options={GOAL_OPTIONS}
              value={assignmentChoices.goal}
              onChange={(value) => updateGoal(value as BrainCoachGoal)}
              testIdPrefix="chip-brain-coach-goal"
            />
          </div>

          <div className="space-y-3">
            <div>
              <Label className="text-[15px] font-extrabold text-gray-700">Activity mix</Label>
              <p className="mt-1 text-[12px] font-semibold text-gray-500">Tap a theme to cycle between Off, Included and Priority.</p>
            </div>
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              {BRAIN_COACH_THEMES.map((theme) => {
                const priority = assignmentChoices.themePriorities[theme];
                return (
                  <button
                    key={theme}
                    type="button"
                    onClick={() => updateTheme(theme)}
                    className={`rounded-[12px] border px-3 py-3 text-left transition ${priority === "high"
                      ? "border-[#6b21a8] bg-[#F3E8FF]"
                      : priority === "standard" ? "border-[#C4B5FD] bg-white" : "border-gray-200 bg-gray-50 opacity-70"}`}
                    data-testid={`brain-coach-theme-${theme}`}
                  >
                    <span className="block text-[13px] font-black text-gray-800">{THEME_LABELS[theme]}</span>
                    <span className="mt-1 block text-[11px] font-bold uppercase tracking-wide text-[#6b21a8]">{PRIORITY_LABELS[priority]}</span>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="space-y-3">
            <Label className="text-[15px] font-extrabold text-gray-700">How would you like to practise?</Label>
            <SeniorChoiceChips
              options={MODE_OPTIONS}
              value={assignmentChoices.modePolicy}
              onChange={(value) => setAssignmentChoices((current) => ({ ...current, modePolicy: value as BrainCoachModePolicy }))}
              testIdPrefix="chip-brain-coach-mode"
            />
          </div>

          <div className="space-y-3">
            <Label className="text-[15px] font-extrabold text-gray-700">Weekly rhythm</Label>
            <SeniorChoiceChips
              options={FREQUENCY_OPTIONS}
              value={String(assignmentChoices.sessionsPerWeek)}
              onChange={(value) => setAssignmentChoices((current) => ({ ...current, sessionsPerWeek: Number(value) }))}
              testIdPrefix="chip-brain-coach-frequency"
            />
          </div>

          {(assignmentChoices.modePolicy === "either"
            ? (["touch", "voice"] as BrainCoachMode[])
            : ([assignmentChoices.modePolicy] as BrainCoachMode[])).map((mode) => (
            <div className="space-y-3" key={mode}>
              <Label className="text-[15px] font-extrabold text-gray-700">
                {assignmentChoices.modePolicy === "either"
                  ? `${mode === "touch" ? "Touch" : "Voice"} challenge level`
                  : "Challenge level"}
              </Label>
              <SeniorChoiceChips
                options={DIFFICULTY_OPTIONS}
                value={assignmentChoices.difficultyGuidance[mode]}
                onChange={(value) => setAssignmentChoices((current) => ({
                  ...current,
                  difficultyGuidance: {
                    ...current.difficultyGuidance,
                    [mode]: value as B2CBrainCoachAssignmentChoices["difficultyGuidance"][BrainCoachMode],
                  },
                }))}
                testIdPrefix={`chip-brain-coach-difficulty-${mode}`}
              />
            </div>
          ))}

          <Button
            type="button"
            variant="outline"
            className="h-12 w-full rounded-full border-[#6b21a8] font-black text-[#6b21a8]"
            onClick={handleAssignmentPreview}
            disabled={assignmentBusy !== null}
            data-testid="button-brain-coach-preview"
          >
            {assignmentBusy === "preview" ? "Checking activities..." : "Check my plan"}
          </Button>

          {assignmentPreview ? (
            <div
              className={`rounded-[14px] border p-4 ${assignmentPreview.status === "green"
                ? "border-emerald-300 bg-emerald-50"
                : assignmentPreview.status === "amber" ? "border-amber-300 bg-amber-50" : "border-red-300 bg-red-50"}`}
              data-testid={`brain-coach-preview-${assignmentPreview.status}`}
            >
              <p className="text-[15px] font-black capitalize text-gray-800">{assignmentPreview.status} plan check</p>
              <p className="mt-1 text-[12px] font-semibold leading-relaxed text-gray-600">
                {assignmentPreview.status === "green"
                  ? "Your plan has eligible activities and is ready to activate."
                  : assignmentPreview.status === "amber"
                    ? "Your plan can run with the limits shown below."
                    : "This plan cannot replace your current plan yet."}
              </p>
              {assignmentPreview.issues.length ? (
                <ul className="mt-2 space-y-1 text-[12px] font-semibold text-gray-700">
                  {assignmentPreview.issues.slice(0, 4).map((issue, index) => <li key={`${issue.code}-${index}`}>• {issue.message}</li>)}
                </ul>
              ) : null}
              {assignmentPreview.status !== "red" ? (
                <Button
                  type="button"
                  className="mt-3 h-11 w-full rounded-full bg-[#6b21a8] font-black hover:bg-[#5b1a8f]"
                  onClick={handleAssignmentActivation}
                  disabled={assignmentBusy !== null}
                  data-testid="button-brain-coach-activate"
                >
                  {assignmentBusy === "activate"
                    ? "Activating..."
                    : assignmentPreview.status === "amber" ? "Accept limits and activate" : "Activate this plan"}
                </Button>
              ) : null}
            </div>
          ) : null}

          {assignmentError ? (
            <p className="rounded-[12px] border border-red-200 bg-red-50 p-3 text-[12px] font-bold text-red-700" role="alert">
              {assignmentError}
            </p>
          ) : null}
        </section>

        <div className="flex flex-col gap-7">
          <div className="space-y-3">
            <Label className="text-[15px] font-extrabold text-gray-700">Memory support</Label>
            {isLoading ? <SelectSkeleton /> : (
              <SeniorChoiceChips
                options={MEMORY_OPTIONS}
                value={form.memory_difficulties}
                onChange={(v) => set("memory_difficulties", v)}
                testIdPrefix="chip-cognitive-memory"
              />
            )}
          </div>

          <div className="space-y-3">
            <Label className="text-[15px] font-extrabold text-gray-700">Diagnosis, if any</Label>
            {isLoading ? <SelectSkeleton /> : (
              <SeniorChoiceChips
                options={DIAGNOSIS_OPTIONS}
                value={form.cognitive_diagnosis}
                onChange={(v) => set("cognitive_diagnosis", v)}
                testIdPrefix="chip-cognitive-diagnosis"
              />
            )}
          </div>

          <div className="space-y-3">
            <Label className="text-[15px] font-extrabold text-gray-700">Brain coach sessions</Label>
            {isLoading ? <SelectSkeleton /> : (
              <SeniorChoiceChips
                options={SESSION_OPTIONS}
                value={String(form.session_length_mins)}
                onChange={(v) => set("session_length_mins", parseInt(v))}
                testIdPrefix="chip-cognitive-session"
              />
            )}
          </div>

          <div className="space-y-3">
            <Label className="text-[15px] font-extrabold text-gray-700">Best time of day</Label>
            {isLoading ? <SelectSkeleton /> : (
              <SeniorChoiceChips
                options={TRAINING_TIME_OPTIONS}
                value={form.training_time}
                onChange={(v) => set("training_time", v)}
                testIdPrefix="chip-cognitive-time"
              />
            )}
          </div>

          <div className="space-y-3">
            <Label className="text-[15px] font-extrabold text-gray-700">Conversation pace</Label>
            {isLoading ? <SelectSkeleton /> : (
              <SeniorChoiceChips
                options={PACE_OPTIONS}
                value={form.pace}
                onChange={(v) => set("pace", v)}
                testIdPrefix="chip-cognitive-pace"
              />
            )}
          </div>

          <div className="space-y-3">
            <Label className="text-[15px] font-extrabold text-gray-700">Exercises</Label>
            {isLoading ? <SelectSkeleton /> : (
              <SeniorChoiceChips
                options={VARIETY_OPTIONS}
                value={form.variety}
                onChange={(v) => set("variety", v)}
                testIdPrefix="chip-cognitive-variety"
              />
            )}
          </div>

          <div className="space-y-3">
            <Label className="text-[15px] font-extrabold text-gray-700">VYVA communication style</Label>
            {isLoading ? <SelectSkeleton /> : (
              <SeniorChoiceChips
                options={STYLE_OPTIONS}
                value={form.communication_style}
                onChange={(v) => set("communication_style", v)}
                testIdPrefix="chip-cognitive-style"
              />
            )}
          </div>
        </div>

        <div className="flex flex-col gap-2 pt-2">
          <OnboardingCompanionTarget targetId="cognitive-review-save">
          <Button data-testid="button-cognitive-save" onClick={handleSave} disabled={saving || isLoading} className="h-14 w-full rounded-full bg-[#6b21a8] text-[18px] font-black shadow-[0_14px_28px_rgba(107,33,168,0.22)] hover:bg-[#5b1a8f]">
            {saving ? "Saving..." : "Save cognitive profile"}
          </Button>
          </OnboardingCompanionTarget>
        </div>
      </div>
      {speakItOpen ? (
        <SpeakItOverlay
          title="Tell VYVA your brain coach preferences"
          hint='e.g. "Mild support, 10 minute sessions, slower pace, simple language"'
          onDone={handleSpeakItDone}
          onCancel={() => setSpeakItOpen(false)}
        />
      ) : null}
    </PhoneFrame>
  );
}
