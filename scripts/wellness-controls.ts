import assert from "node:assert/strict";
import { controls } from "../src/lib/wellnessControl";
async function run() {
  const ids = ["tai-chi", "chair-yoga", "calm-breathing", "side-steps"];
  const video = {
    paused: true,
    ended: false,
    currentTime: 8,
    readyState: 3,
    blocked: false,
    async play() {
      if (this.blocked) throw Error();
      this.paused = false;
    },
    pause() {
      this.paused = true;
    },
    load() {},
    removeAttribute() {},
  };
  const events: string[] = [];
  const make = (pos: string) =>
    controls(
      video as unknown as HTMLVideoElement,
      ids.map((id) => ({ id, title: id })),
      ids.slice(0, 3),
      pos,
      () => {},
      (s) => events.push(s),
    );
  const c = make("both");
  const doTool = (
    action: "start" | "select" | "pause" | "resume" | "adapt" | "stop",
    routine_id?: string,
  ) =>
    c.handle(`${action}_wellness_routine`, {
      routine_id,
      adaptation: "easier",
    });
  assert.equal((await doTool("select", "fake")).code, "routine_not_recognized");
  assert.equal(
    (await doTool("start", "side-steps")).code,
    "routine_not_allowed",
  );
  assert.equal(
    (await doTool("start", "tai-chi")).code,
    "standing_not_confirmed",
  );
  assert.equal(
    (
      await make("seated").handle("start_wellness_routine", {
        routine_id: "tai-chi",
      })
    ).code,
    "routine_not_allowed",
  );
  assert.equal((await doTool("select", "chair-yoga")).code, "routine_selected");
  assert(video.paused);
  video.blocked = true;
  assert.equal((await doTool("start", "chair-yoga")).code, "playback_blocked");
  video.blocked = false;
  assert.equal((await doTool("start", "chair-yoga")).code, "routine_started");
  assert.equal((await doTool("pause")).code, "routine_paused");
  assert(video.paused);
  video.blocked = true;
  assert(!(await doTool("resume")).ok);
  video.blocked = false;
  assert.equal((await doTool("resume")).code, "routine_resumed");
  assert.equal(video.currentTime, 8);
  const adapted = await doTool("adapt");
  assert.equal(adapted.routine_id, "calm-breathing");
  assert.equal(adapted.code, "routine_adapted");
  for (let i = 0; i < 2; i++)
    assert.equal((await doTool("stop")).code, "routine_stopped");
  c.close();
  for (const name of [
    "start",
    "resume",
    "pause",
    "select",
    "adapt",
    "stop",
  ] as const)
    assert(!(await doTool(name)).ok);
  assert(events.some((e) => e.includes("blocked")));
  assert(events.at(-1)?.includes("closed"));
  console.log("Wellness media controls passed");
}
void run();
