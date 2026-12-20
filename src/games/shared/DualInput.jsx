import { useState } from "react";
import { Mic, SendHorizonal } from "lucide-react";
import { useSpeechRecognition } from "@/games/memory/useSpeechRecognition";
import { cn } from "@/lib/utils";

export default function DualInput({
  value,
  onChange,
  onSubmit,
  placeholder,
  submitLabel,
  skipLabel,
  onSkip,
  dictateLabel,
  listeningLabel,
  voiceUnavailableLabel,
  language,
  disabled = false,
  compact = false,
}) {
  const [voiceTranscript, setVoiceTranscript] = useState("");
  const [editedAfterVoice, setEditedAfterVoice] = useState(false);
  const [interimTranscript, setInterimTranscript] = useState("");

  const { isSupported, isListening, startListening, stopListening } = useSpeechRecognition({
    language,
    interimResults: true,
    onInterimTranscript: setInterimTranscript,
    onTranscript: (transcript) => {
      const trimmed = transcript.trim();
      if (!trimmed) return;
      onChange(trimmed);
      setVoiceTranscript(trimmed);
      setEditedAfterVoice(false);
      setInterimTranscript("");
    },
  });

  const resetVoiceState = () => {
    setVoiceTranscript("");
    setEditedAfterVoice(false);
    setInterimTranscript("");
  };

  const handleTextChange = (event) => {
    const nextValue = event.target.value;
    onChange(nextValue);
    setEditedAfterVoice(Boolean(voiceTranscript) && nextValue.trim() !== voiceTranscript.trim());
  };

  const handleSubmit = (event) => {
    event.preventDefault();
    const trimmed = String(value ?? "").trim();
    if (!trimmed || disabled) return;

    onSubmit(trimmed, voiceTranscript && !editedAfterVoice ? "voice" : "typed");
    resetVoiceState();
  };

  const handleDictate = () => {
    if (disabled || !isSupported) return;
    if (isListening) {
      stopListening();
      return;
    }
    resetVoiceState();
    startListening();
  };

  return (
    <form className="w-full" onSubmit={handleSubmit}>
      <div className="grid grid-cols-[minmax(0,1fr)_48px] items-center gap-2 sm:grid-cols-[minmax(0,1fr)_64px]">
        <label className="min-w-0">
          <span className="sr-only">{placeholder}</span>
          <textarea
            value={value}
            onChange={handleTextChange}
            disabled={disabled}
            placeholder={placeholder}
            rows={2}
            className={cn(
              "w-full resize-y rounded-[22px] border-2 border-[#E7D8F3] bg-white px-3 py-3 font-body font-semibold leading-snug text-[#2B2233] outline-none placeholder:text-[#74617F] focus:border-[#6B21A8] focus:ring-4 focus:ring-purple-100 disabled:bg-[#F5F0EA]",
              compact ? "min-h-[72px] text-[17px]" : "min-h-[84px] text-[18px]",
            )}
          />
        </label>

        <button
          type="button"
          onClick={handleDictate}
          disabled={disabled || !isSupported}
          aria-label={isSupported ? dictateLabel : voiceUnavailableLabel}
          title={isSupported ? dictateLabel : voiceUnavailableLabel}
          className="flex items-center justify-center justify-self-center rounded-[22px] text-white shadow-vyva-card transition-transform active:scale-[0.98] disabled:opacity-50 sm:justify-self-auto size-12 sm:size-16"
          style={{ background: isListening ? "#0F766E" : "#6B21A8" }}
        >
          <Mic size={24} strokeWidth={2.5} aria-hidden="true" />
        </button>
      </div>

      <div aria-live="polite" className="text-left text-base font-semibold text-[#675574] empty:hidden">
        {interimTranscript || (isListening ? listeningLabel : "")}
      </div>

      <button
        type="submit"
        disabled={disabled || !String(value ?? "").trim()}
        className="mt-3 flex w-full items-center justify-center gap-3 rounded-full bg-[#6B21A8] px-6 font-body font-black text-white shadow-vyva-card transition-transform active:scale-[0.99] disabled:opacity-50 min-h-[56px] text-[20px]"
      >
        <SendHorizonal size={26} aria-hidden="true" />
        {submitLabel}
      </button>

      {onSkip && skipLabel ? (
        <button
          type="button"
          onClick={() => {
            resetVoiceState();
            onSkip();
          }}
          disabled={disabled}
          className="mt-1 rounded-full px-4 font-body font-extrabold text-[#6B21A8] underline underline-offset-4 disabled:opacity-50 min-h-12 text-[17px]"
        >
          {skipLabel}
        </button>
      ) : null}
    </form>
  );
}
