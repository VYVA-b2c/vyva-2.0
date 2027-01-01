import {
  useCallback,
  useRef,
  useState,
  useLayoutEffect,
  createContext,
  useContext,
  Suspense,
  type ReactNode,
} from "react";
import { Outlet, useLocation } from "react-router-dom";
import { useAuth } from "@/contexts/AuthContext";
import { useLanguage } from "@/i18n";
import { useBrainCoachNavigate } from "@/hooks/useBrainCoachNavigate";
import { useVyvaVoice } from "@/hooks/useVyvaVoice";
import { BRAIN_COACH_MODULES } from "@/games/brainCoachCatalog";
import { BrainCoachActivityShell } from "@/components/brain/BrainCoachFlowShell";
import { CoachIntro } from "@/games/shared/CoachIntro";
import {
  catalogue,
  copy,
  describe,
  gameId,
  screen,
  type Game,
} from "./catalogue";
import { authenticatedGuide } from "./authenticatedGuide";
import { Controls } from "./controls";

export interface Channel {
  // Both input and playout must be silenced synchronously, including queued sound.
  mute: (value: boolean) => void;
  close: () => void;
  update: (context: object) => void;
}
export type Connect = (options: {
  signal: AbortSignal;
  language: string;
  tool: (name: string, args: unknown) => Promise<object>;
  ended: () => void;
}) => Promise<Channel>;
type Run = {
  abort: AbortController;
  channel?: Channel;
  games: Game[];
  muted: boolean;
};
type Request = {
  id: string;
  path: string;
  result: object;
  from: string;
  resolve: (result: object) => void;
  timer: number;
  navigating: boolean;
};
const retry = {
  en: "Try again",
  es: "Reintentar",
  fr: "Réessayer",
  de: "Erneut versuchen",
  it: "Riprova",
  pt: "Tentar novamente",
} as const;
const Destination = createContext<Game | undefined>(undefined);
export function GuideRoutes({
  connect,
  enabled = false,
  reviewedLanguage = "es,en",
}: {
  connect?: Connect;
  enabled?: boolean;
  reviewedLanguage?: string;
}) {
  const { user, isLoading } = useAuth();
  const { language, profileId } = useLanguage();
  if (
    !user?.id ||
    isLoading ||
    (!connect && (!enabled || !reviewedLanguage.split(",").includes(language)))
  )
    return <Outlet />;
  return (
    <Session
      key={JSON.stringify([user.id, profileId, language])}
      connect={connect ?? authenticatedGuide(user.id)}
    />
  );
}
function Session({ connect }: { connect: Connect }) {
  const { language, t } = useLanguage(),
    ui = copy(language);
  const voice = useVyvaVoice(),
    busy = voice.isPreparing || voice.status !== "idle";
  const location = useLocation(),
    navigate = useBrainCoachNavigate();
  const current = useRef<Run>(),
    req = useRef<Request>(),
    route = useRef(location);
  const [run, setRun] = useState<Run>(),
    [error, setError] = useState(false),
    [muted, setMuted] = useState(false);
  const [ready, setReady] = useState(false);
  const game = run?.games.find((g) => g.path === location.pathname);
  const hub =
    location.pathname === "/mind-memory" ||
    BRAIN_COACH_MODULES.some((m) => m.route === location.pathname);
  const finish = useCallback((status: string) => {
    const p = req.current;
    if (!p) return;
    req.current = undefined;
    window.clearTimeout(p.timer);
    p.resolve({ status, id: p.id, ...(status === "landed" ? p.result : {}) });
  }, []);
  const stop = useCallback(() => {
    const r = current.current;
    current.current = undefined;
    finish("cancelled");
    r?.abort.abort();
    r?.channel?.close();
    setReady(false);
    setRun(undefined);
    setMuted(false);
    setError(false);
  }, [finish]);
  const notify = useCallback((r: Run, phase: string) => {
    if (current.current !== r) return;
    const path = route.current.pathname;
    r.channel?.update({ screen: screen(path, r.games), phase, language });
  }, [language]);
  async function start() {
    if (current.current || busy || !hub) return;
    setError(false);
    const r: Run = { abort: new AbortController(), games: [], muted: false };
    current.current = r;
    setRun(r);
    const signal = r.abort.signal;
    const fail = () => {
      if (current.current === r) {
        stop();
        setError(true);
      }
    };
    async function tool(name: string, args: unknown) {
      if (
        current.current !== r ||
        signal.aborted ||
        r.muted ||
        !r.channel ||
        !r.games.length
      )
        return { status: "inactive" };
      if (name === "list_games")
        return {
          language,
          practice: ui[8],
          categories: BRAIN_COACH_MODULES.map((m) => ({
            id: m.id,
            title: t(m.titleKey, m.title),
          })),
          games: r.games.map(({ id, title, category }) => ({
            id,
            title,
            category,
          })),
        };
      if (
        !args ||
        Array.isArray(args) ||
        typeof args !== "object" ||
        Object.keys(args).length !== 1 ||
        !Object.hasOwn(args, "id") ||
        !("id" in args) ||
        typeof args.id !== "string"
      )
        return { status: "unknown" };
      if (name !== "show_brain_screen") return { status: "unsupported" };
      const id = args.id;
      const module = BRAIN_COACH_MODULES.find((m) => m.id === id);
      const g = r.games.find((x) => x.id === id);
      if (!module && id !== "menu" && !gameId(id)) return { status: "unknown" };
      const path = module?.route ?? (id === "menu" ? "/mind-memory" : g?.path);
      if (!path) return { status: "unavailable" };
      if (req.current) return { status: "busy" };
      return new Promise<object>((resolve) => {
        const p: Request = {
          id,
          path,
          result: {},
          from: route.current.key,
          resolve,
          navigating: false,
          timer: window.setTimeout(() => finish("timeout"), 11500),
        };
        req.current = p;
        void catalogue(language, t, signal)
          .then((fresh) => {
            if (
              req.current !== p ||
              current.current !== r ||
              r.muted ||
              route.current.key !== p.from
            )
              return;
            const available = fresh.filter((x) =>
              r.games.some((y) => y.id === x.id && y.path === x.path),
            );
            if (g && !available.some((x) => x.id === id))
              return finish("unavailable");
            p.result = g
              ? { title: g.title, ...describe(g.id, language) }
              : {
                  title: module
                    ? t(module.titleKey, module.title)
                    : "Brain Coach",
                  games: available
                    .filter((x) => !module || x.category === id)
                    .map(({ id, title, category }) => ({
                      id,
                      title,
                      category,
                    })),
                };
            p.navigating = true;
            if (route.current.pathname === path) {
              if (!visible(id, g)) return finish("unavailable");
              window.scrollTo(0, 0);
              return finish("landed");
            }
            navigate(path);
          })
          .catch(() => {
            if (req.current === p) finish("unavailable");
          });
      });
    }
    try {
      const games = await catalogue(language, t, signal);
      if (signal.aborted) return;
      r.games = games;
      const channel = await connect({ signal, language, tool, ended: fail });
      if (signal.aborted) {
        channel.close();
        return;
      }
      r.channel = channel;
      setReady(true);
      notify(r, "hub");
    } catch {
      fail();
    }
  }
  function visible(id: string, g?: Game) {
    const markers: Record<string, string> = {
      menu: "mind-memory-master-layout",
      memory: "memory-games-flow-shell",
      reflexes: "attention-boosters-flow-shell",
      thinking: "executive-function-flow-shell",
      senses: "senses-flow-shell",
    };
    const selector = !g
      ? '[data-testid="' + markers[id] + '"]'
      : g.pilot
        ? '[data-scene-kind="intro"] [data-testid="touch-start"]'
        : '[data-guide-intro="' + g.id + '"]';
    return !!document.querySelector(selector)?.getClientRects().length;
  }
  useLayoutEffect(() => {
    const leave = () => stop();
    const hide = () => {
      if (document.hidden) stop();
    };
    window.addEventListener("pagehide", leave);
    document.addEventListener("visibilitychange", hide);
    return () => {
      window.removeEventListener("pagehide", leave);
      document.removeEventListener("visibilitychange", hide);
      stop();
    };
  }, [stop]);
  useLayoutEffect(() => {
    if (!run || ready) return;
    const timeout = window.setTimeout(() => {
      if (current.current === run) {
        stop();
        setError(true);
      }
    }, 20000);
    return () => window.clearTimeout(timeout);
  }, [run, ready, stop]);
  useLayoutEffect(() => {
    route.current = location;
    const r = current.current;
    if (!r) return;
    if (busy || (!hub && !game) || (game && location.state)) {
      stop();
      return;
    }
    const pending = req.current;
    if (
      pending &&
      pending.from !== location.key &&
      (!pending.navigating || pending.path !== location.pathname)
    )
      finish("cancelled");
    const id = screen(location.pathname, r.games);
    notify(r, "loading");
    let landed = false;
    const check = () => {
      if (
        current.current !== r ||
        route.current.key !== location.key ||
        !visible(id, game)
      )
        return;
      observer.disconnect();
      landed = true;
      notify(r, game ? "intro" : "hub");
      if (req.current?.navigating && req.current.id === id) {
        window.scrollTo(0, 0);
        finish("landed");
      }
    };
    const observer = new MutationObserver(check);
    observer.observe(document.body, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ["style", "data-scene-kind"],
    });
    check();
    const stalled = window.setTimeout(() => {
      if (current.current === r && !landed) {
        notify(r, "unavailable");
        finish("unavailable");
        stop();
      }
    }, 9000);
    const beforePlay = (e: Event) => {
      if (
        e.target instanceof Element &&
        e.target.closest('[data-testid="touch-start"]')
      )
        stop();
    };
    document.addEventListener("click", beforePlay, true);
    return () => {
      window.clearTimeout(stalled);
      observer.disconnect();
      document.removeEventListener("click", beforePlay, true);
    };
  }, [location, game, busy, hub, notify, stop, finish]);
  function toggle() {
    if (!run?.channel) return;
    run.muted = !run.muted;
    if (run.muted) finish("cancelled");
    run.channel.mute(run.muted);
    setMuted(run.muted);
    if (!run.muted) notify(run, "resumed");
  }
  const control =
    "min-h-11 rounded-full border border-purple-200 px-3 font-semibold";
  return (
    <Controls.Provider
      value={{
        active: !!run,
        label: run ? ui[3] : ui[0],
        click: run ? stop : start,
        disabled: !run && (!hub || busy),
        stop,
      }}
    >
      {error && (
        <div
          role="alert"
          className="fixed inset-x-2 top-4 z-[200] mx-auto max-w-md rounded-xl bg-white p-3 text-center text-purple-950 shadow-lg"
        >
          {ui[7]}{" "}
          {hub && !busy && (
            <button type="button" className={control} onClick={start}>
              {retry[language]}
            </button>
          )}
          <button className={control} onClick={() => setError(false)}>
            {ui[5]}
          </button>
        </div>
      )}
      {run && (
        <aside
          aria-label={ui[0]}
          lang={language}
          className="sticky top-0 z-50 flex flex-wrap items-center justify-center gap-2 bg-white p-2 text-purple-950 shadow"
        >
          <span role="status">{ready ? ui[0] : ui[11]}</span>
          {ready && (
            <button className={control} aria-pressed={muted} onClick={toggle}>
              {muted ? ui[2] : ui[1]}
            </button>
          )}
          <button className={control} onClick={stop}>
            {ui[3]}
          </button>
        </aside>
      )}
      <Destination.Provider value={game}>
        <Suspense fallback={<div role="status">…</div>}>
          <Outlet />
        </Suspense>
      </Destination.Provider>
    </Controls.Provider>
  );
}
// On guide visits only, keep any automatically running board unmounted until the user continues.
// Stop/mute must not start a timer. Latch the introduction until explicit Continue.
export function GuideIntro({ children }: { children: ReactNode }) {
  const destination = useContext(Destination);
  const location = useLocation();
  const [game, setGame] = useState(location.state ? undefined : destination);
  const { language } = useLanguage(),
    navigate = useBrainCoachNavigate(),
    controls = useContext(Controls);
  if (!game || game.pilot || location.state) return <>{children}</>;
  const ui = copy(language);
  return (
    <BrainCoachActivityShell
      title={game.title}
      frameClassName="[&_h1]:whitespace-normal [&_h1]:break-words"
      onBack={() => navigate(-1)}
      action={<span />}
      presentationId="brain_coach.guide.intro.touch"
      sceneId="brain_coach.guide.intro"
      sceneKind="intro"
      sceneLayout="rule_preview"
    >
      <div data-guide-intro={game.id} lang={language}>
        <CoachIntro
          action={ui[6]}
          onStart={() => {
            controls?.stop();
            setGame(undefined);
          }}
        >
          {describe(game.id, language).how}
        </CoachIntro>
      </div>
    </BrainCoachActivityShell>
  );
}
