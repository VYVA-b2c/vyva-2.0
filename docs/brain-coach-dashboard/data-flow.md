# Brain Coach voice dashboard: data flow

```
runner / rehearsal functions / voice client
   writes bc_sessions, bc_session_steps, bc_step_details
        │  (DB triggers, migration 0125, cover every writer)
        ▼
bc_session_events  ← unique event_key (dedupe) ← POST member event route (whitelisted stages only)
        │
        ▼
server/lib/brainCoach/dashboard/{repository,service}.ts   (aggregation on the server, scope-filtered)
        │
        ▼
/api/admin/brain-coach-dashboard/{live,overview,inventory,sessions/:id,snapshots}   (authMiddleware + requireAdminUser)
        │
        ▼
useLiveFeed (poll 10 s, backoff, stops after 8 failures, pauses when tab hidden)  →  /admin/brain-coach
```

- **No realtime channel exists.** RLS has zero policies by design, so clients cannot subscribe to tables. Each poll returns a full server-computed state, so reconnect reconciliation is the next successful response. Older responses (by `generatedAt`) are ignored.
- **Corrections:** `bc_resolve_step_detail` is idempotent via `resolution_id`. A resolved response updates the attempt, charts and totals exactly once.
- **Privacy:** answer keys, raw audio and transcripts never leave the server. Session labels are pseudonymous (`S-XXXX`, HMAC with a server secret).
- **Sharing:**
  - *Copy live view link* only copies the filter URL. The recipient sees data under their own permissions.
  - *Share snapshot* stores an aggregate-only payload (14 days default, 30 max, revocable, signed-in only). A query string on a snapshot GET returns 400.
  - External sharing is not enabled.


## Versioned member assignments

The B2C configuration UI produces the shared, versioned Brain Coach assignment
intent. `POST /api/brain-coach/assignments/preview` compiles that intent only
against active, released content at an exact activity, level, language and
content version. Green is ready, Amber requires an explicit acknowledgement,
and Red cannot replace the member's current plan. Touch eligibility is limited
to activities the current screen runner can render. Voice eligibility remains
limited to the controlled Reverse Digits and Immediate Story Recall pilot; the
prototype bank is not globally exposed.

Activation creates an immutable `bc_programs` row with explicit Touch and/or
Voice slots and one fresh `bc_member_programs` enrollment in one transaction. It
uses the existing tables—no assignment table is added. Only after the new
program row exists are previous Brain Coach enrollments closed, so a failed
activation leaves the live plan unchanged. An in-progress session remains
pinned to its original program key. Rollback creates fresh enrollments for an
older immutable program and is refused if any of its exact released slots is no
longer eligible.

For an Either assignment, one enrolled program holds separate Touch and Voice
slots, and both launch choices resolve to that same program key. The member
chooses the mode when starting each session. The normal runner filters the
program to Touch slots, while VYVA's own Brain Coach voice runner filters it to
Voice slots and still requires the server-side pilot allowlist. Contact
channels remain separate from practice mode. B2C exposes separate Touch and
Voice challenge controls, so each mode's slots carry their own exact starting
level. The shared time budget is stored once; the selected mode's compiled slot
count is copied into the session as its activity cap.

Voice assignment inventory also requires
`VYVA_BRAIN_COACH_VOICE_PILOT_CONTENT_IDS`. The configured UUIDs are checked
through the normal release, scorer, activity, level, version and language
gates, then copied into immutable Voice slots as `contentItemIds`. If the
allowlist is absent or malformed, Voice assignment activation fails closed.
This prevents later releases in the wider active bank from silently widening
the controlled pilot.


## Member voice practice session API

Voice practice is an opt-in tool-driven branch of the existing session API;
screen programs continue using the screen runner. Start with
POST /api/brain-coach/sessions and mode voice, program_key (an active
enrolled program containing Voice slots), device_type
(ios/android/web/phone/other), and a stable client_result_id. Only explicit
Voice slots from that program are selected; Touch slots are ignored.
A released question must be linked from an active bc_content_items row via
payload.editorial_item_id, with matching activity, level, version and language;
its bc_activities row must also be active and voice-capable. The editorial
prototype bank itself has no is_active flag. No inactive prototypes are served.
An activity slot may also carry `contentItemIds`. When present, the voice
session is restricted to that explicit released set; malformed, duplicate or
ineligible pins fail closed. The controlled Development rehearsal uses ten
reviewed pins for each of its two slots, so the global released bank can remain
unchanged while the pilot tests meaningful variety.

For the returned step, POST /sessions/:id/steps/:index with a body holding only
the member's raw response in `raw_response`: a digit string, a short phrase, an
integer count, or null to skip. For story questions the response is an object
keyed by the role ids the step returned, each holding a short reply or null.
POST the same raw_response to /sessions/:id/steps/:index/details. The first
request stages only server-derived detail outcomes; the second rechecks them,
writes details atomically, refreshes the score and returns next_step. Neither
raw answers nor transcripts/audio are stored in session raw_response. The
database's existing editorial scorer is authoritative. Unknown results become
pending_review; null answers are skipped. The step/details retry is first
committed outcome wins. No client points, max_points, or status accepted.
The returned prompt/question ids are the only editorial content shown;
answer keys are never returned.

Send the five member stages to /sessions/:id/events, using a distinct
8–64-character URL-safe client_event_id for each event and the same payload
for retries. Session row locking and the unique event key prevent duplicate
writes, including replay after completion. Finish /complete after all details
are recorded, or /abandon on stop, page exit, five minutes of inactivity, or
60 seconds disconnected (unload delivery is best effort).

Brain Coach no longer depends on provider-console client tools. VYVA's own
`src/voice/brainCoach/runner.ts` controls the sequence: it starts the session,
speaks only server-returned lines, listens for one bounded answer, shapes that
answer into the activity's raw contract, submits step then details, and repeats
until complete. An unclear answer is requested once more; a second failure emits
`transcription_failed` and submits null. Connection changes emit disconnected
and reconnected, while stop/page exit abandons the session. The provider adapter
is transport only and cannot choose questions or score answers. The existing
legacy Number Memory bridge and all other voice agents are unchanged. The new
path requires released questions and an active voice enrollment; no editorial
prototypes or programs are activated by this change.

Development proof: run `npx tsx scripts/bc-smoke-voice-dashboard.ts` with NODE_ENV=development and the existing DEV_DATABASE_URL secret. The script refuses any project other than the documented Development reference, starts actual Express routes on localhost, and uses a rolled-back synthetic release and caregiver membership. It checks server scoring, duplicate delivery, terminal routes, and the caregiver voice-practice GET. The branch-specific workflow runs this proof after the fake-pool tests.
The workflow opts into Supabase transaction-pool mode so preview deployments
cannot consume all session-mode client slots while the proof is running; this
setting is scoped to the Development proof and does not alter production.


## Development Studio connector

The controlled voice pilot uses VYVA's own Studio Realtime agent. It does not
use a provider-console agent or provider-defined session tools. The B2C preview
is the only caller: `POST /api/brain-coach/voice-offer` forwards an SDP offer to
the branch-scoped Preview value of `VYVA_STUDIO_PRODUCT_COACH_URL`, authenticated
with `VYVA_STUDIO_B2C_TOKEN`. The Studio endpoint contract is
`POST /api/vyva-product-coach` with `intent: "voice"`, the SDP offer, and the
resolved immutable Brain Coach `program_key`; it returns an SDP answer. The
obsolete `/api/agent-studio/realtime` path is not a valid connector target.

The endpoint and token must remain Preview-scoped and the server also rejects
Studio forwarding outside a Vercel Preview environment. Do not copy these
values to Production or B2B. If the Studio endpoint is itself a protected
preview, the configured URL may include its temporary `_vercel_share` value;
the B2C server exchanges that value for the preview cookie and removes it from
the upstream POST.

Studio supplies speech transport only. The B2C server resolves the member's
active versioned assignment, serves only its explicitly pinned Voice content,
and performs all scoring. The browser sends raw structured answers through the
existing session API and never sends audio, transcripts, points, answer keys,
or fabricated scores. Live verification is restricted to the synthetic pilot
member in the Development Supabase project `atrcywgzhbylcwxzgskt`.
