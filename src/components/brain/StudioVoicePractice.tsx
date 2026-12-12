import { useEffect } from "react";
import { useQuery } from "@tanstack/react-query";
import { useAppLanguage } from "@/i18n";
import { useVyvaVoice } from "@/hooks/useVyvaVoice";
import { apiFetch } from "@/lib/queryClient";

function PracticeControls({ profileId, language }: { profileId: string; language: string }) {
  const voice = useVyvaVoice();
  const { stopPracticeForProfile } = voice;
  useEffect(() => () => stopPracticeForProfile(profileId), [profileId, stopPracticeForProfile]);
  const owns = voice.practiceProfileId === profileId;
  const busy = voice.isPreparing || voice.status !== "idle";
  const practising = owns && busy;
  let status = "";
  if (practising) {
    if (voice.status !== "connected") status = "Connecting to your coach…";
    else if (voice.practiceManuallyMuted) status = "Microphone muted.";
    else status = voice.isMicMuted ? "Listen to the coach." : "Your turn to speak.";
  } else if (owns) {
    status = voice.lastError ? "Voice practice could not continue. Please try again." : "Voice practice ended.";
  }

  return <section aria-label="Voice practice" lang={language} className="mt-4">
    {practising ? <>
      <button type="button" className="vyva-tap px-3" disabled={voice.status !== "connected"} aria-pressed={voice.practiceManuallyMuted}
        onClick={() => voice.setMicrophoneMuted(!voice.practiceManuallyMuted)}>
        {voice.practiceManuallyMuted ? "Unmute microphone" : "Mute microphone"}
      </button>
      <button type="button" className="vyva-tap px-3" onClick={() => stopPracticeForProfile(profileId)}>End practice</button>
    </> : <button type="button" className="vyva-tap rounded-full bg-vyva-purple px-4 text-white" disabled={busy}
      onClick={() => void voice.startVoice(undefined, undefined, { agentSlug: "brain-coach", practiceProfileId: profileId })}>
      Start voice practice
    </button>}
    <p role="status">{status}</p>
  </section>;
}

export function StudioVoicePractice() {
  const { language, profileId } = useAppLanguage();
  const status = useQuery<{ enabled: boolean; profileId?: string }>({
    queryKey: ["/api/brain-coach/practice/status", profileId],
    // The server allowlist and active enrollment are the release gate. Do not
    // duplicate that policy with an English-only client gate: it hid valid
    // de/es/fr/pt programmes even after their content and slots were released.
    enabled: Boolean(profileId),
    retry: false,
    queryFn: async () => {
      const response = await apiFetch("/api/brain-coach/practice/status");
      return response.ok ? response.json() : { enabled: false };
    },
  });
  return status.data?.enabled && status.data.profileId
    ? <PracticeControls key={status.data.profileId} profileId={status.data.profileId} language={language} /> : null;
}
