# Remember Later controlled release review

Reviewed against Development project `atrcywgzhbylcwxzgskt` on 12 December
2026. This review is language-neutral and changes no Production or B2B data.

## Bank decision

- 400 content pointers and 400 source rounds exist.
- All 400 payloads are distinct and exactly source-linked by UUID.
- Every filler stream and every event/time intention satisfies the runtime and
  server-scorer contract.
- All 400 items receive one review stamp. Twenty are released: four at each
  of levels 1–5. The other 380 remain reviewed reserve, not rejected content.
- All four historically served content IDs are included in the active set.
- The two existing English Memory-area assignments are preserved unchanged.
- The new explicit pilot is assigned only to the approved synthetic member.

## Runtime correction

The previous runner block was valid: dual rounds exposed only the first
intention, and timed rounds did not state the target time. The engine path now:

1. displays every intention supplied in the served payload;
2. states exact timed targets (for example, `At about 43 seconds`);
3. always shows the current served instructions, regardless of a legacy
   tutorial flag;
4. reads and writes no `remember_later_*` legacy state/session table; and
5. posts only raw tap indices and intention-fire coordinates for server-side
   scoring.

The engine contract test fails if the component substitutes content, drops a
served intention, accesses a legacy table, or returns any score/verdict field.

## Release and rollback

Migration `0157_bc_release_remember_later_pilot.sql` is fail-closed against the
measured Development pre-state. It creates `touch_remember_later_pilot_v1`,
hands the synthetic member over from the completed Faces pilot, and leaves all
other assignments intact. The Development HTTP proof starts idempotently,
checks that answer flags are redacted from the client payload, submits raw
events, verifies server-owned scoring and completion, and rolls everything
back.
