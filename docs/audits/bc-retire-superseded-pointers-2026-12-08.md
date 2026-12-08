# Retiring 162 superseded Brain Coach content pointers — pre-change audit

Date: 8 December 2026
Database: `vyva-b2c-v2` (`atrcywgzhbylcwxzgskt`), the single B2C database
Migration: `0132_bc_retire_superseded_pointers.sql`
Scope: deactivate 162 runtime pointer rows in `public.bc_content_items`. Nothing
is promoted, registered, activated or deleted. No editorial content and no
session history is touched.

This document is the evidence for review. It contains ids, activities,
languages, levels and versions only — no prompts and no answer keys, because
the repository is public.

---

## 1. State at the time of the audit

| | |
|---|---|
| Branch | `chore/bc-retire-superseded-pointers`, off `main` |
| `main` HEAD | `8916029f` (merge of #1364) |
| Working tree | clean before the change |
| Latest applied migration | `0131_bc_content_drift_dangling_pointers` (`20261208081134`) |

`#1365` (member-facing category labels) was open and unmerged at this point, so
this branch does not contain it. Unrelated open PRs were not touched.

## 2. Drift totals reproduced independently

Recomputed from the base tables with predicates written fresh, then compared
against `bc_content_drift_summary`. Both agree exactly, so the view is not
flattering itself:

| Finding | Recomputed from base tables | From the views |
|---|---|---|
| `superseded_with_replacement` | 162 | 162 |
| `superseded_no_replacement` | 208 | 208 |
| `alignment_gap` | 370 | 370 |
| `scorer_contract_mismatch` | 78 | 78 |
| `missing_editorial_source` | 0 | 0 |

The established 162/208 split holds. No discrepancy, so the change proceeds.

## 3. Qualification — every condition, counted

Starting population: the 162 pointers whose editorial row has no
`engine_level` and whose `content_hash` exists on a levelled editorial row.

| Condition | Rows excluded |
|---|---|
| Replacement does not match level **and** scorer contract | 0 |
| Pointer language not aligned with editorial locale | 0 |
| Pointer has been served by a session (`bc_session_steps.content_item_id`) | 0 |
| Pointer belongs to the controlled voice pilot (`reviewed_by = 'controlled-voice-pilot-2026-12-05'`) | 0 |
| Pointer pinned by a program slot (`bc_programs.slots[].contentItemIds`) | 0 |
| Pointer planned in a session (`bc_sessions.metadata.voice_content_ids`) | 0 |
| **Qualifying** | **162** |

Exactly 162 qualify. All 208 content-loss cases are excluded by construction:
they sit in the other branch of the view, where no levelled copy of the
`content_hash` exists anywhere, and the migration's predicate requires such a
copy.

### 3a. Those exclusion predicates are not vacuous

A funnel where every exclusion is zero is indistinguishable from a funnel whose
predicates never fire. Each was therefore applied to the whole active-pointer
population (1,968 rows) to show it can exclude something:

| Predicate | Fires on, across all active pointers |
|---|---|
| Pinned by a program slot | 20 rows (20 distinct ids pinned across 6 slots) |
| Planned in a session | 41 rows (41 distinct ids) |
| Served by a session | 41 rows (51 distinct served ids in total) |
| Controlled voice pilot | 4 rows |
| Language unaligned | 0 rows — genuinely vacuous in this data, stated rather than hidden |

So four of the five predicates demonstrably exclude rows; they simply do not
intersect the 162. The language predicate is kept because it is cheap and
guards a real column, but it currently proves nothing.

## 4. The replacement is reachable, not merely present

The condition that actually matters. A levelled editorial row existing is not
the same as that content being servable: the pointer row in
`public.bc_content_items` has to exist, be active, and satisfy the voice
reader's own join (`engine_level = level`).

| | |
|---|---|
| Of the 162, replacement has a live servable pointer | **162** |
| Of the 162, replacement **not** reachable | **0** |

Checked with the voice reader's own predicate, not a looser one. No row loses
its last serving path.

## 5. Breakdown of the 162

All are `immediate_story_recall`.

| Language | L1 | L2 | L3 | L4 | L5 | Total |
|---|---|---|---|---|---|---|
| de | 2 | 30 | 2 | 2 | 2 | 38 |
| es | 2 | 30 | 2 | 2 | 2 | 38 |
| fr | 2 | 30 | 2 | 2 | 2 | 38 |
| pt | 2 | 30 | 2 | 2 | 2 | 38 |
| en | 4 | — | 1 | 5 | — | 10 |
| **Total** | | | | | | **162** |

By editorial version: `2026-12-04.3` carries 152 of them — the version where
story recall switched from the retired `distinct_details` design to
`role_responses` v3 — plus 3 in `2026-12-04.4` and 7 in
`2026-12-04.5-uk-story`.

Several superseded pointers share one survivor, which is expected from five
cumulative loads: three en level-1 rows all map to replacement pointer
`33a3db12-29e2-4e76-87c0-046d7651e4fd`, and two pairs at en level 4 likewise.
So the 162 collapse onto 158 distinct replacements; none is left unmatched.

**The two sets are disjoint.** 162 distinct pointers are retired, 158 distinct
pointers are their replacements, and the intersection is empty — no row being
retired is itself the survivor for another row. That is what makes retiring all
162 in one statement safe rather than order-dependent: there is no sequence in
which retiring one row orphans another.

## 6. Expected effect on the drift report

| Finding | Before | After | Why |
|---|---|---|---|
| `superseded_with_replacement` | 162 | 0 | the retired rows leave the active set |
| `alignment_gap` | 370 | 208 | the same 162 were also counted here |
| `superseded_no_replacement` | 208 | 208 | untouched, deliberately |
| `scorer_contract_mismatch` | 78 | 78 | `word_order`, `target_count`, `opposites` — unaffected |
| `active_activity_no_content` | 1 | 1 | `breath_garden`, procedural |
| `missing_editorial_source` | 0 | 0 | must stay 0; any appearance is a regression |
| **Total** | **819** | **495** | |

Servable voice rows are expected to be **unchanged at 1,598**, because every
retired pointer was already refused by the voice reader (null editorial level
cannot satisfy `engine_level = level`). Active pointer rows drop 1,968 → 1,806.

The baseline is lowered only for findings genuinely removed. The checker is not
weakened and no remaining finding is hidden.

## 6a. Verification after applying — measured, not predicted

Applied to `vyva-b2c-v2`. Every number below was read back from the database.

| Check | Result |
|---|---|
| Rows retired (stamped `retired_by = 0132…`) | 162 |
| Stamped but still active | 0 |
| Active pointer rows | 1,968 → **1,806** (exactly −162) |
| **Servable voice rows** | 1,598 → **1,598, unchanged** |
| Controlled voice pilot, active items | **4**, unchanged |
| Session steps with content / still resolvable | 99 / **99** — history fully readable |
| Drift total | 819 → **495** |
| Newly introduced findings | **0** |

Drift report after the change, matching the prediction in §6 exactly:

```
active_activity_no_content = 1
alignment_gap              = 208
scorer_contract_mismatch   = 78
superseded_no_replacement  = 208
superseded_with_replacement — gone
missing_editorial_source   — still absent (0)
```

### The three guards, each broken on purpose first

Per the repository rule that a guard is not verified until it has failed on
purpose. All three were exercised against the live database and every change
was undone.

| Guard | Test | Result |
|---|---|---|
| Idempotency | re-ran the migration body with 162 already stamped | took the already-applied branch; 162 stamped and 1,806 active, unchanged |
| Rollback | ran the documented rollback for real | **exact round trip** — 0 stamps, 1,968 active, drift back to 162/370/208, servable still 1,598 |
| Precondition | deactivated one qualifying pointer so the count became 161, then ran the block | **refused to write**: `0132 precondition failed: expected exactly 162 qualifying pointers, found 161.` The deliberate break was undone: 0 residue, 1,806→1,968 restored |

The rollback was then reversed and the migration re-applied, leaving the
database in the state tabulated above. So the round trip has been travelled in
both directions, not merely described.

### What could not be verified here

`npm run check:bc-drift` was **not** run, because this agent shell has no
`DATABASE_URL` and the script refuses to pass without a database rather than
reporting a vacuous success. The baseline was instead compared by hand against
the live views, which agree. Run the script from a shell with `.env` set to
confirm it reports no new drift against the lowered baseline.

Brain Coach server tests were run locally with the server project enabled (8
files, 127 tests, all passing) because CI does not run them — see §8.

## 7. Full mapping

`language,level,content_version,old_pointer,old_editorial,replacement_editorial,replacement_pointer`

See `bc-retire-superseded-pointers-2026-12-08.csv` beside this file.

## 8. What remains unresolved after this change

- **The 208 pointers with no levelled replacement.** Untouched. Retiring them
  removes content that exists nowhere else with a level; that is a content
  decision, not a cleanup.
- **Three stale `scoring_type` declarations** (`word_order`, `target_count`,
  `opposites`). Reported by the view, not fixed. They originate in
  `0126_brain_coach_voice_activities_registered.sql`.
- **`instruction_follow` and `odd_one_out`** remain unregistered, so their 27
  servable items stay unreachable. Explicitly out of scope here.
- **232 of 235 server tests do not run in CI** (`vitest.config.ts` builds the
  `server` project only when `DATABASE_URL` is set), so the Brain Coach server
  tests covering this area were run locally rather than by the pipeline.
- The drift ratchet cannot run in CI for the same reason and stays an on-demand
  check.
