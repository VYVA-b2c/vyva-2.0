import { afterEach, beforeEach, expect, it, vi } from "vitest";
import {
  authenticatedGuide,
  greetings,
  GUIDE_LIMIT_MS,
} from "./authenticatedGuide";

const signed_url =
  "wss://api.elevenlabs.io/v1/convai/conversation?agent_id=agent_synthetic&conversation_signature=x&conversation_id=y";
function session() {
  return {
    setVolume: vi.fn(),
    setMicMuted: vi.fn(),
    endSession: vi.fn(async () => {}),
    sendContextualUpdate: vi.fn(),
  };
}
async function open(language: string, body: object) {
  const live = session(),
    ended = vi.fn(),
    tool = vi.fn(async () => ({ status: "landed" }));
  const start = vi.fn(async (_options: Record<string, unknown>) => live);
  const post = vi.fn(async () => Response.json(body));
  const channel = await authenticatedGuide(
    "a",
    post as never,
    start as never,
  )({ signal: new AbortController().signal, language, tool, ended });
  return { live, ended, tool, channel, options: start.mock.calls[0][0] };
}
beforeEach(() => void vi.useFakeTimers());
afterEach(() => void vi.useRealTimers());

it.each(Object.keys(greetings))(
  "opens the shared agent as the in-app guide in %s",
  async (language) => {
    const { options, channel } = await open(language, {
      signed_url,
      mode: "in_app_guide",
    });
    expect(options.overrides).toEqual({
      agent: {
        language,
        firstMessage: greetings[language as keyof typeof greetings],
      },
    });
    expect(options.dynamicVariables).toEqual({
      session_mode: "in_app_guide",
      scheduled_whatsapp: "false",
      preferred_language: language,
    });
    // Screen tools only: nothing here can read, submit or score an exercise.
    expect(Object.keys(options.clientTools as object).sort()).toEqual([
      "list_games",
      "show_brain_screen",
    ]);
    channel.close();
  },
);
it("keeps the earlier guide exactly as it was", async () => {
  const es = await open("es", { signed_url });
  expect(es.options).not.toHaveProperty("overrides");
  expect(es.options).not.toHaveProperty("dynamicVariables");
  const en = await open("en", { signed_url });
  expect(en.options.overrides).toEqual({ agent: { language: "en" } });
  expect(en.options).not.toHaveProperty("dynamicVariables");
});
it("refuses a mode it does not know", async () => {
  await expect(open("es", { signed_url, mode: "voice" })).rejects.toThrow();
});
it("silences the microphone and navigation when muted or closed", async () => {
  const { live, channel, options, tool } = await open("fr", {
    signed_url,
    mode: "in_app_guide",
  });
  const tools = options.clientTools as Record<
    string,
    (args: unknown) => Promise<string>
  >;
  expect(await tools.show_brain_screen({ id: "memory" })).toContain("landed");
  channel.mute(true);
  expect(live.setMicMuted).toHaveBeenLastCalledWith(true);
  expect(live.setVolume).toHaveBeenLastCalledWith({ volume: 0 });
  expect(await tools.show_brain_screen({ id: "memory" })).toContain("inactive");
  channel.close();
  expect(live.endSession).toHaveBeenCalledOnce();
  expect(await tools.list_games({})).toContain("inactive");
  expect(tool).toHaveBeenCalledOnce();
});
it("ends a forgotten guide visit, and only once", async () => {
  const { live, ended, channel } = await open("de", {
    signed_url,
    mode: "in_app_guide",
  });
  await vi.advanceTimersByTimeAsync(GUIDE_LIMIT_MS - 1);
  expect(live.endSession).not.toHaveBeenCalled();
  await vi.advanceTimersByTimeAsync(1);
  expect(live.endSession).toHaveBeenCalledOnce();
  expect(ended).toHaveBeenCalledOnce();
  channel.close();
  const other = await open("pt", { signed_url, mode: "in_app_guide" });
  other.channel.close();
  await vi.advanceTimersByTimeAsync(GUIDE_LIMIT_MS);
  expect(other.ended).not.toHaveBeenCalled();
});
