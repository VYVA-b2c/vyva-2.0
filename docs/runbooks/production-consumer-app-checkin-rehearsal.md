# Production Consumer App check-in rehearsal

This opt-in exercises the real Consumer sign-in, server-authenticated bridge
read, in-app prompt and reply on `https://v2.vyva.life`. It sends no push,
email, SMS, WhatsApp or voice call and invokes no summary generation.

The operator must provision a **fresh** synthetic Consumer user/profile and
a matching fresh synthetic Care Operations workspace/person. Do not reuse or
edit an existing user's profile, consent, answers or saved summaries. The
Consumer user ID must begin `synthetic_app_` and its exact ID must appear in
the server-only `TELECARE_APP_CHECKIN_REHEARSAL_SUBJECTS` comma-separated allowlist.
An ordinary user ID is rejected even if mistakenly placed in that allowlist.

Production configuration on the Consumer server:

- `TELECARE_APP_CHECKIN_REHEARSAL=true`
- `TELECARE_APP_CHECKIN_REHEARSAL_SUBJECTS=<new synthetic_app_ subject>`
- `TELECARE_BRIDGE_URL=https://console.vyva.life` (other origins rejected)
- `TELECARE_BRIDGE_ACCOUNT_ID=<owning account of the new workspace>`
- `CONSUMER_BRIDGE_JWT_SECRET=<independent server-only secret, at least 32 characters>`

Use the same signing secret on the Care Operations server. Never share either
product's database credentials. Preserve all unrelated environment values.
The old non-production simulation contract remains unchanged.

Care Operations must also enforce its explicit App-only synthetic workspace
guard, matching demo person, no phone/email destination, verified self link,
current synthetic consent/grant, dedicated response team, no external
recipients, App-only campaign and disabled voice/AI/integrations/autonomous
dispatch. A subject allowlist alone grants no Care Operations data access.

Use the existing one-time access-link sign-in flow for the new Consumer user.
An operator-provisioned fixture link exercises passwordless sign-in; it does
not establish email ownership, password registration or real-person consent.
The fixture must have no real contact destination or paid plan. Set the link
to one use and a short expiry; do not print or save its token in reports.

Activate only the newly reviewed App-only campaign and run its scoped due work.
Open the Consumer Check-in screen (`/health/check-in`) and read the synthetic
qualification. Click **Reply to check-in** once. Verify the prompt disappears,
the UI confirms receipt, and Care Operations records `acknowledged` / `app` /
`consumer_app`, with the synthetic qualification. Receipt is not a clinical
decision, recovery or completed care.

Verify expired/paused/revoked access fails closed, pause the new campaign and
retain the new audit/work for inspection. Compare pre-existing records and
saved summary fingerprints in both databases. No provider delivery or clinical
approval is established by this rehearsal. Remove only the new test subject
from the allowlist when retiring the rehearsal; do not broaden it to real users.
