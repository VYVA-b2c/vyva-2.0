# Brain Coach content library release status

Verified against Development project `atrcywgzhbylcwxzgskt` on 10 December 2026.
This is the release ledger for the 18 registered Brain Coach activities. An
activity is not considered available merely because source content exists.

## Touch

| Activity | Category | State | Runtime supply |
| --- | --- | --- | ---: |
| Faces and Names | Memory | released | 1,200 |
| Remember Later | Memory | released | 400 |
| Dual Task | Focus | released | 1,200 |
| Listen Closely | Focus | released | 400 |
| Number Trails | Focus | released | 1,200 |
| Category Sort | Thinking | released | 1,200 |
| Breath Garden | Curiosity & Wellbeing | released procedural activity | no item rows by design |

## Voice

| Activity | Category | State | Supply or blocker |
| --- | --- | --- | --- |
| Reverse Digits | Memory | released | 1,000 servable items, five locales |
| Immediate Story Recall | Memory | released with known reconciliation debt | 520 current servable items; 208 active superseded pointers have no levelled replacement and remain a deliberate content decision |
| Word Position | Memory | released | 30 English items |
| Target Counting | Focus | released | 30 English items |
| Opposites | Thinking | released | 18 English items |
| Instruction Following | Focus | staged inactive by 0137 | 12 English editorial candidates; human release review still required |
| Odd One Out | Thinking | staged inactive by 0137 | 15 English editorial candidates; human release review still required |
| Spoken Riddles | Thinking | English release in 0138; translations remain blocked | 232 reviewed English items; 232 items in each translated locale remain unconfirmed |
| Curious Minds | Curiosity & Wellbeing | blocked on delivery/scoring contract and review state | 91 items in each of five locales; none promoted |
| Number Sequences | Thinking | empty placeholder | no source content |
| Remaining-Item Arithmetic | Thinking | empty placeholder | no source content |

## Initial-library finish line

The initial English library is complete when all of the following hold:

1. Migrations 0136 and 0137 are applied and verified.
2. The 12 Instruction Following and 15 Odd One Out candidates receive human
   review, then are activated in a named pilot program rather than globally.
3. Each of the seven Touch activities and seven usable English Voice
   activities completes one synthetic session through the real session API.
4. The caregiver and admin reports show combined participation while keeping
   Touch and Voice performance separate.
5. `npm run check:bc-drift` remains at or below its reviewed baseline.

Curious Minds, Number Sequences and Remaining-Item Arithmetic are explicitly
outside that initial finish line. They stay visible in this ledger rather than
being presented as available. Spoken Riddles joins the English library through
0138; its translated sets remain blocked until their difficulty review is
recorded.
