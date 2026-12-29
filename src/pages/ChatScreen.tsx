import { useCallback, useState, useRef, useEffect } from "react";
import { useLocation, useNavigate, useSearchParams } from "react-router-dom";
import { VyvaIcon } from "@/components/brand/VyvaIcon";
import { VyvaMark } from "@/components/VyvaMark";
import { ChevronLeft, Settings, ArrowUp, CalendarDays, PenLine, MessageCircle, LoaderCircle } from "lucide-react";
import { useVyvaVoice, type TranscriptEntry } from "@/hooks/useVyvaVoice";
import { SECTION_VOICE_AUTO_START_KEY } from "@/hooks/useRouteVoiceAutoStart";
import VoiceCallOverlay from "@/components/VoiceCallOverlay";
import { apiFetch } from "@/lib/queryClient";
import { useAppLanguage } from "@/i18n";

type LiveChatHistoryTurn = { role: "user" | "assistant"; content: string };

const ChatScreen = () => {
  const navigate = useNavigate();
  const location = useLocation();
  const { language, t } = useAppLanguage();
  const [searchParams] = useSearchParams();
  const {
    startVoice,
    stopVoice,
    sendText,
    transcript,
    status,
    isConnecting,
    isSpeaking,
    voiceSessionPhase,
    isMicMuted,
    setMicrophoneMuted,
    lastError,
    lastErrorCode,
  } = useVyvaVoice();
  const [text, setText] = useState("");
  const [typedTranscript, setTypedTranscript] = useState<TranscriptEntry[]>([]);
  const [isTextSending, setIsTextSending] = useState(false);
  const pendingRef = useRef<string | null>(searchParams.get("q"));
  const messagesRef = useRef<HTMLDivElement>(null);
  const followLatest = useRef(true);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const routeState = location.state as Record<string, unknown> | null;
  const hasRouteVoiceAutoStart = routeState?.[SECTION_VOICE_AUTO_START_KEY] === true;
  const isVoiceMode = searchParams.get("mode") === "voice" || hasRouteVoiceAutoStart;
  const visibleTranscript = isVoiceMode ? transcript : typedTranscript;

  useEffect(() => {
    if (!isVoiceMode) {
      stopVoice();
      return;
    }

    void startVoice("companion", undefined, {
      skipMicrophone: false,
      autoStartListening: true,
      dynamicVariables: {
        app_entrypoint: "chat_voice_mode",
      },
    });
  }, [isVoiceMode, startVoice, stopVoice]);

  useEffect(() => {
    if (!hasRouteVoiceAutoStart) return;
    const nextParams = new URLSearchParams(searchParams);
    nextParams.set("mode", "voice");
    navigate(`${location.pathname}?${nextParams.toString()}`, { replace: true, state: null });
  }, [hasRouteVoiceAutoStart, location.pathname, navigate, searchParams]);

  const localFallbackReply = useCallback((message: string) => {
    const lower = message.toLowerCase();
    if (language.startsWith("es")) {
      if (lower.includes("medico") || lower.includes("doctor")) {
        return "Puedo ayudarte a preparar el siguiente paso. Dime que necesitas y VYVA lo dejara listo para que confirmes antes de contactar a nadie.";
      }
      return "Estoy aqui contigo. Dime un poco mas y te ayudare a elegir el siguiente paso de forma sencilla.";
    }
    if (lower.includes("doctor") || lower.includes("appointment")) {
      return "I can help prepare the next step. Tell me what you need, and VYVA will keep it ready for you to confirm before anyone is contacted.";
    }
    return "I am here with you. Tell me a little more, and I will help you choose the next simple step.";
  }, [language]);

  const sendTypedMessage = useCallback(async (rawMessage: string) => {
    const message = rawMessage.trim();
    if (!message || isTextSending) return;

    const history: LiveChatHistoryTurn[] = typedTranscript.slice(-12).map((entry) => ({
      role: entry.from === "user" ? "user" : "assistant",
      content: entry.text,
    }));

    setTypedTranscript((previous) => [
      ...previous,
      { from: "user", text: message, timestamp: Date.now() },
    ]);
    setIsTextSending(true);

    try {
      const response = await apiFetch("/api/chat", {
        method: "POST",
        body: JSON.stringify({
          message,
          history,
          locale: language,
        }),
      });

      if (!response.ok) throw new Error(`Chat request failed: ${response.status}`);
      const data = await response.json() as { reply?: unknown };
      const reply = typeof data.reply === "string" && data.reply.trim()
        ? data.reply.trim()
        : localFallbackReply(message);

      setTypedTranscript((previous) => [
        ...previous,
        { from: "vyva", text: reply, timestamp: Date.now() },
      ]);
    } catch {
      setTypedTranscript((previous) => [
        ...previous,
        { from: "vyva", text: localFallbackReply(message), timestamp: Date.now() },
      ]);
    } finally {
      setIsTextSending(false);
    }
  }, [isTextSending, language, localFallbackReply, typedTranscript]);

  useEffect(() => {
    if (!pendingRef.current) return;

    if (!isVoiceMode) {
      const pending = pendingRef.current;
      pendingRef.current = null;
      void sendTypedMessage(pending);
      return;
    }

    if (status === "connected") {
      sendText(pendingRef.current);
      pendingRef.current = null;
    }
  }, [isVoiceMode, sendText, sendTypedMessage, status]);

  useEffect(() => {
    const messages = messagesRef.current;
    if (!messages) return;
    followLatest.current = true;
    messages.scrollTop = messages.scrollHeight;
  }, [visibleTranscript, isTextSending, isVoiceMode]);

  useEffect(() => {
    const messages = messagesRef.current;
    if (!messages || typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(() => {
      if (followLatest.current) messages.scrollTop = messages.scrollHeight;
    });
    observer.observe(messages);
    return () => observer.disconnect();
  }, [isVoiceMode]);

  const handleSend = () => {
    if (isTextSending || !text.trim()) return;
    void sendTypedMessage(text.trim());
    setText("");
  };

  useEffect(() => {
    const field = inputRef.current;
    if (!field) return;
    field.style.height = "auto";
    field.style.height = field.scrollHeight + "px";
  }, [text, isVoiceMode]);

  const handleEndVoiceMode = () => {
    stopVoice();
    navigate("/", { replace: true });
  };

  const handleRetryVoiceMode = () => {
    stopVoice();
    void startVoice("companion", undefined, {
      autoStartListening: true,
      dynamicVariables: {
        app_entrypoint: "chat_voice_mode",
      },
    });
  };

  if (isVoiceMode) {
    return (
      <VoiceCallOverlay
        isSpeaking={isSpeaking}
        isConnecting={isConnecting || (status === "idle" && !lastError)}
        transcript={transcript}
        onEnd={handleEndVoiceMode}
        voiceSessionPhase={voiceSessionPhase}
        isMicMuted={isMicMuted}
        onMicToggle={setMicrophoneMuted}
        connectionError={lastError}
        connectionErrorCode={lastErrorCode}
        onRetry={handleRetryVoiceMode}
      />
    );
  }

  const prompts = [
    { icon: CalendarDays, label: t("chat.plan", "Help me plan my day"), color: "bg-[#eee6ff]" },
    { icon: PenLine, label: t("chat.write", "Help me write a message"), color: "bg-[#e2f5ef]" },
  ];
  const title = t("chat.title", "Chat with VYVA");
  const headerButton = "grid h-11 w-11 shrink-0 place-items-center rounded-full border border-[#eee5f5] bg-white text-vyva-purple shadow-sm hover:bg-[#f5eeff]";

  return (
    <div className="flex h-dvh flex-col bg-gradient-to-b from-[#fffdfa] via-[#fdfaff] to-[#f8f3fc] font-body text-[#241c30]">
      <header
        className="mx-auto flex w-full max-w-[760px] shrink-0 items-center justify-between gap-2 px-4 pb-4"
        style={{ paddingTop: "max(20px, env(safe-area-inset-top))" }}
      >
        <button
          type="button"
          onClick={() => { stopVoice(); navigate("/"); }}
          aria-label={t("nav.home", "Home")}
          data-testid="button-chat-back"
          className={headerButton}
        >
          <ChevronLeft size={23} aria-hidden />
        </button>
        <h1 className="text-center font-display text-[22px] max-[359px]:!text-[19px] font-semibold leading-tight tracking-[-0.025em] sm:text-[24px]">{title}</h1>
        <button
          type="button"
          onClick={() => navigate("/settings")}
          aria-label={t("chat.settings", "Settings")}
          data-testid="button-chat-settings"
          className={headerButton}
        >
          <Settings size={21} aria-hidden />
        </button>
      </header>

      <div
        ref={messagesRef}
        onScroll={({ currentTarget }) => {
          followLatest.current = currentTarget.scrollHeight - currentTarget.scrollTop - currentTarget.clientHeight < 24;
        }}
        role="log"
        aria-label={title}
        className="mx-auto flex min-h-0 w-full max-w-[760px] flex-1 flex-col gap-4 overflow-y-auto overscroll-contain px-4 py-3"
      >
        {visibleTranscript.length === 0 && (
          <section data-testid="chat-empty-state" className="mx-auto my-auto flex w-full max-w-[340px] shrink-0 flex-col items-center">
            <div className="mb-5 grid h-[76px] w-[76px] place-items-center rounded-[26px] bg-[#f0e5ff]">
              <VyvaIcon icon={MessageCircle} accent="spark" size={40} strokeWidth={2} />
            </div>
            <h2 className="mb-6 text-balance text-center font-display text-[28px] font-semibold leading-tight tracking-[-0.03em]">
              {t("chat.welcome", "How can I help?")}
            </h2>
            <div className="grid w-full gap-3">
              {prompts.map(({ icon: Icon, label, color }) => (
                <button
                  key={label}
                  type="button"
                  disabled={Boolean(text.trim())}
                  onClick={() => {
                    setText(label);
                    inputRef.current?.focus();
                  }}
                  className="flex min-h-[60px] items-center gap-3 rounded-[20px] border border-[#eee6f4] bg-white p-3 text-left text-[16px] font-semibold leading-tight shadow-[0_4px_18px_#40186606] hover:border-[#d3b6ef] disabled:opacity-50"
                >
                  <span className={`grid h-9 w-9 shrink-0 place-items-center rounded-xl text-vyva-purple ${color}`}>
                    <Icon size={19} aria-hidden />
                  </span>
                  {label}
                </button>
              ))}
            </div>
          </section>
        )}

        {visibleTranscript.map((msg, i) => (
          <div
            key={i}
            className={`flex shrink-0 items-end gap-2 ${msg.from === "user" ? "justify-end" : "justify-start"}`}
            data-testid={`bubble-chat-${msg.from}-${i}`}
          >
            {msg.from === "vyva" && (
              <span className="grid h-8 w-8 shrink-0 place-items-center rounded-full bg-[#eee5ff]">
                <VyvaMark className="h-6 w-6" />
              </span>
            )}
            <p className={`max-w-[84%] whitespace-pre-wrap rounded-[21px] px-4 py-3 text-[16px] leading-relaxed [overflow-wrap:anywhere] sm:max-w-[76%] ${msg.from === "user"
              ? "rounded-br-md bg-vyva-purple text-white"
              : "rounded-bl-md border border-[#eee6f4] bg-white shadow-[0_3px_14px_#40186606]"
            }`}>
              {msg.text}
            </p>
          </div>
        ))}
        {isTextSending && (
          <div className="flex shrink-0 items-center gap-2 px-2 text-[15px] font-medium text-[#695b74]" data-testid="bubble-chat-vyva-thinking">
            <LoaderCircle size={18} aria-hidden className="text-vyva-purple motion-safe:animate-spin" />
            {t("chat.replying", "VYVA is replying…")}
          </div>
        )}

      </div>

      <div className="mx-auto w-full max-w-[760px] shrink-0 px-4 pt-3" style={{ paddingBottom: "max(18px, env(safe-area-inset-bottom))" }}>
        <div className="flex items-end gap-2 rounded-[30px] border border-[#e4d7f0] bg-white p-2 pl-5 shadow-[0_6px_24px_#4018660a] focus-within:border-vyva-purple">
          <textarea
            ref={inputRef}
            value={text}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
                e.preventDefault();
                handleSend();
              }
            }}
            aria-label={t("chat.placeholder", "Type a message")}
            placeholder={t("chat.placeholder", "Type a message")}
            data-testid="input-chat-type"
            rows={1}
            className="max-h-[min(28dvh,140px)] min-h-11 min-w-0 flex-1 resize-none bg-transparent py-[10px] font-body text-[16px] leading-6 placeholder:text-[#756781] focus:outline-none"
          />
          <button
            type="button"
            onClick={handleSend}
            disabled={!text.trim() || isTextSending}
            aria-label={t("chat.sendMessage", "Send message")}
            data-testid="button-chat-send"
            className="grid h-11 w-11 shrink-0 place-items-center rounded-full bg-vyva-purple text-white disabled:bg-[#f0e7fc] disabled:text-[#8463a6]"
          >
            <ArrowUp size={23} strokeWidth={2.5} aria-hidden />
          </button>
        </div>
      </div>
    </div>
  );
};

export default ChatScreen;
