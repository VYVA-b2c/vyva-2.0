# VYVA health draft workflow verification — 6 December 2026

106 automated checks passed across five test files. Type checking and the server build passed.

## Scope and evidence

The new workflow tests run signed HTTP webhook requests through the actual inbound router and draft-storage service, using an isolated in-memory database adapter and snapshots of the saved admin templates. Network requests are forbidden by the test harness. No real contacts are messaged or created. This verifies application routing and persistence behavior; it is not a real customer WhatsApp round trip or a concurrent PostgreSQL stress test.

- All six module follow-ups in English, Spanish, French, German and Portuguese select the correct saved body, preserve accented first names and Team VYVA, and leave no unresolved parameters.
- Clear incoming language overrides the original submission language.
- Welcome options 1/2/3 select subscription/module information/other need in all five languages, only when prior outbound menu context exists.
- All six numbered module options route in all five languages when the prior module menu is verified.
- Replaying each of the 30 module events retains one draft without overwriting its content.
- B2B, family and unknown audiences go to human review; no individual B2C reply is assumed for them.
- Unclear replies, unsupported language, missing context, missing or duplicate bases and opt-outs remain in review.
- Events for other phone IDs create no drafts. Only marketing content assets may be written by the test adapter.
- Every generated copy has automationEnabled=false, deliveryEnabled=false and requiresHumanReview=true.
- Existing manual-send tests keep sending disabled by default and prevent fallback to another number's credentials.

## Fixes found during verification

Portuguese accented greetings now use Unicode letter boundaries. The shared French/German word “abonnement” no longer falsely establishes a reply's language. Natural-language opt-out phrases in all five languages are recognized.

## Subscription drafts

Five reusable admin drafts named `web_visit_subscription_b2c_[en|es|fr|de|pt]` use prices explicitly confirmed by the user on 6 December 2026:

| Plan | Monthly minutes | Monthly EUR price |
| --- | ---: | ---: |
| Essential | 60 | 24.99 |
| Plus | 150 | 44.99 |
| Premium | 300 | 79.99 |
| Custom | Tailored proposal | No fixed quote |

The CTA asks for the plan name or expected usage. No introductory discount, checkout URL, automatic purchase, billing change or Meta template submission was added. These are review drafts; existing legacy billing rows were left unchanged.

## Remaining live verification

The permanent token still requires another portfolio admin's approval. After connecting it, verify the dedicated account subscription and a real incoming message before claiming end-to-end WhatsApp operation. No outbound test is authorized by this verification task. ElevenLabs and other numbers are outside scope and unchanged.
