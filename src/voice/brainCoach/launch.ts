import { apiFetch } from "@/lib/queryClient";
import { BrainCoachVoiceRunner } from "./runner";
import { StubBrainCoachVoiceProvider } from "./adapters/stub";
import { StudioBrainCoachVoiceRunner } from "./adapters/studioRealtime";

type LaunchResponse = { provider:"studio"|"stub"; program_key:string };

export type BrainCoachVoiceRunnerHandle = {
  run(programKey: string): Promise<void>;
  stop(keepalive?: boolean): Promise<void>;
};

export async function loadBrainCoachVoiceLaunch(onConnected: () => void): Promise<{
  programKey:string;
  runner:BrainCoachVoiceRunnerHandle;
}> {
  const response = await apiFetch("/api/brain-coach/voice-token", {
    method:"POST",
    headers:{ "content-type":"application/json" },
    body:"{}",
  });
  if (!response.ok) throw new Error("brain_coach_voice_unavailable");
  const launch = await response.json() as LaunchResponse;
  if (!launch.program_key) throw new Error("brain_coach_voice_program_missing");
  if (launch.provider === "studio") {
    return { programKey:launch.program_key, runner:new StudioBrainCoachVoiceRunner(launch.program_key, onConnected) };
  }
  if (launch.provider === "stub") {
    return { programKey:launch.program_key, runner:new BrainCoachVoiceRunner(new StubBrainCoachVoiceProvider(), undefined, 20_000, onConnected) };
  }
  throw new Error("brain_coach_voice_provider_invalid");
}
