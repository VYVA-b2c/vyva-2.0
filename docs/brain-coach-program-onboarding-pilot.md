# Brain Coach programme and onboarding pilot

**Status:** Cross-product audit and fixed-slot pilot plan  
**Snapshot reviewed:** B2C main `4701225d8735f2456c6fcc864d06cbcdea3c209c`; B2B main reviewed 1 Dec 2026  
**Scope:** Brain Coach activities and programs across B2C and B2B  
**Separate module:** Cognitive Compass assessment remains outside this model.

## Objective

Target architecture: use one versioned cognitive-program contract across B2C and B2B, while keeping each product's onboarding, operational workflows, APIs, storage, and reports separate.

That shared runtime does not exist today. The B2C pilot branch implements Memory & Focus v1.0.0. B2B's current cognitive practice path remains a separate engine, and its care programme remains the operational wrapper. B2B should adopt the same program ID/version only after an adapter can actually execute those slots and return compatible results.

## Shared program contract

A program version defines:

- `programId`, version, name, purpose, target session duration, and suggested cadence.
- Ordered slots. Each slot identifies an activity or selection rule, level/content constraints, supported interaction modes, and progression/scoring version.
- Activity-level supported modes. The runner may use only a mode the selected activity supports.
- Session results per slot: activity/version, actual mode, level, completion status, server-computed score/accuracy where applicable, and progression before/after.

A participant's mode choice is a preference. “Hybrid” means the runner may use different supported modes across slots in one program. Persist the actual mode used for each slot.

Keep interaction modality separate from communications channel:

| Product concept | B2C representation | B2B representation |
|---|---|---|
| Touch / visual interaction | `screen` | `touch` |
| Voice interaction | `voice` when implemented for that activity | `audio` where the practice activity supports it |
| Hybrid preference | Resolve per slot from supported modes; record actual mode | Resolve per slot from supported modes; record actual mode |
| Access or contact channel | PWA, telephone, etc. | Campaign channel and fallback channel |
| Report delivery | In-product display | Staff report channel and format |

Do not treat a report-delivery setting such as phone or WhatsApp as the activity's interaction mode.

## Target participant flows

### B2C

1. Capture cognitive-support and accessibility preferences.
2. Present available cognitive programs and explain duration/cadence.
3. Offer explicit enrollment in an available program version and capture schedule, pace, language, and program consent. For the current pilot, the only supported interaction is screen/touch; do not imply voice or hybrid are available.
4. Start a session. The runner executes the program's ordered slots and records the result.
5. Present a simple session recap. Keep practice results separate from Cognitive Compass assessment results.

### B2B

1. Staff select the cognitive program version inside the cognitive-engagement part of a care programme.
2. Staff assign it to a person and set schedule, contact channel, responsible team, and required consent.
3. The intended participant experience follows the same versioned activity slots as B2C, using only modes supported by each activity. The current B2B runtime does not yet do this.
4. Once the B2B adapter is in place, staff can review participation, completion, activity-level scores, and progression. Do not present practice trends as a diagnosis or a composite clinical score.

Cognitive diagnosis/profile data remains distinct from activity results. It must not be required to participate in a practice program.

## Current implementation mapping

### B2C

- `CognitiveSection` stores cognitive-support and interaction preferences. The pilot branch adds an optional, explicit enrollment checkbox for Memory & Focus; profile preferences remain separate from program enrollment.
- The engine has programs, slots, activity levels, content, enrollments, sessions, and per-slot results. The pilot branch pins program version `1.0.0` on enrollment and session records.
- The pilot branch changes `memory_and_focus` to two explicit ordered slots: Face-Name Match, then Number Trails. The first release is screen/touch only, with four sessions per week and a seven-minute target.
- The route can represent `screen` or `voice`, but this pilot's two activities require a screen. Voice and hybrid delivery are not enabled for this program.
- The runner branch includes adapters for both pilot activities. Remember Later stays out of the pilot until its member instructions state every target that is scored. Migrations `0125` and `0126` are additive and have not been applied.

### B2B

- The module is `cognitive_brain_coach`; its telecare reference programme is `memory_cognitive_engagement`. A care programme is the operational protocol; its campaign/assignment carries people, schedule, channels, response team, and person-specific settings. Its care-programme revision is separate from the cognitive program version: it does not identify which cognitive slots or activities a participant receives.
- Cognitive settings cover goal, themes, difficulty, assessment/reporting switches, trends, and a web-app flag. They do not identify or execute the B2C slot-based program version.
- The separate practice path reports participation and performance by Audio/Touch and activity, but it is feature-gated. It remains separate from Memory & Focus until a deliberate B2B adapter is implemented.
- The Home Care cognitive-engagement pack is draft and unapproved. It records session completion and enjoyment and says family-facing material must not present outputs as a cognitive score. Align this wording with staff-only score and progression reporting before approval.

## First pilot proposal

Keep the **slot model**. For the first usable Memory & Focus version, make each slot point to a specific reviewed activity instead of selecting randomly from a broad area. This simplifies session execution, scoring and B2B reporting while preserving slots for later activity choices and modes.

Recommended initial sequence:

1. Face-Name Match — memory slot.
2. Number Trails — focus slot.

Both use screen/touch in the first version. The B2C pilot branch wires Face-Name Match and Number Trails as the two ordered slots. Keep Remember Later out until its member instructions state every target that is scored. Add voice and hybrid only as each activity's interaction is implemented and reviewed.

This changes the current program's slot contents and count, but not the underlying slot-based design. The existing randomized Memory & Focus definition is not playable end to end today, so the first implementation should use this explicit two-slot sequence.

## Implementation order

1. B2C v1.0.0 is fixed to Face-Name Match followed by Number Trails; the branch adds the runner adapters, optional self-enrollment, and version persistence.
2. Review and merge the B2C pilot branch, then apply its additive migrations in the planned environment.
3. Design the B2B adapter that maps a person-specific cognitive-engagement assignment to a supported program version. Preserve campaign schedule, channel, consent, staff ownership, and care-programme protocol separately.
5. Align the B2B pack, staff report, and family-facing copy with the agreed result visibility.
6. Extend activities to voice/hybrid one activity at a time; update the supported-mode declaration only when the activity works in that mode.

## Acceptance criteria for the pilot

- A participant can enroll in the approved program version and complete every slot.
- The runner never selects an activity/mode combination that it cannot render.
- Each completed slot stores its activity, actual mode, completion, server-computed result, and progression.
- B2B can assign the same program version only after its runtime adapter is implemented, and staff can review participation and activity-level trends.
- Cognitive Compass assessment records and scoring remain untouched.
- Staff and participant copy describe practice results accurately and do not imply diagnosis.
