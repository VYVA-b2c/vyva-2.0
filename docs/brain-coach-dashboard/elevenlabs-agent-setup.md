# Brain Coach voice agent: ElevenLabs Agents setup

Agent env var: `ELEVENLABS_BRAIN_COACH_AGENT_ID` (domain `brain_coach`). The agent is a **voice interface only**:
the server owns the question order, wording and scoring; the browser owns the member's session. The agent never
holds credentials and never sees a score.

## Dynamic variable
- `program_key` (string): a program with `needs_screen = false` and `is_active = true` in `bc_programs`.
  Today only `dev_voice_practice_rehearsal_v1` qualifies.

## Client tools (Tools → Add client tool; "Wait for response" ON for all four)

| name | parameters |
|---|---|
| `start_brain_coach_session` | `program_key` string, required (use `{{program_key}}`) |
| `submit_brain_coach_answer` | `step_index` number, required; `answer` string/number, optional (digits: digits only, up to 40; counts: whole number ≥ 0); `answers` object, optional (question id → value) for multi-question steps. Send `answer: null` if the member gave none |
| `report_brain_coach_transcription_failed` | none |
| `abandon_brain_coach_session` | none |

Tool descriptions (paste):
- start: "Begin the practice session. Returns the first step to read aloud."
- submit: "Send the member's spoken answer exactly as understood, for the current step only. Returns the next step or done."
- transcription_failed: "Call when you could not understand the member after asking once more."
- abandon: "Call only if the member clearly wants to stop."

## System prompt block (paste into the agent prompt)

```
You are the voice for a short, friendly daily practice. Keep it warm, calm and unhurried.
1. At the start, call start_brain_coach_session with program_key = {{program_key}}.
2. Read each step's prompt aloud, in the member's language, using the prompt text you are given. Do not rephrase
   it, add hints, or reveal anything about how answers are judged.
3. Wait for the member to answer. Pass exactly what you understood to submit_brain_coach_answer for that
   step_index. For digits, send only the digits. For counts, send a whole number. If a step has several
   questions, ask them one at a time and send them together in `answers`.
4. If you did not understand, ask once more. If you still cannot understand, call
   report_brain_coach_transcription_failed, then send answer null.
5. Never say whether an answer was right or wrong, never mention points, results or comparisons, and never
   mention age. Say "thank you" and move on. When the tool returns done, close warmly and briefly.
6. If the member wants to stop, call abandon_brain_coach_session and say goodbye kindly.
```

## Verify
After saving, run one session as a test member and check
`GET /api/caregiver/brain-coach/:profileId/voice-practice` shows it.
