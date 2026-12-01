# Brain Coach programme and onboarding pilot

**Status:** Product and engineering proposal  
**Snapshot reviewed:** B2C main `4701225d8735f2456c6fcc864d06cbcdea3c209c`; B2B main reviewed 1 Dec 2026  
**Scope:** Brain Coach activities and programs across B2C and B2B  
**Separate module:** Cognitive Compass assessment remains outside this model.

## Objective

Use one versioned cognitive-program definition in both products. B2C enrolls the participant and runs the slots. B2B assigns that program within its broader care-programme workflow and reports participation and activity progression to staff.

The products may keep separate APIs and storage. They must agree on the program ID/version, slots, mode meaning, and outcome fields.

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
3. Enroll the participant in a program version and capture mode preference, schedule preference, pace, language, and program consent.
4. Start a session. The engine selects each slot; the runner uses a supported mode and records the result.
5. Present a simple session recap. Keep practice results separate from Cognitive Compass assessment results.

### B2B

1. Staff select the cognitive program version inside the cognitive-engagement part of a care programme.
2. Staff assign it to a person and set schedule, contact channel, responsible team, and required consent.
3. The participant follows the same activity slots as B2C, using a supported mode.
4. Staff review attendance, completion, activity-level scores, and progression over time. Do not present practice trends as a diagnosis or a composite clinical score.

Cognitive diagnosis/profile data remains distinct from activity results. It must not be required to participate in a practice program.

## Current implementation mapping

### B2C

- `CognitiveSection` stores `memory_difficulties`, `cognitive_diagnosis`, `session_length_mins`, `training_time`, `pace`, `variety`, and `communication_style`. It captures profile preferences, not program enrollment or an interaction-mode choice.
- The engine already has programs, slots, activity levels, content, enrollments, sessions, and per-slot results.
- `memory_and_focus` currently has two area-selected slots (memory, focus) and a fixed `face_name_match` slot; it is set to four sessions/week and seven minutes.
- The engine accepts `screen` or `voice`, but the seeded activities currently require a screen and are not voice-capable.
- The program runner currently wires `number_trails`. `remember_later` is intentionally held: some served content includes a prospective-memory target that the member-facing instruction does not state. Other slot activities do not yet have engine adapters. The runner itself warns that the programs open on unwired slots.

### B2B

- The module is `cognitive_brain_coach`; its telecare reference programme is `memory_cognitive_engagement`. A care programme is the operational protocol; its campaign/assignment carries people, schedule, channels, response team, and person-specific settings.
- Cognitive settings currently cover goal, themes, difficulty, assessment/reporting switches, trends, and a web-app flag. They do not identify the B2C slot-based program version.
- The separate practice path reports participation and performance by Audio/Touch and activity, but it is feature-gated.
- The Home Care cognitive-engagement pack is draft and unapproved. It records session completion and enjoyment and says family-facing material must not present outputs as a cognitive score. Align this wording with staff-only score and progression reporting before approval.

## First pilot proposal

Keep the **slot model**. For the first usable Memory & Focus version, make each slot point to a specific reviewed activity instead of selecting randomly from a broad area. This simplifies session execution, scoring and B2B reporting while preserving slots for later activity choices and modes.

Recommended initial sequence:

1. Face-Name Match — memory slot.
2. Number Trails — focus slot.

Both use screen/touch in the first version. Number Trails already has an engine adapter; Face-Name Match still needs one. Keep Remember Later out until its member instructions state every target that is scored. Add voice and hybrid to the program only as each activity's interaction is implemented and reviewed.

This changes the current program's slot contents and count, but not the underlying slot-based design. The existing randomized Memory & Focus definition is not playable end to end today, so the first implementation should use this explicit two-slot sequence.

## Implementation order

1. Confirm the pilot sequence and the minimum result fields staff should see.
2. Add engine integration for the approved activities and ensure the session can complete and persist every slot.
3. Connect B2C enrollment and profile preferences to the program runner. Only present currently supported modes.
4. Add a program ID/version reference to the B2B cognitive-engagement assignment. Preserve campaign schedule, channel, consent, and staff ownership separately.
5. Align the B2B pack, staff report, and family-facing copy with the agreed result visibility.
6. Extend activities to voice/hybrid one activity at a time; update the supported-mode declaration only when the activity works in that mode.

## Acceptance criteria for the pilot

- A participant can enroll in the approved program version and complete every slot.
- The runner never selects an activity/mode combination that it cannot render.
- Each completed slot stores its activity, actual mode, completion, server-computed result, and progression.
- B2B can assign the same program version to a person and staff can review participation and activity-level trends.
- Cognitive Compass assessment records and scoring remain untouched.
- Staff and participant copy describe practice results accurately and do not imply diagnosis.
