import type {
  PartialOptions,
  Conversation as Session,
} from "@elevenlabs/client";
import { apiFetch } from "@/lib/queryClient";
import type { LanguageCode } from "@/i18n/languages";
import { draftConnector } from "./transport";
import type { Connect } from "./GuideRoutes";

// The published agent greets people for a scheduled call. In the app, the guide
// opens with its own greeting and says it is an AI assistant, like every session.
export const greetings: Record<LanguageCode, string> = {
  en: "Hello! I'm your VYVA Brain Coach, an AI assistant. What would you like to explore today?",
  es: "¡Hola! Soy tu Brain Coach de VYVA, un asistente de inteligencia artificial. ¿Qué te apetece ejercitar hoy?",
  fr: "Bonjour ! Je suis votre Brain Coach VYVA, un assistant d’intelligence artificielle. Qu’aimeriez-vous découvrir aujourd’hui ?",
  de: "Hallo! Ich bin dein Brain Coach von VYVA, ein KI-Assistent. Worauf hast du heute Lust?",
  it: "Ciao! Sono il tuo Brain Coach di VYVA, un assistente di intelligenza artificiale. Cosa ti va di allenare oggi?",
  pt: "Olá! Sou o seu Brain Coach da VYVA, um assistente de inteligência artificial. O que gostaria de exercitar hoje?",
};
// The shared agent allows hour-long scheduled sessions. Keep a guide visit short.
export const GUIDE_LIMIT_MS = 15 * 60000;

type Start = (options: PartialOptions) => Promise<Session>;
async function startSDK(options: PartialOptions) {
  const { Conversation } = await import("@elevenlabs/client");
  return Conversation.startSession({ ...options, textOnly: false });
}
export function authenticatedGuide(
  profile: string,
  post = apiFetch,
  start: Start = startSDK,
): Connect {
  return draftConnector(async ({ signal, language, clientTools, onEnd }) => {
    if (!profile || signal.aborted) throw new Error("inactive");
    const authorize = () =>
      post("/api/brain-coach/guide-token", {
        method: "POST",
        body: JSON.stringify({ language, profile }),
        cache: "no-store",
        signal,
        redirect: "error",
      });
    let response = await authorize();
    // Only retry a confirmed auth lookup failure, before any provider request.
    if (
      response.status === 503 &&
      (await response.json().catch(() => null))?.code ===
        "AUTH_DATABASE_UNAVAILABLE"
    ) {
      signal.throwIfAborted();
      await new Promise<void>((resolve, reject) => {
        const cancel = () => {
          clearTimeout(timer);
          reject(new Error("cancelled"));
        };
        const timer = setTimeout(
          () => {
            signal.removeEventListener("abort", cancel);
            resolve();
          },
          5200 + Math.floor(Math.random() * 400),
        );
        signal.addEventListener("abort", cancel, { once: true });
      });
      signal.throwIfAborted();
      response = await authorize();
    }
    if (!response.ok) throw new Error("unavailable");
    const { signed_url, mode } = await response.json();
    const shared = mode === "in_app_guide";
    if (
      (mode !== undefined && !shared) ||
      (shared && !Object.hasOwn(greetings, language))
    )
      throw new Error("unavailable");
    const spoken = language as LanguageCode;
    const target = new URL(signed_url);
    if (
      target.origin !== "wss://api.elevenlabs.io" ||
      target.pathname !== "/v1/convai/conversation" ||
      target.username ||
      target.password ||
      target.hash ||
      target.searchParams.getAll("agent_id").length !== 1 ||
      !target.searchParams.get("conversation_signature") ||
      target.searchParams.getAll("conversation_signature").length !== 1 ||
      !target.searchParams.get("conversation_id") ||
      target.searchParams.getAll("conversation_id").length !== 1 ||
      !target.searchParams.get("agent_id") ||
      signal.aborted
    )
      throw new Error("unavailable");
    let active: Session | undefined,
      closed = false,
      muted = false,
      limit: ReturnType<typeof setTimeout> | undefined;
    const ended = new WeakSet<Session>();
    function silence(s: Session) {
      if (ended.has(s)) return;
      ended.add(s);
      try {
        s.setVolume({ volume: 0 });
      } catch {
        // Still attempt to mute and close a session that lost its audio output.
      }
      try {
        s.setMicMuted(true);
      } catch {
        // Always close the session even if the microphone is unavailable.
      }
      void s.endSession().catch(() => {});
    }
    function close() {
      closed = true;
      clearTimeout(limit);
      signal.removeEventListener("abort", close);
      if (active) silence(active);
    }
    function lost() {
      if (closed) return;
      close();
      onEnd();
    }
    signal.addEventListener("abort", close, { once: true });
    const wrap = (name: keyof typeof clientTools) => async (args: unknown) => {
      if (closed || signal.aborted || muted) return '{"status":"inactive"}';
      const result = await clientTools[name](args);
      return closed || signal.aborted || muted
        ? '{"status":"inactive"}'
        : JSON.stringify(result);
    };
    function bind(s: Session) {
      active = s;
      if (closed || signal.aborted) silence(s);
    }
    try {
      const session = await start({
        signedUrl: signed_url,
        ...(shared
          ? {
              overrides: {
                agent: { language: spoken, firstMessage: greetings[spoken] },
              },
              dynamicVariables: {
                session_mode: mode,
                scheduled_whatsapp: "false",
                preferred_language: spoken,
              },
            }
          : language === "en"
            ? { overrides: { agent: { language: "en" as const } } }
            : {}),
        textOnly: false,
        onConversationCreated: bind,
        onDisconnect: lost,
        onError: lost,
        clientTools: {
          list_games: wrap("list_games"),
          show_brain_screen: wrap("show_brain_screen"),
        },
      });
      bind(session);
      if (closed || signal.aborted) throw new Error("cancelled");
      if (shared) limit = setTimeout(lost, GUIDE_LIMIT_MS);
      return {
        close,
        mute(value) {
          if (closed) return;
          muted = value;
          try {
            session.setVolume({ volume: value ? 0 : 1 });
            session.setMicMuted(value);
          } catch {
            lost();
          }
        },
        update(context) {
          if (!closed && !muted)
            try {
              session.sendContextualUpdate(JSON.stringify(context));
            } catch {
              lost();
            }
        },
      };
    } catch {
      close();
      throw new Error("unavailable");
    }
  });
}
