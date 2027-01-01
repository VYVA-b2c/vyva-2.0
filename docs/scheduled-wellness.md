# Scheduled Wellness

No migration. Uses the existing communications_log table under vyva_b2c_wellness_weekly_v1. The pending form and active phone are encrypted using the existing schedule key. Active exercise choices and delivery metadata are visible to database operators with access to that table. Limit access and agree retention, erasure and consent wording before activation. The receiver discards Wellness app events before generic review ingestion. It saves no transcript, audio or health answer. The scheduled call always uses “No prior information.” There is no separate consent for importing personal history in this form.

## Activation dependencies

* Production and the live demo currently have scheduling enabled. This server change requires no flag or Site changes.
* Set ELEVENLABS_WELLNESS_SESSION_AGENT_ID to agent_8801mad47e4fed6sn8b1f57ekb76 and ELEVENLABS_WELLNESS_SESSION_BRANCH_ID to agtbrch_5201majgb0yjewqbep0s15he7v1z only during a separate rollout. Never repoint ELEVENLABS_WELLNESS_COACH_AGENT_ID. Check the existing registered line, isolated SIP trunk, approved market and recipient opt-outs. Shared Brain Coach preflight and per-day contact policy apply. Daily counts are schedule-local. Confirm the deployment policy and cross-service limits before launch.
* Once the receiver has been reviewed and deployed, configure signed post_call_transcription and call_initiation_failure for https://v2.vyva.life/api/webhooks/elevenlabs/post-call. The existing signature check runs first. Do not enable the shared webhook now. Verify both variable overrides and the exact callback payload with the agent owner. A normal "done" alone cannot establish consent to send a link. The proposed explicit field is data.analysis.data_collection_results.wellness_outcome.value with completed, refused, cancelled, safety, stopped or missed. Only completed releases the link after an answered call. Busy/no-answer use the shared missed-call allowlist. Ambiguous events fail closed. No client tools on phone calls. No garden player.
* Voice guidance duration is the scheduled budget supplied to the branch in seconds. Verify the provider enforces the end of the call before rollout. There is no independent hangup timer. Web video time is counted only during playback. The safety question is local and a positive answer ends the claimed session. Scheduled WhatsApp sessions have no automatic phone retry. Operators should reconcile uncertain provider receipts manually, never replay a claimed call blindly. Delivery is at most once, so a failed send after a claim can lose a notification.
* The app keeps its current agent and live branch. The client controls use actual video playback, with silent captioned video when narration is unavailable. No synchronised web conversation is started. Only after a separate rollout should the backend and then the original Site switch be enabled.

## Approved Meta Utility templates for the France sender

The approved France variants use a single URL variable in the link button, separate from the two body variables. Spain keeps its existing button-only payload. Enrolment uses the shared weekly confirmation templates with Wellness-prefixed payloads.

| Template | Buttons in order |
|---|---|
| vyva_wellness_touch_v1 | URL |
| vyva_wellness_voice_v1 | Quick reply |
| vyva_wellness_dual_v1 | Quick reply then URL |

URL https://v2.vyva.life/wellness/scheduled#{{1}}

| Meta locale | Video message | Voice message | Voice + video message | Quick reply | Website URL label |
|---|---|---|---|---|---|
| English (UK) `en_GB` | VYVA Wellness. {{1}} Your session videos are ready. Activity: {{2}}. Tap “Open videos” to start at your own pace. | VYVA Wellness. {{1}} It’s time for your session. Activity: {{2}}. Tap “Call me now” for a guided call. | VYVA Wellness. {{1}} It’s time for your session. Activity: {{2}}. Tap “Call me now” for voice guidance or “Open videos” to start at your own pace. | Call me now | Open videos |
| French `fr` | VYVA Bien-être. {{1}} Votre séance vidéo est prête. Activité : {{2}}. Touchez « Voir les vidéos » pour commencer à votre rythme. | VYVA Bien-être. {{1}} C’est l’heure de votre séance. Activité : {{2}}. Touchez « Appelez-moi » pour recevoir un appel qui vous guidera. | VYVA Bien-être. {{1}} C’est l’heure de votre séance. Activité : {{2}}. Touchez « Appelez-moi » pour être guidé par téléphone ou « Voir les vidéos » pour commencer à votre rythme. | Appelez-moi | Voir les vidéos |
| Spanish `es` | VYVA Bienestar. {{1}} Los vídeos de tu sesión están listos. Actividad: {{2}}. Pulsa «Ver vídeos» para empezar a tu ritmo. | VYVA Bienestar. {{1}} Es la hora de tu sesión. Actividad: {{2}}. Pulsa «Llámame ahora» para recibir una llamada que te guiará. | VYVA Bienestar. {{1}} Es la hora de tu sesión. Actividad: {{2}}. Pulsa «Llámame ahora» para que te guiemos por teléfono o «Ver vídeos» para empezar a tu ritmo. | Llámame ahora | Ver vídeos |
| German `de` | VYVA Wellness. {{1}} Die Videos für Ihre Einheit sind bereit. Aktivität: {{2}}. Tippen Sie auf „Videos öffnen“, um in Ihrem eigenen Tempo zu beginnen. | VYVA Wellness. {{1}} Es ist Zeit für Ihre Einheit. Aktivität: {{2}}. Tippen Sie auf „Jetzt anrufen“, damit VYVA Sie anruft und durch die Einheit führt. | VYVA Wellness. {{1}} Es ist Zeit für Ihre Einheit. Aktivität: {{2}}. Tippen Sie auf „Jetzt anrufen“ für eine telefonische Anleitung oder auf „Videos öffnen“, um in Ihrem eigenen Tempo zu beginnen. | Jetzt anrufen | Videos öffnen |
| Portuguese (Portugal) `pt_PT` | VYVA Bem-estar. {{1}} Os vídeos da sua sessão estão prontos. Atividade: {{2}}. Toque em «Ver vídeos» para começar ao seu ritmo. | VYVA Bem-estar. {{1}} Está na hora da sua sessão. Atividade: {{2}}. Toque em «Ligue-me agora» para receber uma chamada de orientação. | VYVA Bem-estar. {{1}} Está na hora da sua sessão. Atividade: {{2}}. Toque em «Ligue-me agora» para receber orientação por telefone ou em «Ver vídeos» para começar ao seu ritmo. | Ligue-me agora | Ver vídeos |

`{{1}}` is the greeting, with the first name when available. Without a first name, the greeting is used on its own. `{{2}}` is the localized activity type for the exercises available in that delivery. A session covering multiple types uses the equivalent of “varied exercises”. Exact exercise names are shown after the user opens a valid session link.

These synthetic examples appear in the approved template previews.

| Locale | `{{1}}` greeting | `{{2}}` activity type |
|---|---|---|
| `en_GB` | Hello Jamie. | breathing |
| `fr` | Bonjour Camille. | respiration |
| `es` | Hola Lucía. | respiración |
| `de` | Hallo Kim. | Atemübungen |
| `pt_PT` | Olá Leonor. | respiração |

## Wellness trial calls

The provider cap stays within the trial limits. The call asks the agent to spend at most the lower of the planned guidance length and the provider cap minus 60 seconds. A cap below 120 seconds leaves too little time for guidance and closing, so the server skips the call before reserving voice time. This applies to scheduled calls and WhatsApp callbacks. The recipient receives no additional notice. A video link already delivered in a dual WhatsApp message can still be opened while valid.

## Isolated checks

Use Node 24, project dependencies and a local development copy of @electric-sql/pglite. Run each command in its own process. Tests use synthetic recipients, a temporary in-memory database and mock transports.

- node scripts/brain-wizard.mjs
- node scripts/wellness-schedule.mjs --pglite
- node scripts/wellness-delivery.mjs
- node --import tsx scripts/wellness-controls.ts
