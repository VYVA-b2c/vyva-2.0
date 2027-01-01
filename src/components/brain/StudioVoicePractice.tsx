import { useContext } from "react";
import { Controls } from "@/voice/guide/controls";
import { useEffect } from "react";
import { useQuery } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { useAppLanguage } from "@/i18n";
import { useVyvaVoice } from "@/hooks/useVyvaVoice";
import { apiFetch } from "@/lib/queryClient";

function PracticeControls({ profileId, language }: { profileId: string; language: string }) {
  const { t } = useTranslation();
  const voice = useVyvaVoice();
  const guide = useContext(Controls);
  const { stopPracticeForProfile } = voice;
  useEffect(() => () => stopPracticeForProfile(profileId), [profileId, stopPracticeForProfile]);
  const owns = voice.practiceProfileId === profileId;
  const busy = voice.isPreparing || voice.status !== "idle";
  const practising = owns && busy;
  let status = "";
  if (practising) {
    if (voice.status !== "connected") status = t("voicePractice.controlConnecting", "Connecting to your coach…");
    else if (voice.practiceManuallyMuted) status = t("voicePractice.controlMuted", "Microphone muted.");
    else status = voice.isMicMuted
      ? t("voicePractice.controlListen", "Listen to the coach.")
      : t("voicePractice.controlYourTurn", "Your turn to speak.");
  } else if (owns) {
    status = voice.lastError
      ? t("voicePractice.controlError", "Voice practice could not continue. Please try again.")
      : t("voicePractice.controlEnded", "Voice practice ended.");
  }

  return <section aria-label={t("voicePractice.controlRegion", "Voice practice")} lang={language} className="mt-4">
    {practising ? <>
      <button type="button" className="vyva-tap px-3" disabled={voice.status !== "connected"} aria-pressed={voice.practiceManuallyMuted}
        onClick={() => voice.setMicrophoneMuted(!voice.practiceManuallyMuted)}>
        {voice.practiceManuallyMuted
          ? t("voicePractice.controlUnmute", "Unmute microphone")
          : t("voicePractice.controlMute", "Mute microphone")}
      </button>
      <button type="button" className="vyva-tap px-3" onClick={() => stopPracticeForProfile(profileId)}>
        {t("voicePractice.controlEnd", "End practice")}
      </button>
    </> : <button type="button" className="vyva-tap rounded-full bg-vyva-purple px-4 text-white" disabled={busy}
      onClick={() => {
        guide?.stop();
        void voice.startVoice(undefined, undefined, { agentSlug: "brain-coach", practiceProfileId: profileId });
      }}>
      {t("voicePractice.controlStart", "Start voice practice")}
    </button>}
    <p role="status">{status}</p>
  </section>;
}

export function StudioVoicePractice() {
  const { language } = useAppLanguage();
  const status = useQuery<{ enabled: boolean; profileId?: string }>({
    queryKey: ["/api/brain-coach/practice/status"],
    // The server allowlist and active enrollment are the release gate. Do not
    // duplicate that policy with an English-only client gate: it hid valid
    // de/es/fr/pt programmes even after their content and slots were released.
    retry: false,
    queryFn: async () => {
      const response = await apiFetch("/api/brain-coach/practice/status");
      return response.ok ? response.json() : { enabled: false };
    },
  });
  return status.data?.enabled && status.data.profileId
    ? <PracticeControls key={status.data.profileId} profileId={status.data.profileId} language={language} /> : null;
}
