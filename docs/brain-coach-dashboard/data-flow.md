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
