# Brain Coach voice dashboard: metric dictionary

Source of truth: persisted engine outcomes (`bc_step_details`, `bc_sessions`, `bc_session_steps`). Implementation: `shared/brainCoachDashboard.ts`. All figures are shown as `n of d`, with the percentage secondary.

Per-detail outcomes: **confirmed**, **pending_review**, **skipped**, **technical_failure**. Partial credit is kept (points earned of points available).

| Metric | Numerator | Denominator / eligibility |
|---|---|---|
| Completed sessions | Sessions with `completed_at` in the period | Sessions started in the period (excludes sessions still live). Abandoned sessions stay in the denominator. |
| Independent correct responses | Confirmed details, first attempt, no hint, no assistance | Confirmed details only. Pending, skipped and technical failures are never in the denominator. Curious Minds is excluded (accuracy not applicable). |
| Independent points | Points confirmed on independent first attempts | Points available on those confirmed details. |
| Hint use | Confirmed or pending details where a hint was used | All details that reached an outcome other than technical failure. |
| Unresolved responses | `pending_review` details | All details recorded in the period. Not an error rate. |
| Skipped / technical failures | Counts | Shown as counts only, never as accuracy. |
| Participation by category | Sessions with at least one step in the category | Sessions started in the period. Categories: Memory, Focus, Logic, Growth. |
| Member trend | Independent first attempts, same activity, level, language and response mode | Needs enough comparable attempts, otherwise "Building baseline". Repeats and assisted attempts are separated. |

Live rules:
- A session is *live* only if its last event is under 15 minutes old (`STALE_AFTER_MS`). Older open sessions are shown as not live.
- *Listening* and *answering* appear only when the voice client reported them. Otherwise the state is "in progress".
- Group sizes below 5 are suppressed in snapshots (`MIN_GROUP_SIZE`).

What the dashboard does not do: no overall intelligence score, no diagnostic flag, no claim of decline. Attendance, outcomes and microphone reliability are separate measures.
