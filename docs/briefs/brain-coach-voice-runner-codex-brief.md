# Codex brief: Brain Coach voice runner (provider-agnostic)

Repo `VYVA-b2c/vyva-2.0`, branch `feat/brain-coach-voice-dashboard-dev`. Single database. Additive only, no new tables.

## Goal
Replace the ElevenLabs-specific Brain Coach wiring with a provider-agnostic voice runner. The provider is
transport and voice only (microphone in, speech out, speech-to-text). The server decides what to ask, in what order, and
how it is scored. First real adapter: OpenAI Realtime. Second: a throwing stub that proves the boundary.

## Do not touch (already verified, provider-free)
`server/lib/brainCoach/voiceSessions.ts`, the five session routes in `server/routes/brainCoach.ts`,
`src/lib/brainCoachVoiceSession.ts` (the API client), the dashboard, family page and digest.

## Build
1. `src/voice/brainCoach/types.ts`
   ```ts
   interface VoiceProvider {
     connect(opts: { language: string; instructions: string }): Promise<void>;
     say(text: string): Promise<void>;                 // speak exactly this text, then resolve
     listen(opts: { kind: "digits"|"count"|"short_answer"|"questions"; timeoutMs: number }): Promise<string | null>; // final transcript or null
     onConnection(cb: (state: "disconnected"|"reconnected") => void): void;
     close(): Promise<void>;
   }
   ```
2. `src/voice/brainCoach/runner.ts`: the only code that knows the sequence.
   `start` (BrainCoachVoiceSession) → `say(step prompt)` → `listen` → shape the transcript into a raw answer
   (digits only for `digits`, whole number for `count`, one value per question for `questions`) → `submit` →
   repeat until done → `close`. Empty or unclear transcript: ask once more, then
   `stage("transcription_failed")` and submit `null`. Connection loss maps to `disconnected`/`reconnected`.
3. `src/voice/brainCoach/adapters/openaiRealtime.ts`: connects with an ephemeral token from a new server route
   `POST /api/brain-coach/voice-token` (authenticated member only, short-lived, instructions fixed server-side:
   "read the given text, do nothing else; never judge answers"). The model never decides the next question.
4. `src/voice/brainCoach/adapters/stub.ts`: `connect` throws `VoiceProviderNotConfigured`.
5. Config `BRAIN_COACH_VOICE_PROVIDER = openai | stub`. Remove the Brain Coach client tools from
   `useVyvaVoice.ts`. Leave that hook's other agents (Companion, Concierge, etc.) unchanged.

## Coach lines (server-owned script)
The server supplies every spoken line: greeting, each step prompt, short transitions (several variants per language so it
does not repeat), and a closing. Lines are stored with the content, reviewable and translatable, and checked against the
forbidden-words list in `CLAUDE.md`. No praise or correction wording ("well done", "not quite"), because it implies a score.
The runner calls `say(line)` only with these lines.

## Rules
- Raw answers only: no points, no transcripts and no audio sent to the API or stored.
- The runner never says right/wrong, points, results, comparisons or age. Member-facing text follows `CLAUDE.md` language rules.
- Nothing authored in the provider console. All prompts come from the server.
- Idempotent retries (reuse `client_result_id` and `client_event_id`); abandon on page exit (existing behaviour).

## Verify
- Unit tests with a fake provider: happy path, unclear answer, timeout, disconnect/reconnect, page exit.
- Existing suites pass: `server/lib/brainCoach`, `src/lib/brainCoachVoiceSession.test.ts`.
- Set provider to `stub`: starting a session fails at `connect` with the stub error and `git diff` shows no change outside `src/voice/brainCoach/adapters/`.
- One real OpenAI session as a test member, then `GET /api/caregiver/brain-coach/:profileId/voice-practice` shows it.
