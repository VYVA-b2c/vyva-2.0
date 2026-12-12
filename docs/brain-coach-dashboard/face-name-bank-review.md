# Faces & Names controlled release

Development review completed on 12 December 2026 for `face_name_match`.

## Bank decision

- Source bank: 1,200 active runtime rows from `import-2026-11-29`.
- Valid canonical English bank: 200 distinct exercises, 40 at each level.
- Controlled release: 20 exercises, four at each level.
- Closed: 1,000 localized copies, duplicate rows, and level-boundary failures.
- All four content items previously served by the engine remain canonical and
  active, including the item held by the one open historical session.

Level 4 contained rows with eight personas although its measured contract is
exactly seven. Those rows are not silently relabelled; they are closed. Level 5
contains repeated copies of otherwise valid eight-person exercises; one copy
per distinct payload is canonical.

## Runtime review

Every canonical exercise must:

- contain the exact level-bounded number of unique persona IDs;
- resolve every ID to an active `persona` asset;
- provide a non-empty English name and renderable avatar configuration;
- contain no ambiguous English name within one exercise; and
- use level parameters with supported recall modes and a 20–60 second study
  period.

The client sends only prompt names and chosen persona IDs. The server resolves
the name-to-persona mapping from the assets it served and calculates accuracy
over the full served denominator. Client accuracy, correct counts, and scores
are ignored.

## Existing assignments

Three pre-existing English assignments can already serve Faces & Names. They
are preserved unchanged and now draw from the reviewed English release. The
new `touch_faces_pilot_v1` enrollment is restricted to the approved synthetic
Development profile. No Production or B2B data is changed.
