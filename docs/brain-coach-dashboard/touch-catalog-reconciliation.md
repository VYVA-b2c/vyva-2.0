# Brain Coach Touch catalogue reconciliation

Verified against `main` at `f9029cad` and shared project
`atrcywgzhbylcwxzgskt` on 13 December 2026 at 17:50 Europe/Madrid. This
document distinguishes three states that had previously
been collapsed into the phrase "Touch activity":

1. **Website catalogue active** — a member can reach a route from the Brain
   Coach website catalogue.
2. **Shared engine registered** — an activity has a row in
   `public.bc_activities` and can participate in engine assignment/content
   selection.
3. **Shared runner wired** — the program runner can render the exact content
   served by the engine and return an unscored trace for server-side scoring.

Those states are not interchangeable. The website catalogue currently has 16
active experiences. The shared engine has ten active Touch registrations and
the Touch runner wires nine of them. A wired activity still needs reviewed
active content and a program slot.

## Complete active website catalogue

| Website activity | Kind | Content source | Content / language coverage | Session persistence | Shared engine | Shared runner |
| --- | --- | --- | --- | --- | --- | --- |
| Remember Later | game | `public.remember_later_rounds` | 400 reviewed language-neutral rounds; controlled release is 20 (4/level) | dedicated table off engine; engine session on shared path | active | **wired**; exact event and timed instructions shown |
| Memory Match | game | shared engine controlled bank; website retains client fallback | 100 active pointers; 20 each in de/en/es/fr/pt | normalized index off engine; engine session on shared path | active; not area-slot eligible | **wired** |
| Connections (`association_memory`) | game | client `memoryGameRegistry` | 20 levels, 120 variants; de/en/es/fr/it/pt | normalized index, local fallback | absent | absent |
| Word Recall | game | shared engine controlled bank; website retains client fallback | 100 active pointers; 20 each in de/en/es/fr/pt | normalized index off engine; engine session on shared path | active; not area-slot eligible | **wired** |
| Story Recall | game | client `memoryGameRegistry` | 20 levels, 320 variants; de/en/es/fr/it/pt | normalized index, local fallback | absent | absent |
| Number Memory | game | client `memoryGameRegistry` | 30 levels, 360 variants; de/en/es/fr/it/pt | normalized index, local fallback | absent | absent |
| Spatial Navigator | game | `public.spatial_nav_maps`, with client fallback | 10 runtime tiers; **0 active database maps at verification time** | dedicated table + normalized index | absent | absent |
| Face–Name Match | game | shared engine bank | 200 reviewed canonical English exercises; controlled release is 20 (4/level) | dedicated table off engine; engine session on shared path | active | **wired** |
| Dual Task Walk | exercise | shared engine bank | 20 active English pointers; 1,180 reviewed surplus rows remain closed | dedicated table + normalized index off engine; engine session on shared path | active | **wired** |
| Rhythm Sequence | game | shared engine controlled bank; website retains client registry | 100 active pointers; 20 each in de/en/es/fr/pt | normalized index off engine; engine session on shared path | active as `sequence_memory`; not area-slot eligible | **wired** |
| Listen Closely | game | shared engine bank | 20 active language-neutral pointers; 380 reviewed surplus rows remain closed | dedicated table + normalized index off engine; engine session on shared path | active | **wired** |
| Number Trails | game | shared engine bank | 20 active English pointers; 1,180 reviewed surplus rows remain closed | dedicated table off engine; engine session on shared path | active | **wired** |
| Category Sort | game | shared engine bank | 20 active English pointers; 1,180 reviewed surplus rows remain closed | dedicated table + normalized index off engine; engine session on shared path | active | **wired** |
| Curious Minds | reflection | Voice editorial/shared bank plus dedicated Touch route | released in Voice; Touch route has its own content/session contract | dedicated table + normalized index | active as Voice | not a Touch engine activity |
| Breath Garden | exercise | procedural | no item rows by design | dedicated table + normalized index off engine | active | **not wired** |
| Scent Memory | reflection | `public.scent_memory_prompts`, with localized fallback | **0 active reviewed database prompts at verification time** | dedicated table + normalized index | absent | absent |

`routine_memory` also exists in the client registry, but its website catalogue
status is deliberately `hidden`; it is not part of the 16 active experiences.

At verification time the normalized session index held zero rows for all five
website experiences absent from `bc_activities`. This is a pre-launch inventory
finding, not evidence that their save paths do not work.

## The five website activities still omitted from the shared Touch engine

The omitted set is:

- `association_memory`
- `story_recall`
- `number_memory`
- `spatial_navigator`
- `scent_memory`

Do not register these as inactive placeholders merely to make the counts agree.
That would label already reachable website experiences "inactive" without
making them assignable or playable through the shared engine.

## Release order

1. **Canonical key resolved.** `sequence_memory` is the catalogue, runner and
   normalized-index key. The member-facing name remains Rhythm Sequence. This
   was aligned before any indexed sessions existed.
2. **First memory-engine batch complete.** Memory Match, Word Recall and
   Rhythm Sequence now use server-owned content, engine adapters and contract
   fixtures across de/en/es/fr/pt. They remain outside automatic area-slot
   filling. Connections, Story Recall and Number Memory still require that same
   conversion. Do not copy client-computed scores into the engine trace.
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

> 16 active website Brain Coach experiences; ten Touch activities registered
> in the shared engine; nine wired end to end through its Touch runner; five
> website experiences still outside the shared engine.
