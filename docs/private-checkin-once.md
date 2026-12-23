# A single check-in from the original VYVA wizard

Use the main wizard root with a fresh #checkin-once=<invitation> fragment. The fragment is stripped immediately. The public path and legacy paused #checkin= flow do not request delivery. Only the next selected Paris occurrence is eligible. No other activity, retry, trusted contact or recurring delivery is enabled.

Use one private recipient only. Set PRIVATE_CHECKIN_PHONE for that recipient in E.164, PRIVATE_CHECKIN_MARKET to the matching ISO country, PRIVATE_CHECKIN_INVITE_HASH to the SHA-256 of a new random 64-character lowercase hex invitation and PRIVATE_CHECKIN_EXPIRES to a UTC timestamp within seven days. The production-only PRIVATE_CHECKIN_ENABLED and PRIVATE_CHECKIN_VOICE_READY switches must both be 1. Never rotate credentials during an outstanding appointment. Never reset a claimed row or reuse a previous invitation.

The Spanish route requires the verified 4176 sender. France is off unless separately authorized and verified with PRIVATE_CHECKIN_FR_ENABLED, PRIVATE_CHECKIN_FR_ACCOUNT_ID and PRIVATE_CHECKIN_FR_PHONE_ID. Do not enable France in this release. Pin PRIVATE_CHECKIN_TRUNK_HASH to the SHA-256 of the approved dedicated outbound address, pipe separator and login. Keep protected telephony assignments unchanged.

Verify the market registry, opt-outs, quiet hours, approved utility translation and both buttons, signed Meta callback, Core language override and ElevenLabs conversation read access before use. Verify CRON_SECRET and the minute job. Check readiness with the invitation and selected language. Only send after the person checks consent. An accepted dispatch is never retried. The callback correlates the signed event to the appointment, Core agent, line, recipient and conversation. For up to 30 minutes the minute job checks only the exact dispatched conversation if a signed event has not arrived. It never redials. Investigate missing receipts read-only.

Run node scripts/test-private-appointment.mjs and repeat with --db using @electric-sql/pglite in an isolated environment. No live credentials are needed.
