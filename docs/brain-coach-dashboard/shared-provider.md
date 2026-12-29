# Shared Brain Coach provider v1

The console remains authoritative for assignment, tenancy, consent and practice history. The provider is a stateless content and scoring service. It never uses a consumer session, enrolment or profile. Access is disabled by default.

## Deployment

- Use separate secrets per environment. Configure BRAIN_COACH_ENGINE_SECRET with at least 32 cryptographically random bytes encoded as hex on both servers. Never expose it in the client. Leave BRAIN_COACH_ENGINE_ENABLED unset until the test deployment is ready.
- On the content server configure BRAIN_COACH_ENGINE_ACTIVITIES with a comma-separated allowlist of reviewed activity IDs. Start with word_recall and opposites in isolated QA. Build the client with VITE_BRAIN_COACH_CONSOLE_ORIGIN set to the exact HTTPS console origin without a trailing slash. Serve /shared-coach-frame from the same origin as the engine API. Check the embedding policies on both origins.
- On the console server configure BRAIN_COACH_ENGINE_ORIGIN as that exact HTTPS engine origin and BRAIN_COACH_ENGINE_WORKSPACES as a comma-separated list of approved workspace IDs. Existing practice, module, permission and Voice controls still apply. The service does not initiate calls or create a new notification channel.
- Enable BRAIN_COACH_ENGINE_ENABLED=true on both isolated servers. Verify all levels of each enabled selection. Use synthetic members only. Exercise Touch in the staff practice page. Replay a synthetic signed Voice callback through an isolated provider harness. Confirm score, version and consent revocation before expanding availability. Never use a real phone number for these checks.
- To disable new use remove the console workspace from the list. Drain active sessions before disabling the server or rotating a key because scoring needs the original active content version. A withdrawn version is rejected.

## Protocol

POST /api/shared-coach/v1 receives JSON with action check, prepare or score, a single mode (touch or voice), language and ordered slots. Each slot contains activity and level. Score additionally takes the pinned id, version and raw response. B2B signs the UTF-8 bytes of shared-coach/v1, timestamp and JSON.stringify(body) joined with line feeds, using HMAC-SHA256 hex in x-coach-signature. x-coach-time is Unix milliseconds with a 30-second clock tolerance. Requests are read-only. Idempotent result storage belongs to B2B.

Voice sends short transcript-matched answer values only. Touch sends the activity trace. These may contain sensitive information. Do not log request bodies. No account IDs, member identifiers, full transcripts or contact details are needed. Score responses carry correct and possible. Touch percentages use a denominator of 100. Voice uses confirmed points. Unconfirmed answers do not contribute a score. Exclude these records from baseline comparisons until calibrated.

Curious Minds is the participation-only exception. The provider permits
`check` and `prepare` for its reviewed prompt but refuses `score`. Care
Operations may use a transcript match transiently to confirm that the member
responded, but it must not send the reflection to this endpoint, persist it in
the practice result or create a performance line. The activity allowlist still
controls whether an environment can use it.

This interface covers the existing staff Touch practice flow and programme Voice adapter. The published-coach QA shortcut, independent consumer app sessions and standalone plans retain their separate contracts.
