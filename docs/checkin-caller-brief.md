# Check-in Caller Brief — review only

Scoped to B2C recurring Check-in. No DDL. Reuse communications_log.metadata (encrypted preferences, transient offer codes, change receipts and encrypted tone history) and shared_memory.people.state (per-scope code dates, approved facts and a 60-day note reference). Use the existing deletion worker for provider removals. Check worker health before rollout. No changes to B2B.

Switches are independent opt-ins, absent means off. CHECKIN_MEMORY_ENABLED gates the brief, including its optional writer and approach. CHECKIN_MEMORY_WRITER_ENABLED requires cost approval, CHECKIN_VOICE_CHANGES_ENABLED requires a tool secret, CHECKIN_MOOD_ENABLED requires separate agreement and a future authorized reader. Check existing production flags before deploying. An already-enabled memory switch would start sending the extended brief on deployment. Publish the Site separately after backend validation.

## Tool contract for future setup

Name manage_checkin_calls. POST https://v2.vyva.life/api/public/checkin/manage_checkin_calls with application/json. Set X-VYVA-Checkin-Secret from a managed secret matching CHECKIN_VOICE_TOOL_SECRET (at least 32 random characters). Keep it outside the prompt. No client identity fields. Bind appointment_id to the server supplied appointment_id variable and conversation_id to the system conversation ID. Supply request_id as a unique opaque invocation identifier, stable for transport replays. Use letters, numbers, underscores or hyphens, 1–128 characters. Verify these runtime bindings before activation. Never ask the caller for IDs. Limit use to the current dispatched recurring call, at most 15 minutes. A missing end event can leave this window open until timeout.

Only send the fields for one action. Read back the saved schedule, including any pause. On error offer the nearest option and obtain agreement before retrying. Never infer consent from silence.

| action | Extra JSON fields | Meaning |
|---|---|---|
| get_schedule | none | Read current plan |
| change_schedule | days, time | Unique ISO weekday integers 1 Monday through 7 Sunday, HH:mm 00:00–23:59 Europe/Paris |
| pause_until | date | First eligible local day YYYY-MM-DD, tomorrow through 90 days ahead |
| stop_all | none | Immediately cancel future sessions and retries. New signup required. Does not require request_id |
| update_topics | add, remove, avoid | Arrays of topic keys. Avoid wins. Remove removes a chosen topic |

Keys are famille, jardinage, voyages, musique, lecture, cuisine, sport, animaux, actualites, cinema, souvenirs, creation. Receipt hashes last for the current call. The action log keeps only operation and time. No schedule edits add contact today. A tool cannot attest real-time presence beyond the server's current dispatch record and expiry. No agent configuration included.

## Writer and ideas

Use CHECKIN_WRITER_OPENAI_EU_KEY only for a separately verified EU-resident OpenAI project with approved Zero Data Retention, no data sharing, and support for GPT-4.1 nano. Do not configure until verified. store:false alone is insufficient. No training or retention can be verified by this code. Estimate 3,000 input and 300 output tokens at USD 0.10 and 0.40 per million respectively, USD 0.00042 per attempt before regional premiums. One retry at most.

The model selects indices of locally validated preference statements and an optional light note source, never arbitrary prose. Identity, raw transcripts and raw identifiers stay outside the model request. This prioritizes privacy over coverage. The deterministic parser supports seven languages but the scheduler still offers the existing five. Translated or paraphrased library discussions can go unrecognized. Mention matching uses literal English library text and a substantive reply after refusal filtering as evidence, not proof. Only accepted offered codes are recorded on writer success. Disabled or failed writer uses the first offered code. Without consent or available history there is no cross-call uniqueness guarantee. Last-call text is rendered from a surviving eligible fact. A failed writer saves no new facts or note. A crash after claiming can lose an update instead of duplicating a paid request.

## Tone proposal

No sentiment provider client. Use an injected read adapter only after separate authorization. Verify score scales and label vocabulary first. Ignore fewer than four scored turns and unknown labels. Of the last three eligible calls in 14 days, two frustration scores of at least 0.70 on a proposed 0–1 scale mean brief, otherwise two negative or frustrated labels mean gentle. One recent low or frustrated call means gentle for the next attempt only. Otherwise usual. No health or emergency use. No scores persisted. Encrypted label/date pairs expire after 30 days via scheduled cleanup. Never send labels to agents. Missing data has no effect.

## Offline verification

Run node scripts/test-caller-brief.mjs, node scripts/test-caller-brief-db.mjs, node scripts/test-checkin-memory.mjs, node scripts/test-checkin-quality.mjs, node scripts/test-public-checkin.mjs --db, node scripts/test-weekly-confirmation.mjs and node sites/vyva-demo/test-form.mjs. Use synthetic data and local PGlite only. No provider, production or Site publication steps.
