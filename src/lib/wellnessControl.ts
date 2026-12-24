import type {
  WellnessVoiceToolName,
  WellnessVoiceToolResult,
} from "./wellnessVoiceBridge";
export const upright = new Set([
  "tai-chi",
  "sit-to-stand",
  "heel-raises",
  "wall-push-ups",
  "side-steps",
]);
export function controls(
  video: HTMLVideoElement,
  cards: { id: string; title: string }[],
  allowed: string[],
  position: string,
  show: (id: string, step: number, state: string) => void,
  notify: (message: string) => void,
) {
  let id = "",
    state = "idle",
    step = 0,
    revision = 0,
    closed = false,
    support = false;
  const card = (k: string) => cards.find((c) => c.id === k);
  function update(s: string) {
    state = s;
    show(id, step, s);
    if (
      [
        "playing",
        "paused",
        "finished",
        "blocked",
        "closed",
        "stopped",
      ].includes(s)
    )
      notify(
        "Wellness " +
          id +
          " " +
          s +
          (s === "playing" ? ". Stay silent during playback." : ""),
      );
  }
  const result = (code: string, ok = false): WellnessVoiceToolResult => ({
    ok,
    code,
    activity: "wellness_routine",
    routine_id: id,
    routine_title: card(id)?.title || "",
    session_state: state,
  });
  function stop() {
    revision++;
    video.pause();
    video.removeAttribute("src");
    video.load();
    step = 0;
    update("stopped");
  }
  async function play(resume: boolean) {
    const version = ++revision;
    let timeout: ReturnType<typeof setTimeout> | undefined;
    try {
      await Promise.race([
        video.play(),
        new Promise((_, reject) => {
          timeout = setTimeout(reject, 2100);
        }),
      ]);
      if (closed || revision !== version) return result("wellness_ui_inactive");
      if (video.paused || video.ended || video.readyState < 2) throw Error();
      update("playing");
      return result(resume ? "routine_resumed" : "routine_started", true);
    } catch {
      if (closed || revision !== version) return result("wellness_ui_inactive");
      video.pause();
      update("blocked");
      return result("playback_blocked");
    } finally {
      clearTimeout(timeout);
    }
  }
  async function handle(
    name: WellnessVoiceToolName,
    p: Record<string, unknown> = {},
  ) {
    if (closed) return result("wellness_ui_inactive");
    if (
      name !== "stop_wellness_routine" &&
      p.routine_id &&
      !card(String(p.routine_id))
    )
      return result("routine_not_recognized");
    if (name === "stop_wellness_routine") {
      stop();
      return result("routine_stopped", true);
    }
    if (
      name === "pause_wellness_routine" ||
      name === "resume_wellness_routine"
    ) {
      if (!id || !["playing", "paused", "blocked"].includes(state))
        return result("wellness_ui_inactive");
      if (name === "resume_wellness_routine") return play(true);
      revision++;
      video.pause();
      update("paused");
      return result("routine_paused", true);
    }
    const adapt = name === "adapt_wellness_routine";
    let target = String(p.routine_id ?? "");

    const permitted = (v: string) =>
      allowed.includes(v) && !(upright.has(v) && position === "seated");
    if (adapt) {
      const easier = [
        "calm-breathing",
        "hand-breathing",
        "shoulder-release",
        "ankle-mobility",
        "chest-opener",
        "chair-yoga",
        "seated-strength",
      ];
      if (!["easier", "seated"].includes(String(p.adaptation)))
        return result("routine_not_allowed");
      const options = easier.filter(
        (v) =>
          permitted(v) &&
          card(v) &&
          (p.adaptation === "seated" ||
            !easier.includes(id) ||
            easier.indexOf(v) < easier.indexOf(id)),
      );
      if (!target) target = options[0] || "";
      if (!options.includes(target)) return result("routine_not_allowed");
    }
    if (!target) return result("routine_not_recognized");
    if (!permitted(target)) return result("routine_not_allowed");
    revision++;
    video.pause();
    id = target;
    step = 0;
    update("selected");
    if (adapt || name === "select_wellness_routine")
      return result(adapt ? "routine_adapted" : "routine_selected", true);
    if (upright.has(id) && !support) return result("standing_not_confirmed");
    return play(false);
  }
  return {
    handle,
    confirmSupport: () => {
      support = true;
    },
    advance: async (last: boolean) => {
      if (closed || state !== "playing") return;
      if (last) {
        update("finished");
        return;
      }
      step++;
      update("selected");
      await play(false);
    },
    close: () => {
      closed = true;
      revision++;
      video.pause();
      notify("Wellness screen closed");
    },
  };
}
