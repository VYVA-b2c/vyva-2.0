# Scheduled Wellness — draft, disabled

No migration. Uses the existing communications_log table under vyva_b2c_wellness_weekly_v1. The pending form and active phone are encrypted using the existing schedule key. Active exercise choices and delivery metadata are visible to database operators with access to that table. Limit access and agree retention, erasure and consent wording before activation. The receiver discards Wellness app events before generic review ingestion. It saves no transcript, audio or health answer. The scheduled call always uses “No prior information.” There is no separate consent for importing personal history in this form.

## Activation dependencies

* Keep WELLNESS_SCHEDULE_ENABLED unset and wellnessScheduling false in sites/vyva-demo/wellness.js. The latter preserves the on-demand v52 experience. Use the other Site files as a coordinated update alongside the existing unchanged Site assets.
* Set ELEVENLABS_WELLNESS_SESSION_AGENT_ID to agent_8801mad47e4fed6sn8b1f57ekb76 and ELEVENLABS_WELLNESS_SESSION_BRANCH_ID to agtbrch_5201majgb0yjewqbep0s15he7v1z only during a separate rollout. Never repoint ELEVENLABS_WELLNESS_COACH_AGENT_ID. Check the existing registered line, isolated SIP trunk, approved market and recipient opt-outs. Shared Brain Coach preflight and per-day contact policy apply. Daily counts are schedule-local. Confirm the deployment policy and cross-service limits before launch.
* Once the receiver has been reviewed and deployed, configure signed post_call_transcription and call_initiation_failure for https://v2.vyva.life/api/webhooks/elevenlabs/post-call. The existing signature check runs first. Do not enable the shared webhook now. Verify both variable overrides and the exact callback payload with the agent owner. A normal "done" alone cannot establish consent to send a link. The proposed explicit field is data.analysis.data_collection_results.wellness_outcome.value with completed, refused, cancelled, safety, stopped or missed. Only completed releases the link after an answered call. Busy/no-answer use the shared missed-call allowlist. Ambiguous events fail closed. No client tools on phone calls. No garden player.
* Voice guidance duration is the scheduled budget supplied to the branch in seconds. Verify the provider enforces the end of the call before rollout. There is no independent hangup timer. Web video time is counted only during playback. The safety question is local and a positive answer ends the claimed session. Scheduled WhatsApp sessions have no automatic phone retry. Operators should reconcile uncertain provider receipts manually, never replay a claimed call blindly. Delivery is at most once, so a failed send after a claim can lose a notification.
* The app keeps its current agent and live branch. The client controls use actual video playback, with silent captioned video when narration is unavailable. No synchronised web conversation is started. Only after a separate rollout should the backend and then the original Site switch be enabled.

## Proposed Meta Utility templates for the France sender

The copy below is prepared for the France sender and has not been submitted to Meta. Create each row for en_GB, fr, es, de and pt_PT. Use a single URL variable in the button only. Reuse vyva_weekly_confirm_v1 with wellness-prefixed confirmation payloads for enrolment.

| Template | Buttons in order |
|---|---|
| vyva_wellness_touch_v1 | URL |
| vyva_wellness_voice_v1 | Quick reply |
| vyva_wellness_dual_v1 | Quick reply then URL |

URL https://v2.vyva.life/wellness/scheduled#{{1}}

| Meta locale | Video message | Voice message | Voice + video message | Quick reply | Website URL label |
|---|---|---|---|---|---|
| English (UK) `en_GB` | Your VYVA Wellness videos are ready. Tap “Open videos” to start at your own pace. | It’s time for your VYVA Wellness session. Tap “Call me now” to get a call with voice guidance. | It’s time for your VYVA Wellness session. Tap “Call me now” for voice guidance or “Open videos” to start at your own pace. | Call me now | Open videos |
| French `fr` | Votre séance bien-être VYVA est prête. Ouvrez les vidéos pour commencer à votre rythme. | C’est l’heure de votre séance bien-être VYVA. Touchez « Appelez-moi » pour recevoir un appel qui vous guidera. | C’est l’heure de votre séance bien-être VYVA. Touchez « Appelez-moi » pour être guidé par téléphone ou « Voir les vidéos » pour commencer à votre rythme. | Appelez-moi | Voir les vidéos |
| Spanish `es` | Los vídeos de tu sesión de bienestar VYVA están listos. Pulsa «Ver vídeos» para empezar a tu ritmo. | Es la hora de tu sesión de bienestar VYVA. Pulsa «Llámame ahora» para recibir una llamada que te guiará. | Es la hora de tu sesión de bienestar VYVA. Pulsa «Llámame ahora» para que te guiemos por teléfono o «Ver vídeos» para empezar a tu ritmo. | Llámame ahora | Ver vídeos |
| German `de` | Die Videos für Ihre VYVA-Wellness-Einheit sind bereit. Tippen Sie auf „Videos öffnen“, um in Ihrem eigenen Tempo zu beginnen. | Es ist Zeit für Ihre VYVA-Wellness-Einheit. Tippen Sie auf „Jetzt anrufen“, damit VYVA Sie anruft und durch die Einheit führt. | Es ist Zeit für Ihre VYVA-Wellness-Einheit. Tippen Sie auf „Jetzt anrufen“ für eine telefonische Anleitung oder auf „Videos öffnen“, um in Ihrem eigenen Tempo zu beginnen. | Jetzt anrufen | Videos öffnen |
| Portuguese (Portugal) `pt_PT` | Os vídeos da sua sessão de bem-estar VYVA estão prontos. Toque em «Ver vídeos» para começar ao seu ritmo. | Está na hora da sua sessão de bem-estar VYVA. Toque em «Ligue-me agora» para receber uma chamada de orientação. | Está na hora da sua sessão de bem-estar VYVA. Toque em «Ligue-me agora» para receber orientação por telefone ou em «Ver vídeos» para começar ao seu ritmo. | Ligue-me agora | Ver vídeos |

The messages contain no first names or activity names. The session page shows the scheduled activity names after the user opens a valid session link.

## Isolated checks

Use Node 24, project dependencies and a local development copy of @electric-sql/pglite. Run each command in its own process. Tests use synthetic recipients, a temporary in-memory database and mock transports.

- node scripts/brain-wizard.mjs
- node scripts/wellness-schedule.mjs --pglite
- node scripts/wellness-delivery.mjs
- node --import tsx scripts/wellness-controls.ts
