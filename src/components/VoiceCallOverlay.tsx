import { useEffect, useMemo, useState } from "react";
import { createPortal } from "react-dom";
import { useTranslation } from "react-i18next";
import { AlertCircle, ChevronDown, ChevronLeft, Keyboard, Mic, MicOff, PhoneOff, RotateCcw } from "lucide-react";
import { type TranscriptEntry, type VoiceConnectionErrorCode, type VoiceDiagnosticStep } from "@/hooks/useVyvaVoice";
import type { VoiceAppAction } from "@/lib/voiceNavigation";
import { voiceSessionPhaseLabel, type VoiceSessionPhase } from "@/lib/voiceSessionState";
import ZamoraVoiceOrb, { type ZamoraOrbState, useVoiceOrbAudioLevel } from "@/components/ZamoraVoiceOrb";
import { emitSosSheetOpen } from "@/lib/sosEvents";
import { VoiceCanvasScene, useVoiceCanvasAgentPresence, type VoiceCanvasViewModel } from "@/components/voice-canvas";
import { VyvaWordmark } from "@/components/VyvaWordmark";

interface VoiceCallOverlayProps {
  isSpeaking: boolean;
  isConnecting: boolean;
  transcript: TranscriptEntry[];
  onEnd: () => void;
  onMinimize?: () => void;
  activeAction?: VoiceAppAction | null;
  voiceSessionPhase?: VoiceSessionPhase;
  isMicMuted?: boolean;
  onMicToggle?: (muted: boolean) => void;
  connectionError?: string | null;
  connectionErrorCode?: VoiceConnectionErrorCode | null;
  voiceDiagnostics?: VoiceDiagnosticStep[];
  onRetry?: () => void;
  onType?: () => void;
  showSos?: boolean;
  canvasViewModel?: VoiceCanvasViewModel | null;
  onCanvasChoice?: (choiceId: string) => void;
  onCanvasPrimary?: (value?: string) => void;
  onCanvasSecondary?: () => void;
  onCanvasFile?: (file: File | null) => void;
}

function orbState(isSpeaking: boolean, isConnecting: boolean): ZamoraOrbState {
  if (isSpeaking) return "speaking";
  if (isConnecting) return "listening";
  return "listening";
}

function inferConnectionErrorCode(message?: string | null): VoiceConnectionErrorCode | null {
  const normalized = message?.toLowerCase() ?? "";
  if (!normalized) return null;
  if (normalized.includes("microphone") || normalized.includes("permission")) return "MICROPHONE_ACCESS_FAILED";
  if (normalized.includes("api key")) return "ELEVENLABS_API_KEY_MISSING";
  if (normalized.includes("agent configured")) return "ELEVENLABS_AGENT_MISSING";
  if (normalized.includes("signed url")) return "ELEVENLABS_SIGNED_URL_ERROR";
  if (normalized.includes("account access is disabled")) return "VOICE_ACCOUNT_ACCESS_DISABLED";
  if (normalized.includes("no active care profile")) return "VOICE_ACTIVE_PROFILE_MISSING";
  if (normalized.includes("selected care profile could not be found")) return "VOICE_ACTIVE_PROFILE_NOT_FOUND";
  if (normalized.includes("current plan") || normalized.includes("entitlement")) return "VOICE_ENTITLEMENT_REQUIRED";
  if (normalized.includes("could not verify access") || normalized.includes("verify access")) return "VOICE_ACCESS_UNAVAILABLE";
  if (normalized.includes("not authenticated")) return "VOICE_AUTH_REQUIRED";
  if (
    normalized.includes("failed to connect") ||
    normalized.includes("could not connect") ||
    normalized.includes("couldn't connect") ||
    normalized.includes("unable to start voice session") ||
    normalized.includes("failed to start session") ||
    normalized.includes("websocket") ||
    normalized.includes("voice session closed")
  ) {
    return "VOICE_SESSION_START_FAILED";
  }
  return null;
}

function isMicrophoneError(code: VoiceConnectionErrorCode | null) {
  return code === "MICROPHONE_UNAVAILABLE" ||
    code === "MICROPHONE_PERMISSION_DENIED" ||
    code === "MICROPHONE_ACCESS_FAILED";
}

function isSetupError(code: VoiceConnectionErrorCode | null) {
  return code === "ELEVENLABS_AGENT_MISSING" ||
    code === "ELEVENLABS_API_KEY_MISSING" ||
    code === "ELEVENLABS_SIGNED_URL_ERROR" ||
    code === "ELEVENLABS_TOKEN_ERROR";
}

function isSessionError(code: VoiceConnectionErrorCode | null) {
  return code === "VOICE_SESSION_START_FAILED" ||
    code === "VOICE_SESSION_ERROR" ||
    code === "VOICE_SESSION_CLOSED";
}

function isProfileAccessError(code: VoiceConnectionErrorCode | null) {
  return code === "VOICE_ACCOUNT_ACCESS_DISABLED" ||
    code === "VOICE_ACTIVE_PROFILE_MISSING" ||
    code === "VOICE_ACTIVE_PROFILE_NOT_FOUND";
}

function safeConnectionErrorDetail(message?: string | null) {
  const trimmed = message?.replace(/\s+/g, " ").trim();
  if (!trimmed) return null;

  return trimmed
    .replace(/([?&](?:token|api_key|xi-api-key|signed_url)=)[^&\s]+/gi, "$1[hidden]")
    .replace(/\b(?:wss?|https?):\/\/\S+/gi, "[voice session url hidden]")
    .replace(/\bBearer\s+[A-Za-z0-9._-]+/gi, "Bearer [hidden]")
    .slice(0, 180);
}

function diagnosticStatusLabel(step: VoiceDiagnosticStep) {
  if (step.status === "failed") return "Stopped";
  if (step.status === "passed") return "OK";
  if (step.status === "running") return "Checking";
  if (step.status === "skipped") return "Skipped";
  return "Waiting";
}

function diagnosticTone(step: VoiceDiagnosticStep) {
  if (step.status === "failed") return { background: "#FEF2F2", color: "#B91C1C", border: "#FECACA" };
  if (step.status === "passed") return { background: "#ECFDF5", color: "#047857", border: "#A7F3D0" };
  if (step.status === "running") return { background: "#F5F3FF", color: "#6B21A8", border: "#DDD6FE" };
  return { background: "#F8F4EF", color: "#7D6B65", border: "#EADFD5" };
}

const MAX_TRANSCRIPT_CHUNK_WORDS = 9;
const MAX_TRANSCRIPT_CHUNK_CHARS = 70;

function splitTranscriptIntoCaptionChunks(text: string): string[] {
  const trimmed = text.trim();
  if (!trimmed) return [];

  const sentences = trimmed.split(/(?<=[.!?¡¿。！？])\s+/u).filter(Boolean);
  const chunks: string[] = [];

  for (const sentence of sentences) {
    const words = sentence.trim().split(/\s+/).filter(Boolean);
    let current: string[] = [];

    for (const word of words) {
      const candidate = [...current, word].join(" ");
      if (
        current.length > 0 &&
        (current.length >= MAX_TRANSCRIPT_CHUNK_WORDS || candidate.length > MAX_TRANSCRIPT_CHUNK_CHARS)
      ) {
        chunks.push(current.join(" "));
        current = [word];
      } else {
        current.push(word);
      }
    }

    if (current.length > 0) {
      chunks.push(current.join(" "));
    }
  }

  return chunks;
}

function captionChunkDuration(text: string): number {
  const wordCount = text.trim().split(/\s+/).filter(Boolean).length;
  return Math.min(3400, Math.max(1500, wordCount * 330));
}

const VoiceCallOverlay = ({
  isSpeaking,
  isConnecting,
  transcript,
  onEnd,
  onMinimize,
  activeAction,
  voiceSessionPhase,
  isMicMuted = false,
  onMicToggle,
  connectionError,
  connectionErrorCode,
  voiceDiagnostics,
  onRetry,
  onType,
  showSos = false,
  canvasViewModel,
  onCanvasChoice,
  onCanvasPrimary,
  onCanvasSecondary,
  onCanvasFile,
}: VoiceCallOverlayProps) => {
  const { t } = useTranslation();
  const latestEntry = transcript.length > 0 ? transcript[transcript.length - 1] : null;
  const latestVyvaEntry = useMemo(
    () => [...transcript].reverse().find((entry) => entry.from === "vyva") ?? null,
    [transcript],
  );
  const latestVyvaText = latestVyvaEntry?.text.trim() ?? "";
  const vyvaCaptionChunks = useMemo(() => splitTranscriptIntoCaptionChunks(latestVyvaText), [latestVyvaText]);
  const [captionChunkIndex, setCaptionChunkIndex] = useState(0);
  const [canvasTextValue, setCanvasTextValue] = useState(canvasViewModel?.textEntry?.value ?? "");
  const activeCaptionIndex = vyvaCaptionChunks.length > 0
    ? Math.min(captionChunkIndex, vyvaCaptionChunks.length - 1)
    : 0;
  const activeVyvaCaption = vyvaCaptionChunks[activeCaptionIndex] ?? "";

  useEffect(() => {
    setCaptionChunkIndex(0);
  }, [latestVyvaText]);

  useEffect(() => {
    setCanvasTextValue(canvasViewModel?.textEntry?.value ?? "");
  }, [canvasViewModel?.sceneId, canvasViewModel?.textEntry?.value]);

  useEffect(() => {
    if (vyvaCaptionChunks.length <= 1 || activeCaptionIndex >= vyvaCaptionChunks.length - 1) return;

    const timeout = window.setTimeout(() => {
      setCaptionChunkIndex((currentIndex) => Math.min(currentIndex + 1, vyvaCaptionChunks.length - 1));
    }, captionChunkDuration(vyvaCaptionChunks[activeCaptionIndex]));

    return () => window.clearTimeout(timeout);
  }, [activeCaptionIndex, vyvaCaptionChunks]);

  const fallbackStatusLabel = isConnecting
    ? t("voiceHero.connecting", "Connecting")
    : isSpeaking
    ? t("voiceHero.speakingStatus", "Speaking")
    : t("voiceHero.listening", "Listening");
  const hasConnectionError = Boolean(connectionError);
  const resolvedVoiceSessionPhase: VoiceSessionPhase = hasConnectionError
    ? "error"
    : voiceSessionPhase
    ? voiceSessionPhase
    : isConnecting
    ? "connecting"
    : isSpeaking
    ? "speaking"
    : isMicMuted
    ? "muted"
    : "listening";
  const isNeutralListeningShell = !canvasViewModel && !connectionError;
  const resolvedConnectionErrorCode = connectionErrorCode ?? inferConnectionErrorCode(connectionError);
  const hasMicrophoneError = isMicrophoneError(resolvedConnectionErrorCode);
  const hasVoiceSetupError = isSetupError(resolvedConnectionErrorCode);
  const hasSessionError = isSessionError(resolvedConnectionErrorCode);
  const hasAccessError = resolvedConnectionErrorCode === "VOICE_AUTH_REQUIRED" ||
    resolvedConnectionErrorCode === "VOICE_ENTITLEMENT_REQUIRED" ||
    isProfileAccessError(resolvedConnectionErrorCode) ||
    resolvedConnectionErrorCode === "VOICE_ACCESS_UNAVAILABLE";
  const safeErrorDetail = safeConnectionErrorDetail(connectionError);
  const statusLabel = hasConnectionError
    ? hasVoiceSetupError
      ? t("voiceHero.connectionSetupNeeded", "Setup needed")
      : hasAccessError
      ? t("voiceHero.connectionAccessNeeded", "Access needed")
      : t("voiceHero.connectionNeedsAttention", "Needs attention")
    : voiceSessionPhase
    ? voiceSessionPhaseLabel(voiceSessionPhase)
    : fallbackStatusLabel;
  const canToggleMic = Boolean(!hasConnectionError && !isConnecting && onMicToggle && voiceSessionPhase !== "connecting" && voiceSessionPhase !== "transferring");
  const emptyTranscriptLabel = (() => {
    if (!hasConnectionError) {
      return isConnecting
        ? t("voiceHero.connecting", "Connecting")
        : t("voiceHero.listening", "Listening");
    }
    if (hasMicrophoneError) return t("voiceHero.microphoneError", "Microphone is blocked");
    if (hasVoiceSetupError) return t("voiceHero.voiceSetupError", "Voice setup needed");
    if (isProfileAccessError(resolvedConnectionErrorCode)) return t("voiceHero.voiceProfileAccessError", "Account access failed");
    if (resolvedConnectionErrorCode === "VOICE_ENTITLEMENT_REQUIRED") return t("voiceHero.voiceAccessError", "Voice plan needed");
    if (resolvedConnectionErrorCode === "VOICE_AUTH_REQUIRED") return t("voiceHero.voiceSignInError", "Sign in again");
    if (resolvedConnectionErrorCode === "VOICE_ACCESS_UNAVAILABLE") return t("voiceHero.voiceAccessUnavailableError", "Access check failed");
    if (hasSessionError) return t("voiceHero.voiceSessionError", "Voice session failed");
    return t("voiceHero.connectionError", "Voice couldn't connect");
  })();
  const errorDetailLabel = hasMicrophoneError
    ? t("voiceHero.microphoneErrorHelp", "Please allow microphone access for VYVA, then try again.")
    : resolvedConnectionErrorCode === "ELEVENLABS_API_KEY_MISSING"
    ? t("voiceHero.voiceApiKeyMissingHelp", "The ElevenLabs API key is missing on the server.")
    : resolvedConnectionErrorCode === "ELEVENLABS_AGENT_MISSING"
    ? t("voiceHero.voiceAgentMissingHelp", "No ElevenLabs agent is configured for this voice entry point.")
    : resolvedConnectionErrorCode === "ELEVENLABS_SIGNED_URL_ERROR"
    ? t("voiceHero.voiceSignedUrlErrorHelp", "ElevenLabs rejected the voice session. Check the API key and agent ID.")
    : resolvedConnectionErrorCode === "ELEVENLABS_TOKEN_ERROR"
    ? t("voiceHero.voiceTokenErrorHelp", "The server could not create a voice session.")
    : resolvedConnectionErrorCode === "VOICE_ENTITLEMENT_REQUIRED"
    ? t("voiceHero.voiceEntitlementErrorHelp", "This profile does not have voice access enabled.")
    : resolvedConnectionErrorCode === "VOICE_ACCOUNT_ACCESS_DISABLED"
    ? t(
        "voiceHero.voiceAccountDisabledHelp",
        safeErrorDetail ?? "The active care profile is disabled for app access.",
      )
    : resolvedConnectionErrorCode === "VOICE_ACTIVE_PROFILE_MISSING"
    ? t(
        "voiceHero.voiceActiveProfileMissingHelp",
        safeErrorDetail ?? "No active care profile is selected for this login.",
      )
    : resolvedConnectionErrorCode === "VOICE_ACTIVE_PROFILE_NOT_FOUND"
    ? t(
        "voiceHero.voiceActiveProfileNotFoundHelp",
        safeErrorDetail ?? "The selected care profile could not be found.",
      )
    : resolvedConnectionErrorCode === "VOICE_ACCESS_UNAVAILABLE"
    ? t("voiceHero.voiceAccessUnavailableHelp", "VYVA could not verify account access right now. Please try again.")
    : resolvedConnectionErrorCode === "VOICE_AUTH_REQUIRED"
    ? t("voiceHero.voiceAuthErrorHelp", "Please sign in again, then try voice.")
    : resolvedConnectionErrorCode === "VOICE_SESSION_START_FAILED"
    ? t(
        "voiceHero.voiceSessionStartErrorHelp",
        safeErrorDetail
          ? `ElevenLabs could not start: ${safeErrorDetail}`
          : "ElevenLabs could not start the browser voice session.",
      )
    : resolvedConnectionErrorCode === "VOICE_SESSION_ERROR"
    ? t(
        "voiceHero.voiceSessionRuntimeErrorHelp",
        safeErrorDetail
          ? `The voice session reported: ${safeErrorDetail}`
          : "The active voice session reported an error.",
      )
    : resolvedConnectionErrorCode === "VOICE_SESSION_CLOSED"
    ? t(
        "voiceHero.voiceSessionClosedHelp",
        safeErrorDetail
          ? `The voice session closed: ${safeErrorDetail}`
          : "The voice session closed before VYVA could continue.",
      )
    : t("voiceHero.connectionErrorHelp", "Something stopped the voice from starting. Try again in a moment.");
  const fallbackMainMessage = isConnecting
    ? t("voiceHero.connectingMain", "Getting ready")
    : isMicMuted
    ? t("voiceHero.micOffMain", "Mic is off")
    : isSpeaking
    ? t("voiceHero.speakingFallback", "One moment")
    : t("voiceHero.listeningMain", "Listening");
  const mainMessage = hasConnectionError
    ? emptyTranscriptLabel
    : activeVyvaCaption || fallbackMainMessage;
  const supportMessage = !latestVyvaText && !latestEntry?.text && !hasConnectionError && !isConnecting && !isMicMuted && !isSpeaking
    ? t("voiceHero.listeningSupport", "Tell me what you need.")
    : null;
  const transcriptPreview = latestEntry?.text && latestEntry.from !== "vyva"
    ? `${latestEntry.from === "user" ? t("voiceHero.you", "You") : "VYVA"}: ${latestEntry.text}`
    : null;
  const transcriptSpeaker = latestEntry?.from === "user" ? t("voiceHero.you", "You") : "VYVA";
  const currentOrbState = hasConnectionError || isMicMuted ? "idle" : orbState(isSpeaking, isConnecting);
  const visibleVoiceDiagnostics = (voiceDiagnostics ?? []).filter((step) => step.status !== "pending");
  const failedVoiceDiagnostic = visibleVoiceDiagnostics.find((step) => step.status === "failed");
  const baseVisibleCanvasViewModel = canvasViewModel && !hasConnectionError
    ? {
        ...canvasViewModel,
        ...(canvasViewModel.textEntry
          ? { textEntry: { ...canvasViewModel.textEntry, value: canvasTextValue } }
          : {}),
      }
    : null;
  const visibleCanvasViewModel = useVoiceCanvasAgentPresence(baseVisibleCanvasViewModel);
  const voiceOrbAudioLevel = useVoiceOrbAudioLevel({
    enabled: !hasConnectionError && !visibleCanvasViewModel,
    phase: resolvedVoiceSessionPhase,
    isSpeaking,
    isMicMuted,
    isConnecting,
  });

  const handleSos = () => {
    emitSosSheetOpen();
    onMinimize?.();
  };

  const showType = onType && onType !== onMinimize;
  const showStatus = !hasConnectionError && !visibleCanvasViewModel && activeVyvaCaption;
  const micLabel = isMicMuted ? t("voiceHero.unmute", "Unmute") : t("voiceHero.mute", "Mute");
  const button = "flex min-h-[56px] min-w-0 flex-1 items-center justify-center gap-2 rounded-[28px] px-3 py-2 font-body text-[17px] font-semibold leading-tight focus-visible:outline-offset-2 [overflow-wrap:anywhere]";
  const soft = button + " bg-[#f0e5ff] text-vyva-purple hover:bg-[#e9daff]";

  const overlay = (
    <div
      data-testid="voice-call-overlay"
      className="voice-call-overlay fixed inset-0 z-[9999] flex flex-col items-center overflow-hidden bg-gradient-to-b from-[#fffdfa] via-[#fdfaff] to-[#f8f3fc] px-4 font-body text-[#241c30]"
      style={{
        paddingTop: "max(env(safe-area-inset-top, 0px), 20px)",
        paddingBottom: "max(env(safe-area-inset-bottom, 0px), 22px)",
      }}
    >
      <div data-testid="voice-call-header" className="grid w-full max-w-[720px] shrink-0 grid-cols-[1fr_auto_1fr] items-center px-1">
        {onMinimize ? (
          <button
            type="button"
            data-testid={hasConnectionError ? "button-back-to-app" : "button-minimize-call"}
            onClick={onMinimize}
            aria-label={hasConnectionError ? t("voiceHero.backToApp", "Back to app") : t("voiceHero.minimize", "Minimize call")}
            className="grid h-11 w-11 place-items-center rounded-full border border-[#eee5f5] bg-white text-vyva-purple shadow-sm"
          >
            {hasConnectionError ? <ChevronLeft size={23} /> : <ChevronDown size={23} />}
          </button>
        ) : <div />}
        <VyvaWordmark className="h-auto w-[94px] justify-self-center" />
        {(showSos || !isNeutralListeningShell) && onMinimize ? (
          <button type="button" data-testid="button-voice-sos" onClick={handleSos}
            aria-label="SOS" className="min-h-11 justify-self-end rounded-full bg-[#fff0f1] px-3 font-bold text-[#b91c1c]">
            SOS
          </button>
        ) : <div />}
      </div>
      <div className="flex min-h-0 w-full flex-1 flex-col items-center overflow-y-auto overscroll-contain py-5">
        <div className="my-auto flex w-full shrink-0 flex-col items-center gap-4">
          {visibleCanvasViewModel ? (
            <div data-testid="voice-canvas-surface" style={{ width: "min(100%, 760px)" }}>
              <VoiceCanvasScene
                viewModel={visibleCanvasViewModel}
                onChoice={onCanvasChoice}
                onPrimary={() => onCanvasPrimary?.(canvasTextValue)}
                onSecondary={onCanvasSecondary}
                onTextChange={setCanvasTextValue}
                onFileChange={onCanvasFile}
              />
            </div>
          ) : (
            <>
              {hasConnectionError ? (
                <div className="grid h-20 w-20 place-items-center rounded-full bg-[#f1e7ff] text-vyva-purple">
                  {hasMicrophoneError ? <MicOff size={34} /> : <AlertCircle size={34} />}
                </div>
              ) : (
                <div data-testid="voice-mode-orb" aria-hidden="true" className="grid place-items-center rounded-full bg-[radial-gradient(circle,#ebddff,transparent_72%)]">
                  <ZamoraVoiceOrb audioLevel={voiceOrbAudioLevel} state={currentOrbState} size={188} testId="voice-mode-zamora-orb" />
                </div>
              )}
              {hasConnectionError && <span data-testid="text-call-status" className="sr-only">{statusLabel}</span>}
              {showStatus && (
                <p role="status" className="flex items-center gap-2 font-semibold text-vyva-purple">
                  <span className="h-2 w-2 rounded-full bg-current" />
                  {isMicMuted ? t("voiceHero.micOffShort", "Mic off") : isSpeaking ? t("voiceHero.speakingStatus", "Speaking") : fallbackStatusLabel}
                </p>
              )}
              <h1
                data-testid="text-call-transcript"
                className="text-balance text-center font-body font-semibold leading-[1.2] tracking-[-0.025em]"
                style={{
                  fontSize: activeVyvaCaption || hasConnectionError ? "clamp(23px, 5vw, 32px)" : "clamp(30px, 7vw, 40px)",
                  maxWidth: "min(92vw, 760px)",
                  overflowWrap: "anywhere",
                  margin: 0,
                }}
              >
                {mainMessage}
              </h1>
              {supportMessage && (
                <p data-testid="text-call-subtitle" className="text-center text-[17px] font-medium text-[#695b74]">{supportMessage}</p>
              )}
              {transcriptPreview && !hasConnectionError && (
                <div data-testid="text-call-transcript-preview" className="max-w-[min(100%,520px)] rounded-[20px] bg-[#f0e7fd] px-5 py-3 text-center text-[16px] text-[#514060] [overflow-wrap:anywhere]">
                  <strong className="text-vyva-purple">{transcriptSpeaker}: </strong>{latestEntry?.text}
                </div>
              )}
              {hasConnectionError && (
                <p data-testid="text-call-error-detail" className="max-w-md text-balance text-center text-[17px] leading-snug text-[#61556e] [overflow-wrap:anywhere]">{errorDetailLabel}</p>
              )}
              {hasConnectionError && visibleVoiceDiagnostics.length > 0 && (
                <details
                  data-testid="voice-call-diagnostics"
                  className="font-body"
                  style={{
                    width: "min(88vw, 500px)",
                    borderRadius: 18,
                    border: "1px solid #EADFD5",
                    background: "rgba(255,255,255,0.82)",
                    padding: "12px 14px",
                    color: "#3B2D36",
                    boxShadow: "0 12px 28px rgba(47,33,53,0.08)",
                  }}
                >
                  <summary
                    style={{
                      cursor: "pointer",
                      margin: 0,
                      color: "#5F4E57",
                      fontSize: 13,
                      lineHeight: 1.35,
                      fontWeight: 800,
                      overflowWrap: "anywhere",
                    }}
                  >
                    {failedVoiceDiagnostic
                      ? t("voiceHero.diagnosticsStoppedAt", `Stopped at ${failedVoiceDiagnostic.label}`)
                      : t("voiceHero.diagnosticsChecking", "Voice checks")}
                  </summary>
                  <div
                    style={{
                      display: "flex",
                      flexWrap: "wrap",
                      gap: 8,
                      marginTop: 10,
                    }}
                  >
                    {visibleVoiceDiagnostics.map((step) => {
                      const tone = diagnosticTone(step);
                      return (
                        <span
                          key={step.id}
                          title={step.detail}
                          style={{
                            display: "inline-flex",
                            minWidth: 0,
                            maxWidth: "100%",
                            alignItems: "center",
                            gap: 6,
                            borderRadius: 999,
                            border: `1px solid ${tone.border}`,
                            background: tone.background,
                            color: tone.color,
                            padding: "6px 9px",
                            fontSize: 12,
                            lineHeight: 1,
                            fontWeight: 800,
                          }}
                        >
                          <span style={{ minWidth: 0, overflowWrap: "anywhere" }}>{step.label}</span>
                          <span style={{ flexShrink: 0, opacity: 0.78 }}>{diagnosticStatusLabel(step)}</span>
                        </span>
                      );
                    })}
                  </div>
                  {failedVoiceDiagnostic?.detail && (
                    <p
                      style={{
                        margin: "10px 0 0",
                        color: "#7D6B65",
                        fontSize: 12,
                        lineHeight: 1.45,
                        fontWeight: 600,
                        overflowWrap: "anywhere",
                      }}
                    >
                      {failedVoiceDiagnostic.detail}
                    </p>
                  )}
                </details>
              )}

              {activeAction && (
                <div
                  data-testid="voice-action-panel"
                  className="font-body"
                  style={{
                    width: "min(100%, 420px)",
                    borderRadius: 18,
                    border: "1px solid #B7F0DB",
                    background: "#F0FDF4",
                    padding: "12px 14px",
                    boxShadow: "0 12px 28px rgba(47,33,53,0.08)",
                    color: "#064E3B",
                    transition: "opacity 0.18s ease, transform 0.18s ease",
                  }}
                >
                  <div style={{ display: "flex", alignItems: "center", gap: 10, marginBottom: 6 }}>
                    <span
                      aria-hidden="true"
                      style={{
                        width: 9,
                        height: 9,
                        borderRadius: 999,
                        background: "#10B981",
                        boxShadow: "0 0 0 6px rgba(16,185,129,0.12)",
                        flexShrink: 0,
                      }}
                    />
                    <span
                      style={{
                        fontSize: 12,
                        fontWeight: 700,
                        letterSpacing: "0.06em",
                        textTransform: "uppercase",
                        color: "#047857",
                      }}
                    >
                      {t("voiceHero.nextStep", "Next step")}
                    </span>
                  </div>
                  <p
                    style={{
                      fontSize: 18,
                      lineHeight: 1.22,
                      fontWeight: 900,
                      margin: 0,
                      overflowWrap: "anywhere",
                    }}
                  >
                    {activeAction.title}
                  </p>
                  <p
                    style={{
                      fontSize: 13,
                      lineHeight: 1.45,
                      margin: "6px 0 0",
                      color: "#047857",
                      overflowWrap: "anywhere",
                    }}
                  >
                    {activeAction.summary}
                  </p>
                </div>
              )}

            </>
          )}
        </div>
      </div>
      <div className="flex w-full max-w-[460px] shrink-0 flex-col gap-3 px-1">
        {hasConnectionError && onRetry && (
          <button type="button" data-testid="button-retry-call" onClick={onRetry} className={button + " bg-vyva-purple text-white"}>
            <RotateCcw size={20} />{t("voiceHero.retryCall", "Try again")}
          </button>
        )}
        <div className="flex w-full gap-3">
          {canToggleMic && (
            <button type="button" data-testid="button-toggle-call-mic" onClick={() => onMicToggle?.(!isMicMuted)}
              className={isMicMuted ? button + " bg-vyva-purple text-white" : soft}>
              {isMicMuted ? <Mic size={21} className="shrink-0" /> : <MicOff size={21} className="shrink-0" />}
              {micLabel}
            </button>
          )}
          {!hasConnectionError && showType && (
            <button type="button" data-testid="button-type-call" onClick={onType} className={soft}>
              <Keyboard size={20} className="shrink-0" />{t("voiceHero.typeInsteadShort", "Type")}
            </button>
          )}
          <button type="button" data-testid="button-end-call" onClick={onEnd}
            className={button + " bg-[#c51e26] text-white hover:bg-[#ae1821]"}>
            <PhoneOff size={21} className="shrink-0" />{t("voiceHero.endCallShort", "End")}
          </button>
        </div>
      </div>
    </div>
  );

  return createPortal(overlay, document.body);
};

export default VoiceCallOverlay;
