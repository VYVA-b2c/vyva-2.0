# Check-in memory • review only

The Site change is an unpublished replacement for dist/public-checkin.js from vyva-demo version 39 (original SHA-256 ca6e9e40d16f27e8115ac309c3d5e49c78b073e23a1eb917971bc75060ae8bb9). Compare to current Site source before applying, preserve all other assets and update its cache version. No Site was published. The form reads a public boolean without credentials. A missing, slow or disabled capability leaves the original link available.

CHECKIN_MEMORY_ENABLED must be exactly true in B2C. Default off. Keep the existing shared project, worker and schedule encryption configuration. No new key, migration, model or outbound integration. No change to the care agent. The existing private one-time appointment has no memory consent and gets empty variables only when enabled.

The signed WhatsApp sender proves possession. An enabled B2C profile requires an exact number on the profile and matching active elder account. A missing or ambiguous match uses a private pseudonymous scope. A changed binding fails closed until fresh authorization. Existing shared profile memory must already be enabled. Check-in never changes global consent. Once submitted, a new form without the memory choice withdraws the grant. PAUSE MEMORY VYVA suspends check-in memory. FORGET VYVA withdraws without stopping calls. STOP VYVA stops calls and requests deletion. Resubmit with explicit consent to resume. Removal is asynchronous through the scheduler and shared worker. Keep both running until removals drain before disabling. Access stops on withdrawal. The normal shared dashboard can pause or remove facts.

The application stores encrypted form selections separately from shared memory. The WhatsApp activation message itself contains the selections, as explained on the form. Never include contact or sensitive details. The checksum binds all lines to the original number for consistency, not authentication. Only signed inbound events may reach receive(). Only the authenticated post-call route calls remember(). Scheduled reconciliation never extracts facts. Agent configuration is outside this PR. Treat all variables as data.

Vocabulary is intentionally finite. Unsupported free topics and unrecognized phrasing are omitted. No model or transcript storage. Notes point to a safe fact for 60 days and render only while it is still authorized and provider-confirmed. Calls with no safe material may have no note. A missing or very late webhook after a subsequent call cannot be safely attributed and is skipped. No claim of comprehensive voicemail detection. Confirm supported webhook signals and cadence before rollout.

Offline checks from repository root with Node 24 and the existing weekly test's optional PGlite dependency (@electric-sql/pglite 0.6.4 in a disposable test install):

    node scripts/test-public-checkin.mjs --db
    node scripts/test-checkin-memory.mjs
    node sites/vyva-demo/test-form.mjs

All use synthetic identities, local database and mocked boundaries. No network provider tests. The Site test uses a mock DOM and the actual parser. No live Mem0, phone, messaging, deployment or AI credits required.

## Integration with the parallel channel PR

Based on the merged #1560 scheduler. Its WhatsApp channel keeps the original message and callback path, including Utility templates, STOP and time validation. The memory adapter uses argument eight after the message sender. VYVA2 is limited to telephone schedules. Run the Site test with --combined to check the WhatsApp parser round trip too. Never publish this copy over a newer Site bundle.

The multilingual regression table runs in Vitest and independently via node scripts/test-checkin-quality.mjs. A topic exclusion overrides form topics, remembered interests and the last-call suggestion. The note can only reference a routine or an interest. No use of a model.

## Personal Advisor • review only

`advisor.js` adds the seventh activity, "Conseils personnalisés". It is a fixed-choice example in French: no search, price, legal rule, free text or network request. Chosen alone, it asks for no phone number or address. Voice is off (`advisorVoice=false`) because the live agent has no tool for it; see `advisor-agent-proposal.md`.

`index.html` and `mobile.css` were taken from the live Site on 24 December 2026, so its mobile layout is kept. The Site also loads files that are not in this folder (`wizard.js`, `contacts-public.js`, `phones.js`, `phonenumbers.js`, `address.js`, `mobile.js`, `eleven.js`, `demo-save-1c6d9ee0a4ed.js`, images and fonts). Preserve them when publishing, and compare with the live Site first.

    node sites/vyva-demo/test-advisor.mjs
