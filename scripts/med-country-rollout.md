# Med Manager country rollout

All switches are server-side Vercel production settings. Missing values and
values other than the literal string `true` leave the corresponding gate closed.
Redeploy after changes and verify the production alias before testing.

| Traffic | Global switch | Spain | France |
| --- | --- | --- | --- |
| Invitations, confirmations and reminders | MED_REMINDERS_ENABLED | MED_REMINDERS_ES_ENABLED | MED_REMINDERS_FR_ENABLED |
| Shared trial-ending and expired notices | VYVA_TRIAL_NOTICES_ENABLED | VYVA_TRIAL_NOTICES_ES_ENABLED | VYVA_TRIAL_NOTICES_FR_ENABLED |

For a Spain-only rollout, enable the reminders global switch and Spain switch
together. Keep both French switches off. Trial notices are a separate decision
because they cover all participating VYVA programmes. A notice sourced from
Med Manager needs both rows enabled in the same country. Never enable the
shared notices switches merely to send a reminder.

The verified WhatsApp account and the destination mobile prefix must agree.
Language and time zone never choose a sender. An inactive market keeps
subscriber configuration in local preview. STOP remains effective without
an acknowledgement message. Disabling delivery does not delete prior consent
or existing schedules. Check pending and active bookings before reactivation.

For rollback, disable the affected country switches and redeploy. Keep the
global reminders switch off before reverting to a release without country
checks. Do not disable shared WhatsApp credentials used by other programmes.
