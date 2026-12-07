# Brain Coach voice: wire the microphone controls to the Brain Coach provider

For Codex. Raised as a P1 review finding on PR #1351 (`src/hooks/useVyvaVoice.ts`, around line 1748).
This needs a live-audio test, so it is not something to finish from unit tests alone.

## The problem
On the Brain Coach path, `useVyvaVoice.ts` builds a `BrainCoachVoiceRunner` and stores it in
`brainCoachRunnerRef`. It never sets `conversationRef`. The existing mic controls only act on `conversationRef`:

- `endUserTurn` calls `conversationRef.current?.setMicMuted(true)`, which does nothing here.
- `setMicrophoneMuted` returns `false` straight away when `conversationRef.current` is null.
- `beginUserTurn` has the same guard.

The overlay still offers those controls (`AppShell`, `VyvaSessionCta`). During an OpenAI Brain Coach session
the member can press mute and the provider keeps sending microphone audio. The mute button looks as though
it worked and did nothing.

`VoiceProvider` (`src/voice/brainCoach/types.ts`) has no mute method, so neither the runner nor the adapter can do it.

## What to build
1. `VoiceProvider`: add `setMuted(muted: boolean): void`.
   - `openaiRealtime.ts`: disable or enable the local mic track(s), `track.enabled = !muted`. Do not stop the
     tracks, because restarting them re-prompts for permission and adds latency.
   - `stub.ts`: no-op.
2. `BrainCoachVoiceRunner`: expose `setMuted(muted)` that forwards to the provider and ignores calls before
   `connect` or after `close`.
3. The runner also mutes while it is speaking. `listen()` unmutes when it opens a turn and re-mutes when it
   resolves, times out or is cancelled. A manual mute during `listen` must make the turn resolve as unclear
   or timed out through the existing retry path. It must never hang.
4. `useVyvaVoice.ts`: in `beginUserTurn`, `endUserTurn` and `setMicrophoneMuted`, route to
   `brainCoachRunnerRef.current` when it is set. Keep `isMicMuted` and `isUserSpeaking` state in step with it.
   Leave the ElevenLabs path untouched.

## Rules
- Mute only changes what leaves the device. No audio or transcript is stored, and none is sent to our API.
  That rule already holds, and this change must not weaken it.
- Member-facing copy follows the language rules in `CLAUDE.md`.
- Other agents (Companion, Concierge and so on) behave exactly as they do today.

## Verify
- Unit tests with a fake provider: `setMuted` is forwarded, ignored before connect and after close,
  `listen` unmutes and re-mutes, and a manual mute mid-turn ends the turn through the retry path.
- A hook-level test: with only `brainCoachRunnerRef` set, `endUserTurn` and `setMicrophoneMuted(true)`
  call the runner and return `true`.
- Break it on purpose: remove the routing in `endUserTurn` and confirm the new test goes red before trusting it.
- Live: one real session in a browser. Press mute mid-question and check in the browser's network or
  WebRTC stats that outbound audio is silent. Unmute and confirm the answer is heard.
- Existing suites still pass (`src/voice/brainCoach`, `src/lib/brainCoachVoiceSession.test.ts`,
  `server/routes/brainCoach.voiceToken.test.ts`), plus lint and typecheck.
