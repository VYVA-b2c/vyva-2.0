# Brain Coach Touch catalogue reconciliation

Verified against `main` and shared project `atrcywgzhbylcwxzgskt` on
11 December 2026. This document distinguishes three states that had previously
been collapsed into the phrase "Touch activity":

1. **Website catalogue active** — a member can reach a route from the Brain
   Coach website catalogue.
2. **Shared engine registered** — an activity has a row in
   `public.bc_activities` and can participate in engine assignment/content
   selection.
3. **Shared runner wired** — the program runner can render the exact content
   served by the engine and return an unscored trace for server-side scoring.

Those states are not interchangeable. The website catalogue currently has 16
active experiences, while the shared engine has seven Touch registrations and
the shared Touch runner wires only two of them.

## Complete active website catalogue

| Website activity | Kind | Content source | Content / language coverage | Session persistence | Shared engine | Shared runner |
| --- | --- | --- | --- | --- | --- | --- |
| Remember Later | game | `public.remember_later_rounds` | Engine bank; language-neutral | dedicated table + normalized index | active | blocked: intro does not explain every served intention/time target |
| Memory Match | game | client `memoryGameRegistry` | 40 levels, 480 variants; de/en/es/fr/it/pt | normalized index, local fallback | absent | absent |
| Connections (`association_memory`) | game | client `memoryGameRegistry` | 20 levels, 120 variants; de/en/es/fr/it/pt | normalized index, local fallback | absent | absent |
| Word Recall | game | client `memoryGameRegistry` | 20 levels, 200 variants; de/en/es/fr/it/pt | normalized index, local fallback | absent | absent |
| Story Recall | game | client `memoryGameRegistry` | 20 levels, 320 variants; de/en/es/fr/it/pt | normalized index, local fallback | absent | absent |
| Number Memory | game | client `memoryGameRegistry` | 30 levels, 360 variants; de/en/es/fr/it/pt | normalized index, local fallback | absent | absent |
| Spatial Navigator | game | `public.spatial_nav_maps`, with client fallback | 10 runtime tiers; **0 active database maps at verification time** | dedicated table + normalized index | absent | absent |
| Face–Name Match | game | shared engine bank | 1,200 active pointers | dedicated table off engine; engine session on shared path | active | **wired** |
| Dual Task Walk | exercise | shared engine bank | 1,200 active pointers | dedicated table + normalized index off engine | active | absent |
| Rhythm Sequence | game | client `sequence_memory` registry | 20 levels, 200 variants; de/en/es/fr/it/pt | normalized index as `sequence_memory` | absent | absent |
| Listen Closely | game | shared engine bank | 400 active pointers | dedicated table + normalized index off engine | active | absent |
| Number Trails | game | shared engine bank | 1,200 active pointers | dedicated table off engine; engine session on shared path | active | **wired** |
| Category Sort | game | shared engine bank | 1,200 active pointers | dedicated table + normalized index off engine | active | absent |
| Curious Minds | reflection | Voice editorial/shared bank plus dedicated Touch route | released in Voice; Touch route has its own content/session contract | dedicated table + normalized index | active as Voice | not a Touch engine activity |
| Breath Garden | exercise | procedural | no item rows by design | dedicated table + normalized index off engine | active | absent |
| Scent Memory | reflection | `public.scent_memory_prompts`, with localized fallback | **0 active reviewed database prompts at verification time** | dedicated table + normalized index | absent | absent |

`routine_memory` also exists in the client registry, but its website catalogue
status is deliberately `hidden`; it is not part of the 16 active experiences.

At verification time the normalized session index held zero rows for all eight
website experiences absent from `bc_activities`. This is a pre-launch inventory
finding, not evidence that their save paths do not work.

## The eight activities omitted from the shared Touch engine

The omitted set is:

- `memory_match`
- `association_memory`
- `word_recall`
- `story_recall`
- `number_memory`
- `sequence_memory` (member-facing name: Rhythm Sequence)
- `spatial_navigator`
- `scent_memory`

Do not register these as inactive placeholders merely to make the counts agree.
That would label already reachable website experiences "inactive" without
making them assignable or playable through the shared engine.

## Release order

1. **Canonical key resolved.** `sequence_memory` is the catalogue, runner and
   normalized-index key. The member-facing name remains Rhythm Sequence. This
   was aligned before any indexed sessions existed.
2. **Memory-engine batch.** Move answer-bearing content for Memory Match,
   Connections, Word Recall, Story Recall, Number Memory and Rhythm Sequence
   behind the server-owned content boundary. Add `bc_activities`, level rows,
   versioned content pointers, engine adapters and one contract fixture per
   activity. Do not copy client-computed scores into the engine trace.
3. **Spatial Navigator.** Seed reviewed maps into the database, remove release
   dependence on local fallback, then add its engine adapter and contract
   fixture.
4. **Scent Memory.** Seed reviewed prompts and register it as participation
   only. Responses remain private; reporting must never treat the reflection as
   accuracy performance.
5. **Activation gate.** Only activate an engine registration after content,
   levels, runner wiring, interruption/exit behaviour, normalized reporting
   and a synthetic Touch session all pass together.

Until those gates pass, the accurate product wording is:

> 16 active website Brain Coach experiences; seven Touch activities registered
> in the shared engine; two currently wired end to end through its Touch runner.
