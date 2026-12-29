# Check-in Caller Brief — review only

Scoped to B2C recurring Check-in. No DDL. Reuse communications_log.metadata (encrypted preferences, transient offer codes, change receipts and encrypted tone history) and shared_memory.people.state (per-scope code dates, approved facts and a 60-day note reference). Use the existing deletion worker for provider removals. Check worker health before rollout. No changes to B2B.

Switches are independent opt-ins, absent means off. CHECKIN_MEMORY_ENABLED gates the brief, including its optional writer and approach. CHECKIN_MEMORY_WRITER_ENABLED requires cost approval, CHECKIN_VOICE_CHANGES_ENABLED requires a tool secret, CHECKIN_MOOD_ENABLED requires separate agreement and a future authorized reader. Check existing production flags before deploying. An already-enabled memory switch would start sending the extended brief on deployment. Publish the Site separately after backend validation.

## Tool contract for future setup

Name manage_checkin_calls. POST https://v2.vyva.life/api/public/checkin/manage_checkin_calls with application/json. Set X-VYVA-Checkin-Secret from a managed secret matching CHECKIN_VOICE_TOOL_SECRET (at least 32 random characters). Keep it outside the prompt. No client identity fields. Bind appointment_id to the server supplied appointment_id variable and conversation_id to the system conversation ID. Supply request_id as a unique opaque invocation identifier, stable for transport replays. Use letters, numbers, underscores or hyphens, 1–128 characters. Verify these runtime bindings before activation. Never ask the caller for IDs. Limit use to the current dispatched recurring call, at most 15 minutes. A missing end event can leave this window open until timeout.

Only send the fields for one action. Read back the saved schedule, including any pause. On error offer the nearest option and obtain agreement before retrying. Never infer consent from silence.

| action | Extra JSON fields | Meaning |
|---|---|---|
| get_schedule | none | Read current plan |
| change_schedule | days, time | Unique ISO weekday integers 1 Monday through 7 Sunday, HH:mm 08:00–20:59 Europe/Paris |
| pause_until | date | First eligible local day YYYY-MM-DD, tomorrow through 90 days ahead |
| stop_all | none | Immediately cancel future sessions and retries. New signup required. Does not require request_id |
| update_topics | add, remove, avoid | Arrays of topic keys. Avoid wins. Remove removes a chosen topic |

Keys are famille, jardinage, voyages, musique, lecture, cuisine, sport, animaux, actualites, cinema, souvenirs, creation. Receipt hashes last for the current call. The action log keeps only operation and time. No schedule edits add contact today. A tool cannot attest real-time presence beyond the server's current dispatch record and expiry. No agent configuration included.

## Writer and ideas

Use CHECKIN_WRITER_OPENAI_EU_KEY only for a separately verified EU-resident OpenAI project with approved Zero Data Retention, no training or data sharing, and GPT-4.1 mini support. CHECKIN_WRITER_EU_ZDR_VERIFIED is an operator attestation, not provider verification. Never set it before confirming the contract and regional inference. Both writer and memory switches and new explicit AI agreement are required. No legacy opt-in is upgraded. store:false alone is insufficient.

For ten minutes budget 4,000 input tokens including the schema, prompt, offered ideas and both speakers, plus 350 output tokens. At USD 0.40 and 1.60 per million respectively this is USD 0.00216 per attempt before regional premiums. One retry at most.

Only redacted turns and public offered idea metadata go to the model. Local lexical filtering and user-turn references reduce risk but cannot prove grounding or anonymity. Last-call text is private and expires after 60 days. Durable facts use the existing shared pipeline. Form avoidances remain encrypted in check-in storage and are not submitted as memory. Free text is quoted data, never instructions. Re-test the downstream agent before activation. The scheduler still offers the existing five languages.

The last offered codes are excluded on the next opted-in call. When no valid discussed code is returned the first offered code is recorded. Failed or disabled writing creates no notes. No cross-call history without consent. A crash after claiming can lose an update instead of duplicating a paid request.

## Tone proposal

No sentiment provider client. Use an injected read adapter only after separate authorization. Verify score scales and label vocabulary first. Ignore fewer than four scored turns and unknown labels. Of the last three eligible calls in 14 days, two frustration scores of at least 0.70 on a proposed 0–1 scale mean brief, otherwise two negative or frustrated labels mean gentle. One recent low or frustrated call means gentle for the next attempt only. Otherwise usual. No health or emergency use. No scores persisted. Encrypted label/date pairs expire after 30 days via scheduled cleanup. Never send labels to agents. Missing data has no effect.

## Offline verification

Run node scripts/test-caller-brief.mjs, node scripts/test-caller-brief-db.mjs, node scripts/test-checkin-memory.mjs, node scripts/test-checkin-quality.mjs, node scripts/test-public-checkin.mjs --db, node scripts/test-weekly-confirmation.mjs and node sites/vyva-demo/test-form.mjs. Use synthetic data and local PGlite only. No provider, production or Site publication steps.
