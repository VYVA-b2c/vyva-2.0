# WhatsApp check-ins for the console

The console (`B2B-Vyva/OS-final`) decides who gets a check-in. This relay holds the WhatsApp numbers and keys, sends directly through Meta, and passes answers back. The request format is in `docs/architecture/whatsapp-check-ins.md` in that repository. Change both sides together.

Sending is off until `VYVA_CHECKIN_WHATSAPP_ENABLED=1`. Switching it off stops check-ins and automatic replies. Presses, answers and delivery updates for messages already sent still reach the console.

## Rules

- **Number:** the requested country in `BC_WHATSAPP_MARKETS`, then the approved exception (`transitionalMarket`). With neither, nothing is sent. Replies use the number stored with the original check-in, even if its country has since moved.
- **Template:** must be approved, in the Utility category, take one name, and have the button only when it was asked for.
- **Once only:** each check-in is claimed in `communications_log` before Meta is contacted. If Meta's answer is lost, it stays `pending` and is not sent again. A refusal is recorded as `failed` and is not repeated either.
- **STOP:** saved before the console is told, so no automatic reply follows. `STOP WELLNESS`, `STOP BRAIN` and `STOP MED` end only that programme, also when sent as an answer to a check-in.
- **Stored:** a keyed hash of the phone number, never the name or the message text.

## Answers

An answer that quotes a check-in, or our automatic reply to it, belongs to that check-in. An answer without a quote belongs to it only when the check-in is the last message that number sent the person, within 24 hours. Anything else stays in the existing inbox.

If the console cannot be reached, the webhook answers 503 and Meta delivers the event again. Each number's Meta app must send `messages` events to `/api/webhooks/meta/brain-coach` (or `/api/webhooks/meta/vyva-health` for the original VYVA Health number).

## Settings

| Setting | Purpose |
| --- | --- |
| `VYVA_CHECKIN_WHATSAPP_ENABLED` | `1` allows sending |
| `VYVA_HEALTH_SCHEDULED_CALL_FORWARD_ENABLED` | Already used by Brain Coach; the relay needs `1` |
| `BC_LIVE_RELAY_SECRET` | Shared with the console, at least 48 characters |
| `BC_WHATSAPP_SENDERS`, `BC_WHATSAPP_MARKETS` | Numbers, and the number for each country |
