import { useEffect, useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Bell,
  Brain, ChevronRight, Mic, SlidersHorizontal,
  CalendarClock,
  CheckCircle2,
  Clock,
  Eye,
  EyeOff,
  PauseCircle,
  PlayCircle,
  Save,
  Send,
  Target,
} from "lucide-react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { apiFetch } from "@/lib/queryClient";
import { useTranslation } from "react-i18next";

type BrainCoachPermissions = {
  view_summary: boolean;
  manage_plan_preferences: boolean;
  manage_schedule: boolean;
  send_nudges: boolean;
  preview_plan: boolean;
};

type BrainCoachCaregiverSummary = {
  performance?: {
    areas: Array<{ area: string; status: "usual" | "above" | "below" | "building"; sessionsInWindow: number }>;
    relaxationMinutes: number;
  };
  status: "no_history" | "active" | "lapsed";
  currentStreakDays: number;
  lastActivityAt: string | null;
  lapsedDays: number | null;
  todayPlan: {
    planId: string | null;
    planDate: string;
    status: string;
    completedItems: number;
    totalItems: number;
    completionPct: number;
    estimatedDurationMinutes: number;
    domains: string[];
  };
  adherence7d: {
    completedPlanDays: number;
    plannedDays: number;
    activeSessionDays: number;
    completionPct: number;
  };
  latestNudge: {
    id: string | null;
    planId: string;
    messageType: string;
    title: string;
    body: string;
    status: "sent" | "seen" | "dismissed";
    sentAt: string | null;
    sentBy: string | null;
    seenAt: string | null;
    dismissedAt: string | null;
    planCompletedAfterNudge: boolean;
    planCompletedAt: string | null;
  } | null;
  weeklyInsights?: {
    trendCopy: string;
    changeSummary: string;
    domainsPracticed: Array<{
      domain: string;
      completedSessions: number;
      totalSessions: number;
      lastPlayedAt: string | null;
    }>;
    missedPlannedDays: number;
    nudgeOutcomes: {
      sent: number;
      seen: number;
      dismissed: number;
      completedAfterNudge: number;
      completionAfterNudgePct: number;
    };
    currentWeek: {
      plannedDays: number;
      completedPlanDays: number;
      activeSessionDays: number;
      completedSessions: number;
      completionPct: number;
    };
    previousWeek: {
      plannedDays: number;
      completedPlanDays: number;
      activeSessionDays: number;
      completedSessions: number;
      completionPct: number;
    };
  };
  recentDomains: Array<{
    domain: string;
    completedSessions: number;
    totalSessions: number;
    lastPlayedAt: string | null;
  }>;
  recentActivities: Array<{
    id: string | null;
    activityType: string;
    domain: string;
    completed: boolean;
    score: number;
    durationSeconds: number;
    playedAt: string;
  }>;
};

type BrainCoachSettings = {
  preferredDomains: string[];
  excludedActivityTypes: string[];
  preferredTrainingTimes: string[];
  weeklyTargetDays: number;
  sessionLengthMinutes: number;
  paused: boolean;
};

type BrainCoachPlanPreview = {
  persisted: false;
  plan: {
    estimatedDurationMinutes: number;
    recommendedDomains: string[];
    activities: Array<{
      activityType: string;
      title: string;
      domain: string;
      estimatedDurationMinutes: number;
      rationale: string;
    }>;
    rationale: string[];
  };
  permissions: BrainCoachPermissions;
};

type BrainCoachCaregiverNudge = {
  id: string | null;
  planId: string;
  messageType: "today_plan" | "gentle_restart" | "completed_today" | string;
  title: string;
  body: string;
  sentAt: string | null;
  sentBy: string | null;
};

type SummaryResponse = {
  summary: BrainCoachCaregiverSummary;
  permissions: BrainCoachPermissions;
};

type SettingsResponse = {
  settings: BrainCoachSettings;
  permissions: BrainCoachPermissions;
};

type NudgeResponse = {
  nudge: BrainCoachCaregiverNudge;
  permissions: BrainCoachPermissions;
};

const DEFAULT_PERMISSIONS: BrainCoachPermissions = {
  view_summary: false,
  manage_plan_preferences: false,
  manage_schedule: false,
  send_nudges: false,
  preview_plan: false,
};

const DEFAULT_SETTINGS: BrainCoachSettings = {
  preferredDomains: [],
  excludedActivityTypes: [],
  preferredTrainingTimes: [],
  weeklyTargetDays: 3,
  sessionLengthMinutes: 7,
  paused: false,
};

const DOMAIN_OPTIONS = [
  { value: "attention", label: "Attention" },
  { value: "visual_memory", label: "Visual memory" },
  { value: "episodic_memory", label: "Word recall" },
  { value: "executive_function", label: "Planning" },
  { value: "processing_speed", label: "Speed" },
  { value: "spatial_navigation", label: "Navigation" },
  { value: "language", label: "Language" },
  { value: "associative_memory", label: "Names" },
];

const ACTIVITY_OPTIONS = [
  { value: "sequence_memory", label: "Rhythm Tap" },
  { value: "dual_task_walk", label: "Dual Task Walk" },
  { value: "memory_match", label: "Memory Match" },
  { value: "word_recall", label: "Word Recall" },
  { value: "story_recall", label: "Story Recall" },
  { value: "spatial_navigator", label: "Spatial Navigator" },
  { value: "category_sort", label: "Category Sort" },
  { value: "number_trails", label: "Number Trails" },
  { value: "face_name_match", label: "Face-Name Match" },
];

const PLAN_PREFERENCE_KEYS = ["preferredDomains", "excludedActivityTypes", "weeklyTargetDays", "sessionLengthMinutes"] as const;
const SCHEDULE_KEYS = ["preferredTrainingTimes", "paused"] as const;

function labelize(value: string) {
  return value.replace(/_/g, " ").replace(/\b\w/g, (letter) => letter.toUpperCase());
}

function formatTime(value?: string | null) {
  if (!value) return "No recent update";
  return new Date(value).toLocaleString(undefined, { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" });
}

function buildSettingsPatch(draft: BrainCoachSettings, saved: BrainCoachSettings): Partial<BrainCoachSettings> {
  const patch: Partial<BrainCoachSettings> = {};
  const keys = [...PLAN_PREFERENCE_KEYS, ...SCHEDULE_KEYS] as Array<keyof BrainCoachSettings>;
  for (const key of keys) {
    if (JSON.stringify(draft[key]) !== JSON.stringify(saved[key])) {
      (patch as Record<string, unknown>)[key] = draft[key];
    }
  }
  return patch;
}

function hasPatchKey(patch: Partial<BrainCoachSettings>, keys: readonly (keyof BrainCoachSettings)[]) {
  return keys.some((key) => Object.prototype.hasOwnProperty.call(patch, key));
}

function toggleValue(values: string[], value: string) {
  return values.includes(value)
    ? values.filter((entry) => entry !== value)
    : [...values, value];
}

function statusLabel(summary: BrainCoachCaregiverSummary | undefined) {
  if (!summary) return "Loading";
  if (summary.status === "lapsed") return `Lapsed ${summary.lapsedDays ?? 0} days`;
  if (summary.status === "no_history") return "No history yet";
  return "Active";
}

function planText(summary: BrainCoachCaregiverSummary | undefined) {
  if (!summary?.todayPlan.totalItems) return "No plan yet";
  return `${summary.todayPlan.completedItems}/${summary.todayPlan.totalItems} complete`;
}

function nudgeMessageType(summary: BrainCoachCaregiverSummary | undefined) {
  if (summary?.todayPlan.totalItems && summary.todayPlan.completionPct >= 100) return "completed_today";
  if (summary?.status === "lapsed") return "gentle_restart";
  return "today_plan";
}

function nudgeStatusLabel(summary: BrainCoachCaregiverSummary | undefined) {
  if (!summary?.latestNudge) return "No nudge sent";
  if (summary.latestNudge.status === "seen") return "Seen";
  if (summary.latestNudge.status === "dismissed") return "Dismissed";
  return "Sent";
}

function nudgeOutcomeText(summary: BrainCoachCaregiverSummary | undefined) {
  const nudge = summary?.latestNudge;
  if (!nudge) return "No Brain Coach nudge has been sent yet.";
  if (nudge.planCompletedAfterNudge) return `Plan completed after nudge at ${formatTime(nudge.planCompletedAt)}.`;
  if (nudge.status === "dismissed") return "The nudge was dismissed before the plan was completed.";
  if (nudge.status === "seen") return "The nudge was seen; plan completion is still pending.";
  return "The nudge was sent; it has not been seen yet.";
}

function pluralize(count: number, singular: string, plural = `${singular}s`) {
  return `${count} ${count === 1 ? singular : plural}`;
}

export function CaregiverBrainCoachPanel({ scope }: { scope: string }) {
  const [params, setParams] = useSearchParams();
  const { t } = useTranslation();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [draft, setDraft] = useState<BrainCoachSettings>(DEFAULT_SETTINGS);

  const summaryQuery = useQuery<SummaryResponse>({
    queryKey: ["/api/caregiver/brain-coach/me/summary", scope],
    queryFn: async () => {
      const response = await apiFetch("/api/caregiver/brain-coach/me/summary");
      if (!response.ok) throw new Error("Could not load Brain Coach summary");
      return response.json();
    },
    retry: false,
  });

  const settingsQuery = useQuery<SettingsResponse>({
    queryKey: ["/api/caregiver/brain-coach/me/settings", scope],
    queryFn: async () => {
      const response = await apiFetch("/api/caregiver/brain-coach/me/settings");
      if (!response.ok) throw new Error("Could not load Brain Coach settings");
      return response.json();
    },
    retry: false,
  });

  const saveMutation = useMutation({
    mutationFn: async (nextSettings: Partial<BrainCoachSettings>) => {
      const response = await apiFetch("/api/caregiver/brain-coach/me/settings", {
        method: "PATCH",
        body: JSON.stringify(nextSettings),
      });
      if (!response.ok) throw new Error("Could not save Brain Coach settings");
      return response.json() as Promise<SettingsResponse>;
    },
    onSuccess: (data) => {
      setDraft(data.settings);
      queryClient.setQueryData(["/api/caregiver/brain-coach/me/settings", scope], data);
      void queryClient.invalidateQueries({ queryKey: ["/api/caregiver/brain-coach/me/summary", scope] });
    },
  });

  const nudgeMutation = useMutation({
    mutationFn: async (messageType: ReturnType<typeof nudgeMessageType>) => {
      const response = await apiFetch("/api/caregiver/brain-coach/me/nudges", {
        method: "POST",
        body: JSON.stringify({ messageType }),
      });
      if (!response.ok) throw new Error("Could not send Brain Coach nudge");
      return response.json() as Promise<NudgeResponse>;
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["/api/caregiver/brain-coach/me/summary", scope] });
    },
  });

  const previewMutation = useMutation({
    mutationFn: async () => {
      const response = await apiFetch("/api/caregiver/brain-coach/me/plan-preview", { method: "POST" });
      if (!response.ok) throw new Error("Could not preview Brain Coach plan");
      return response.json() as Promise<BrainCoachPlanPreview>;
    },
  });

  const savedSettings = useMemo(
    () => ({ ...DEFAULT_SETTINGS, ...(settingsQuery.data?.settings ?? {}) }),
    [settingsQuery.data?.settings],
  );
  const permissions = settingsQuery.data?.permissions ?? summaryQuery.data?.permissions ?? DEFAULT_PERMISSIONS;
  const summary = summaryQuery.data?.summary;
  const canManagePreferences = permissions.manage_plan_preferences;
  const canManageSchedule = permissions.manage_schedule;
  const canSendNudges = permissions.send_nudges;
  const canPreview = permissions.preview_plan;
  const settingsPatch = useMemo(() => buildSettingsPatch(draft, savedSettings), [draft, savedSettings]);
  const isDirty = Object.keys(settingsPatch).length > 0;
  const dirtyPlanPreferences = hasPatchKey(settingsPatch, PLAN_PREFERENCE_KEYS);
  const dirtySchedule = hasPatchKey(settingsPatch, SCHEDULE_KEYS);
  const canSaveDirtyChanges = isDirty &&
    (!dirtyPlanPreferences || canManagePreferences) &&
    (!dirtySchedule || canManageSchedule);
  const preferredTime = draft.preferredTrainingTimes[0] ?? "";
  const preferencesDisabled = !canManagePreferences || settingsQuery.isLoading || saveMutation.isPending;
  const scheduleDisabled = !canManageSchedule || settingsQuery.isLoading || saveMutation.isPending;
  const nudgeType = nudgeMessageType(summary);
  const nudgeDisabled = !canSendNudges || nudgeMutation.isPending;

  useEffect(() => {
    if (settingsQuery.data?.settings) setDraft({ ...DEFAULT_SETTINGS, ...settingsQuery.data.settings });
  }, [settingsQuery.data?.settings]);

  const preview = previewMutation.data?.plan;
  const selectedDomainLabels = useMemo(
    () => draft.preferredDomains.map((domain) => DOMAIN_OPTIONS.find((option) => option.value === domain)?.label ?? labelize(domain)),
    [draft.preferredDomains],
  );

  if (summaryQuery.isLoading) {
    return (
      <section className="rounded-[16px] border border-[#e4dced] bg-white p-5">
        <div className="flex items-center gap-3 font-body text-[15px] font-bold text-[#574d65]">
          <Clock className="h-5 w-5 animate-pulse text-[#6b21a8]" />
          Loading Brain Coach view
        </div>
      </section>
    );
  }

  if (summaryQuery.isError) {
    return (
      <section className="rounded-[16px] border border-[#FCA5A5] bg-[#FEF2F2] p-5 font-body text-[15px] font-bold text-[#B91C1C]">
        Brain Coach caregiver data could not be loaded.
      </section>
    );
  }

  const panel = params.get("panel");
  const open = (next: string) => setParams({ view: "brain", panel: next });
  if (!summary) return <p>Practice data isn’t available.</p>;
  return <section className="cg-brain">
    {panel === "settings" ? <>
      <h1>Practice settings</h1>
      <div className="mt-4 rounded-[14px] border border-[#e4dced] bg-[#fff] p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="font-body text-[15px] font-bold text-[#241a34]">Plan preferences</p>
          <span className={`inline-flex items-center gap-1 rounded-full px-3 py-1 font-body text-[16px] font-bold ${canManagePreferences ? "bg-[#ECFDF5] text-[#047857]" : "bg-[#FFF7ED] text-[#9A3412]"}`}>
            {canManagePreferences ? <CheckCircle2 className="h-4 w-4" /> : <EyeOff className="h-4 w-4" />}
            {canManagePreferences ? "Control enabled" : "Needs senior consent"}
          </span>
        </div>

        <fieldset disabled={preferencesDisabled} className={`mt-4 space-y-4 ${preferencesDisabled ? "opacity-70" : ""}`}>
          <div>
            <p className="mb-2 font-body text-[16px] font-bold text-[#574d65]">Focus domains</p>
            <div className="flex flex-wrap gap-2">
              {DOMAIN_OPTIONS.map((option) => {
                const selected = draft.preferredDomains.includes(option.value);
                return (
                  <button
                    key={option.value}
                    type="button"
                    aria-pressed={selected}
                    onClick={() => setDraft((current) => ({ ...current, preferredDomains: toggleValue(current.preferredDomains, option.value) }))}
                    className={`min-h-[38px] rounded-full border px-3 font-body text-[16px] font-bold ${
                      selected ? "border-[#6b21a8] bg-[#E8F5F0] text-[#1F5A4A]" : "border-[#e4dced] bg-white text-[#241a34]"
                    }`}
                  >
                    {option.label}
                  </button>
                );
              })}
            </div>
          </div>

          <label className="block">
            <span className="mb-2 block font-body text-[16px] font-bold text-[#574d65]">Weekly goal</span>
            <select
              value={draft.weeklyTargetDays}
              onChange={(event) => setDraft((current) => ({ ...current, weeklyTargetDays: Number(event.target.value) }))}
              className="h-11 w-full rounded-[12px] border border-[#e4dced] bg-white px-3 font-body text-[15px] font-bold text-[#241a34]"
            >
              {[1, 2, 3, 4, 5, 6, 7].map((day) => (
                <option key={day} value={day}>{day} days</option>
              ))}
            </select>
          </label>

          <div>
            <p className="mb-2 font-body text-[16px] font-bold text-[#574d65]">Session length</p>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setDraft((current) => ({ ...current, sessionLengthMinutes: Math.max(5, current.sessionLengthMinutes - 1) }))}
                className="h-10 w-10 rounded-full border border-[#e4dced] bg-white font-body text-[18px] font-bold text-[#241a34]"
                aria-label="Decrease session length"
              >
                -
              </button>
              <span className="min-w-[88px] rounded-[12px] bg-white px-3 py-2 text-center font-body text-[15px] font-bold text-[#241a34]">
                {draft.sessionLengthMinutes} min
              </span>
              <button
                type="button"
                onClick={() => setDraft((current) => ({ ...current, sessionLengthMinutes: Math.min(10, current.sessionLengthMinutes + 1) }))}
                className="h-10 w-10 rounded-full border border-[#e4dced] bg-white font-body text-[18px] font-bold text-[#241a34]"
                aria-label="Increase session length"
              >
                +
              </button>
            </div>
          </div>

          <div>
            <p className="mb-2 font-body text-[16px] font-bold text-[#574d65]">Excluded activities</p>
            <div className="flex flex-wrap gap-2">
              {ACTIVITY_OPTIONS.map((option) => {
                const selected = draft.excludedActivityTypes.includes(option.value);
                return (
                  <button
                    key={option.value}
                    type="button"
                    aria-pressed={selected}
                    onClick={() => setDraft((current) => ({ ...current, excludedActivityTypes: toggleValue(current.excludedActivityTypes, option.value) }))}
                    className={`min-h-[38px] rounded-full border px-3 font-body text-[16px] font-bold ${
                      selected ? "border-[#B45309] bg-[#FFF7ED] text-[#9A3412]" : "border-[#e4dced] bg-white text-[#241a34]"
                    }`}
                  >
                    {option.label}
                  </button>
                );
              })}
            </div>
          </div>
        </fieldset>

        {!canManagePreferences && (
          <p className="mt-3 rounded-[12px] bg-[#FFF7ED] p-3 font-body text-[16px] font-bold leading-relaxed text-[#9A3412]">
            Needs senior consent before caregiver plan preference edits are available.
          </p>
        )}

        {selectedDomainLabels.length > 0 && (
          <p className="mt-3 font-body text-[16px] font-semibold leading-relaxed text-[#574d65]">
            Focus: {selectedDomainLabels.join(", ")}
          </p>
        )}
      </div>

      <div className="mt-4 rounded-[14px] border border-[#e4dced] bg-[#fff] p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="flex items-center gap-2 font-body text-[15px] font-bold text-[#241a34]">
            <CalendarClock className="h-4 w-4 text-[#6b21a8]" />
            Schedule rhythm
          </p>
          <span className={`inline-flex items-center gap-1 rounded-full px-3 py-1 font-body text-[16px] font-bold ${canManageSchedule ? "bg-[#ECFDF5] text-[#047857]" : "bg-[#FFF7ED] text-[#9A3412]"}`}>
            {canManageSchedule ? <CheckCircle2 className="h-4 w-4" /> : <EyeOff className="h-4 w-4" />}
            {canManageSchedule ? "Schedule enabled" : "Needs senior consent"}
          </span>
        </div>

        <fieldset disabled={scheduleDisabled} className={`mt-4 space-y-4 ${scheduleDisabled ? "opacity-70" : ""}`}>
          <label className="block">
            <span className="mb-2 block font-body text-[16px] font-bold text-[#574d65]">Training time</span>
            <input
              type="time"
              value={preferredTime}
              onChange={(event) => setDraft((current) => ({
                ...current,
                preferredTrainingTimes: event.target.value ? [event.target.value] : [],
              }))}
              className="h-11 w-full rounded-[12px] border border-[#e4dced] bg-white px-3 font-body text-[15px] font-bold text-[#241a34]"
            />
          </label>

          <button
            type="button"
            aria-pressed={draft.paused}
            onClick={() => setDraft((current) => ({ ...current, paused: !current.paused }))}
            className={`inline-flex min-h-[42px] items-center gap-2 rounded-full px-3 font-body text-[16px] font-bold ${
              draft.paused ? "bg-[#FFF7ED] text-[#9A3412]" : "bg-[#ECFDF5] text-[#047857]"
            }`}
          >
            {draft.paused ? <PauseCircle className="h-4 w-4" /> : <PlayCircle className="h-4 w-4" />}
            {draft.paused ? "Brain Coach paused" : "Brain Coach active"}
          </button>
        </fieldset>

        {!canManageSchedule && (
          <p className="mt-3 rounded-[12px] bg-[#FFF7ED] p-3 font-body text-[16px] font-bold leading-relaxed text-[#9A3412]">
            Needs senior consent before caregiver schedule changes are available.
          </p>
        )}
      </div>

      <div className="mt-4 rounded-[14px] border border-[#e4dced] bg-white p-4">
        <div className="mt-4 flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={!canSaveDirtyChanges || saveMutation.isPending}
            onClick={() => saveMutation.mutate(settingsPatch)}
            className="inline-flex min-h-[44px] items-center gap-2 rounded-full bg-[#6b21a8] px-4 font-body text-[16px] font-bold text-white disabled:cursor-not-allowed disabled:bg-[#A8B6AF]"
          >
            <Save className="h-4 w-4" />
            {saveMutation.isPending ? "Saving" : "Save Brain Coach changes"}
          </button>
          {saveMutation.isSuccess && !isDirty && (
            <span className="font-body text-[16px] font-bold text-[#047857]">Saved</span>
          )}
          {saveMutation.isError && (
            <span className="font-body text-[16px] font-bold text-[#B91C1C]">Could not save settings</span>
          )}
        </div>
      </div>
    </> : panel === "reminder" ? <>
      <h1>Send a reminder?</h1>
      <div className="mt-4 rounded-[14px] border border-[#e4dced] bg-white p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="flex items-center gap-2 font-body text-[15px] font-bold text-[#241a34]">
            <Bell className="h-4 w-4 text-[#6b21a8]" />
            In-app nudge
          </p>
          <span className={`inline-flex items-center gap-1 rounded-full px-3 py-1 font-body text-[16px] font-bold ${canSendNudges ? "bg-[#ECFDF5] text-[#047857]" : "bg-[#FFF7ED] text-[#9A3412]"}`}>
            {canSendNudges ? <CheckCircle2 className="h-4 w-4" /> : <EyeOff className="h-4 w-4" />}
            {canSendNudges ? "Nudges enabled" : "Needs senior consent"}
          </span>
        </div>
        <p className="mt-2 font-body text-[16px] font-semibold leading-relaxed text-[#574d65]">
          Sends a Brain Coach reminder inside VYVA only.
        </p>
        <div className="mt-3 rounded-[12px] border border-[#e4dced] bg-[#f8f4fc] p-3" data-testid="brain-coach-nudge-outcome">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="font-body text-[16px] font-bold text-[#574d65]">Latest nudge</p>
            <span className={`rounded-full px-3 py-1 font-body text-[16px] font-bold ${
              summary?.latestNudge?.status === "dismissed"
                ? "bg-[#FFF7ED] text-[#9A3412]"
                : summary?.latestNudge?.status === "seen"
                  ? "bg-[#ECFDF5] text-[#047857]"
                  : "bg-white text-[#241a34]"
            }`}>
              {nudgeStatusLabel(summary)}
            </span>
          </div>
          <p className="mt-2 font-body text-[16px] font-semibold leading-relaxed text-[#574d65]">
            {nudgeOutcomeText(summary)}
          </p>
          {summary?.latestNudge?.sentAt && (
            <p className="mt-1 font-body text-[16px] font-semibold text-[#7A857D]">
              Sent {formatTime(summary.latestNudge.sentAt)}
            </p>
          )}
        </div>
        <button
          type="button"
          disabled={nudgeDisabled}
          onClick={() => nudgeMutation.mutate(nudgeType)}
          className="mt-3 inline-flex min-h-[42px] items-center gap-2 rounded-full border border-[#C9D6CF] bg-[#f8f4fc] px-3 font-body text-[16px] font-bold text-[#241a34] disabled:cursor-not-allowed disabled:opacity-60"
        >
          <Send className="h-4 w-4" />
          {nudgeMutation.isPending ? "Sending nudge" : "Send in-app nudge"}
        </button>

        {canSendNudges && !summary?.todayPlan.planId && (
          <p className="mt-3 rounded-[12px] bg-[#EFF6FF] p-3 font-body text-[16px] font-bold text-[#1E3A8A]">
            VYVA will create today's Brain Coach plan before sending the in-app nudge.
          </p>
        )}
        {!canSendNudges && (
          <p className="mt-3 rounded-[12px] bg-[#FFF7ED] p-3 font-body text-[16px] font-bold text-[#9A3412]">
            Needs senior consent before caregiver nudges are available.
          </p>
        )}
        {nudgeMutation.isSuccess && (
          <p className="mt-3 rounded-[12px] bg-[#ECFDF5] p-3 font-body text-[16px] font-bold text-[#047857]">
            Nudge sent in-app.
          </p>
        )}
        {nudgeMutation.isError && (
          <p className="mt-3 rounded-[12px] bg-[#FEF2F2] p-3 font-body text-[16px] font-bold text-[#B91C1C]">
            Could not send the nudge.
          </p>
        )}
      </div>
    </> : panel === "plan" ? <>
      <h1>Tomorrow’s plan</h1>
      <div className="mt-4 rounded-[14px] border border-[#e4dced] bg-white p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="font-body text-[15px] font-bold text-[#241a34]">Plan preview</p>
          <span className={`inline-flex items-center gap-1 rounded-full px-3 py-1 font-body text-[16px] font-bold ${canPreview ? "bg-[#EFF6FF] text-[#0369A1]" : "bg-[#FFF7ED] text-[#9A3412]"}`}>
            {canPreview ? <Eye className="h-4 w-4" /> : <EyeOff className="h-4 w-4" />}
            {canPreview ? "Preview enabled" : "Needs senior consent"}
          </span>
        </div>
        <p className="mt-2 font-body text-[16px] font-semibold leading-relaxed text-[#574d65]">
          See tomorrow’s activities without changing the plan.
        </p>
        <button
          type="button"
          disabled={!canPreview || previewMutation.isPending}
          onClick={() => previewMutation.mutate()}
          className="mt-3 inline-flex min-h-[42px] items-center gap-2 rounded-full border border-[#C9D6CF] bg-[#f8f4fc] px-3 font-body text-[16px] font-bold text-[#241a34] disabled:cursor-not-allowed disabled:opacity-60"
        >
          <Eye className="h-4 w-4" />
          {previewMutation.isPending ? "Building preview" : "Preview next plan"}
        </button>

        {!canPreview && (
          <p className="mt-3 rounded-[12px] bg-[#FFF7ED] p-3 font-body text-[16px] font-bold text-[#9A3412]">
            Needs senior consent before caregiver plan previews are available.
          </p>
        )}

        {previewMutation.isError && (
          <p className="mt-3 rounded-[12px] bg-[#FEF2F2] p-3 font-body text-[16px] font-bold text-[#B91C1C]">
            Plan preview could not be built.
          </p>
        )}

        {preview && (
          <div className="mt-3 space-y-2">
            <p className="font-body text-[16px] font-bold text-[#574d65]">{preview.estimatedDurationMinutes} minutes total</p>
            {preview.activities.length === 0 ? (
              <p className="rounded-[12px] bg-[#FFF7ED] p-3 font-body text-[16px] font-bold text-[#9A3412]">Planning is paused.</p>
            ) : (
              preview.activities.map((activity) => (
                <div key={activity.activityType} className="rounded-[12px] border border-[#e4dced] bg-[#fff] p-3">
                  <p className="font-body text-[16px] font-bold text-[#241a34]">{activity.title}</p>
                  <p className="font-body text-[16px] font-semibold text-[#574d65]">{labelize(activity.domain)} - {activity.estimatedDurationMinutes} min</p>
                  <p className="mt-1 font-body text-[16px] font-semibold leading-relaxed text-[#574d65]">{activity.rationale}</p>
                </div>
              ))
            )}
          </div>
        )}
      </div>
    </> : panel === "progress" ? <>
      <h1>Practice progress</h1>
      {summary?.performance && (summary.performance.areas.length > 0 || summary.performance.relaxationMinutes > 0) ? (
        <div className="mt-4 rounded-[12px] bg-[#f8f4fc] p-3" data-testid="caregiver-brain-coach-performance">
          <p className="font-body text-[16px] font-bold text-[#241a34]">{t("reports.brainCoach.performanceTitle", "How your thinking areas are doing")}</p>
          <div className="mt-2 flex flex-wrap gap-2">
            {summary.performance.areas.map((item) => (
              <span key={item.area} className="rounded-full bg-white px-3 py-1 font-body text-[16px] font-bold text-[#241a34]">
                {t(`reports.brainCoach.areas.${item.area}`, labelize(item.area))}: {t(`reports.brainCoach.status.${item.status}`, item.status)}
              </span>
            ))}
          </div>
          {summary.performance.relaxationMinutes > 0 ? (
            <p className="mt-2 font-body text-[16px] font-semibold text-[#574d65]">
              {t("reports.brainCoach.relaxationThisWeek", "Relaxation this week: {{count}} min", { count: summary.performance.relaxationMinutes })}
            </p>
          ) : null}
        </div>
      ) : null}

      <div className="mt-4 grid grid-cols-2 gap-3">
        <div className="rounded-[12px] bg-[#f8f4fc] p-3">
          <p className="font-body text-[16px] font-bold text-[#574d65]">Streak</p>
          <p className="mt-1 font-body text-[20px] font-bold text-[#241a34]">{summary?.currentStreakDays ?? 0} days</p>
        </div>
        <div className="rounded-[12px] bg-[#f8f4fc] p-3">
          <p className="font-body text-[16px] font-bold text-[#574d65]">Status</p>
          <p className="mt-1 font-body text-[18px] font-bold text-[#241a34]">{statusLabel(summary)}</p>
        </div>
        <div className="rounded-[12px] bg-[#f8f4fc] p-3">
          <p className="font-body text-[16px] font-bold text-[#574d65]">Today's plan</p>
          <p className="mt-1 font-body text-[18px] font-bold text-[#241a34]">{planText(summary)}</p>
        </div>
        <div className="rounded-[12px] bg-[#f8f4fc] p-3">
          <p className="font-body text-[16px] font-bold text-[#574d65]">7-day adherence</p>
          <p className="mt-1 font-body text-[18px] font-bold text-[#241a34]">{summary?.adherence7d.completionPct ?? 0}%</p>
        </div>
      </div>

      <div className="mt-4 rounded-[12px] bg-[#f8f4fc] p-3">
        <p className="mb-2 flex items-center gap-2 font-body text-[16px] font-bold text-[#241a34]">
          <Target className="h-4 w-4 text-[#6b21a8]" />
          Recent domains
        </p>
        {summary?.recentDomains.length ? (
          <div className="flex flex-wrap gap-2">
            {summary.recentDomains.slice(0, 4).map((domain) => (
              <span key={domain.domain} className="rounded-full bg-white px-3 py-1 font-body text-[16px] font-bold text-[#241a34]">
                {labelize(domain.domain)} - {domain.completedSessions}
              </span>
            ))}
          </div>
        ) : (
          <p className="font-body text-[16px] font-semibold text-[#574d65]">No Brain Coach activity recorded yet.</p>
        )}
      </div>

      {summary?.recentActivities.length ? (
        <div className="mt-3 space-y-2">
          {summary.recentActivities.slice(0, 3).map((activity) => (
            <div key={activity.id ?? `${activity.activityType}-${activity.playedAt}`} className="flex items-center justify-between gap-3 rounded-[12px] border border-[#e4dced] bg-white p-3">
              <div>
                <p className="font-body text-[16px] font-bold text-[#241a34]">{labelize(activity.activityType)}</p>
                <p className="font-body text-[16px] font-semibold text-[#574d65]">{labelize(activity.domain)}</p>
              </div>
              <span className="font-body text-[16px] font-bold text-[#574d65]">{formatTime(activity.playedAt)}</span>
            </div>
          ))}
        </div>
      ) : null}

      {summary?.weeklyInsights && (
        <div className="mt-4 rounded-[14px] border border-[#e4dced] bg-[#fff] p-4" data-testid="brain-coach-weekly-insights">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="flex items-center gap-2 font-body text-[15px] font-bold text-[#241a34]">
              <CalendarClock className="h-4 w-4 text-[#6b21a8]" />
              Weekly insight
            </p>
            <span className="rounded-full bg-white px-3 py-1 font-body text-[16px] font-bold text-[#241a34]">
              Last 7 days
            </span>
          </div>
          <p className="mt-3 font-body text-[16px] font-bold leading-relaxed text-[#241a34]">
            {summary.weeklyInsights.trendCopy}
          </p>
          <p className="mt-1 font-body text-[16px] font-semibold leading-relaxed text-[#574d65]">
            {summary.weeklyInsights.changeSummary}
          </p>

          <div className="mt-3 grid grid-cols-2 gap-2">
            <div className="rounded-[12px] bg-white p-3">
              <p className="font-body text-[16px] font-bold text-[#574d65]">Active days</p>
              <p className="mt-1 font-body text-[18px] font-bold text-[#241a34]">
                {summary.weeklyInsights.currentWeek.activeSessionDays}
              </p>
            </div>
            <div className="rounded-[12px] bg-white p-3">
              <p className="font-body text-[16px] font-bold text-[#574d65]">Missed planned days</p>
              <p className="mt-1 font-body text-[18px] font-bold text-[#241a34]">
                {summary.weeklyInsights.missedPlannedDays}
              </p>
            </div>
          </div>

          <div className="mt-3 rounded-[12px] bg-white p-3">
            <p className="mb-2 flex items-center gap-2 font-body text-[16px] font-bold text-[#241a34]">
              <Target className="h-4 w-4 text-[#6b21a8]" />
              Domains this week
            </p>
            {summary.weeklyInsights.domainsPracticed.length ? (
              <div className="flex flex-wrap gap-2">
                {summary.weeklyInsights.domainsPracticed.slice(0, 4).map((domain) => (
                  <span key={domain.domain} className="rounded-full bg-[#f8f4fc] px-3 py-1 font-body text-[16px] font-bold text-[#241a34]">
                    {labelize(domain.domain)} - {domain.completedSessions}
                  </span>
                ))}
              </div>
            ) : (
              <p className="font-body text-[16px] font-semibold text-[#574d65]">No domains practiced this week yet.</p>
            )}
          </div>

          <div className="mt-3 rounded-[12px] bg-white p-3">
            <p className="mb-2 flex items-center gap-2 font-body text-[16px] font-bold text-[#241a34]">
              <Bell className="h-4 w-4 text-[#6b21a8]" />
              Nudge outcomes this week
            </p>
            <p className="font-body text-[16px] font-semibold leading-relaxed text-[#574d65]">
              {pluralize(summary.weeklyInsights.nudgeOutcomes.sent, "sent", "sent")} - {pluralize(summary.weeklyInsights.nudgeOutcomes.seen, "seen", "seen")} - {pluralize(summary.weeklyInsights.nudgeOutcomes.dismissed, "dismissed", "dismissed")}
            </p>
            <p className="mt-1 font-body text-[16px] font-semibold leading-relaxed text-[#574d65]">
              Completion after nudge: {summary.weeklyInsights.nudgeOutcomes.completionAfterNudgePct}%
            </p>
          </div>
        </div>
      )}
    </> : <>
      <h1>Last 7 days</h1>
      <div className="cg-banner">
        <strong><Brain/> Practice</strong>
        <h2>{summary.adherence7d.activeSessionDays} active days</h2>
        <p>Today’s plan · {planText(summary)}</p>
      </div>
      <h2>{canManagePreferences || canManageSchedule || canSendNudges ? "Training plan controls" : "Read-only training view"}</h2>
      <div className="cg-list">
        <button className="cg-row" onClick={() => open("progress")}><Target/>Practice progress<ChevronRight className="ml-auto"/></button>
        <button className="cg-row" onClick={() => open("plan")}><CalendarClock/>Tomorrow’s plan<ChevronRight className="ml-auto"/></button>
        <button className="cg-row" onClick={() => open("settings")}><SlidersHorizontal/>Practice settings<ChevronRight className="ml-auto"/></button>
        <button className="cg-row" data-testid="caregiver-brain-coach-voice-practice-link" onClick={() => navigate("/caregiver/brain-coach/me")}>
          <Mic/>{t("voicePractice.link", "See practice day by day")}<ChevronRight className="ml-auto"/>
        </button>
      </div>
      <button className="cg-primary" onClick={() => open("reminder")}><Bell/>Reminders</button>
    </>}
  </section>;
}
