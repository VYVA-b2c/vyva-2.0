# Touch Focus content-bank review

Reviewed against Development project `atrcywgzhbylcwxzgskt` on 12 December 2026.

## Result

The three Touch Focus activities contain 2,800 stored rows but 1,000 distinct exercises:

| Activity | Stored rows | Distinct canonical exercises | Exact-copy rows |
| --- | ---: | ---: | ---: |
| Number Trails | 1,200 | 200 | 1,000 |
| Dual-Task Walk | 1,200 | 400 | 800 |
| Listen Closely | 400 | 400 | 0 |
| **Total** | **2,800** | **1,000** | **1,800** |

Number Trails and Dual-Task Walk are language-neutral payloads stored in English, German and Spanish copies. Number Trails level 5 also repeated each of its 20 distinct layouts within a language. These copies add no runtime variety and remain inactive.

## Review contract

All canonical exercises must satisfy the fields used by the server scorer:

- Number Trails: valid unique nodes, coordinates inside the board, level-appropriate node count and at least 0.18 normalized spacing between nodes.
- Dual-Task Walk: level-appropriate symbol count, a complete serial-sevens key and repeat indices that point to actual repeats.
- Listen Closely: a supported mode, target timings inside the level duration, named sounds and valid secondary targets for count-comparison items.

The measured progression rises across levels: trails add nodes and alternate numbers/letters; dual-task rounds add symbols, repeat targets and serial answers; listening rounds add targets, distractors and tighter response windows. This is an internal content progression, not a population norm.

## Runtime boundary

Review does not equal release. The active pilot remains 60 items: four distinct exercises per activity at each of five levels. All 1,800 exact copies and the remaining 940 reviewed canonical exercises stay inactive until a separate widening decision.
