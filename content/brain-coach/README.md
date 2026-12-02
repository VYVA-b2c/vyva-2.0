# Brain Coach — cognitive content index

Source-of-truth index for generated Brain Coach content: where each asset lives and how far along it is.

Generated content used to exist only as loose files outside the repository, which made it impossible to tell from GitHub what had been produced, what had reached the database, and what was actually being served to a member. This directory holds the source files; the table below records the state of every asset, including the ones that live in the database or elsewhere in the tree.

**Database figures below come from a read-only audit of Development (`vyva-b2c-v2`, `atrcywgzhbylcwxzgskt`) on 2026-12-02.** They are a snapshot, not a live view. Re-audit before relying on them.

---

## Status ladder

Each asset sits at exactly one rung. A rung implies every rung before it.

| Status | Means |
|---|---|
| `generated` | The content exists as a file. Nothing has been loaded into any database. |
| `loaded` | Rows are in the Development database, `is_active = false`. Not served to anyone. |
| `reviewed` | A human has reviewed the rows through the admin review surface and `reviewed_at` is stamped. |
| `active` | `is_active = true`. The activity serves this content to members on the legacy path. |
| `integrated` | Reshaped into `bc_content_items` and served through the Brain Coach engine (`bc_*`). |

Per the content pipeline rule, AI-generated content lands `is_active = FALSE` and requires human review before activation. `reviewed` is not a formality — it is the gate.

---

## Index

| Asset | Activity | Items | Language | Location | Status |
|---|---|---|---|---|---|
| `riddles.es.json` | Riddles (no activity key assigned yet) | **232** | es | `content/brain-coach/source/riddles.es.json` | `generated` |
| `spatial_navigator_seed.sql` | Spatial Navigator | **600** (200 per language) | de, en, es | `content/brain-coach/source/spatial_navigator_seed.sql` | `generated` |
| Curious Minds — Spanish | Curious Minds | **91** (50 hooks + 41 prompts) | es | DB: `curious_minds_hooks`, `curious_minds_prompts` | **`active`** |
| Curious Minds — German | Curious Minds | **91** (50 hooks + 41 prompts) | de | DB: `curious_minds_hooks`, `curious_minds_prompts` | `loaded` |
| Scent Memory | Scent Memory | **150** | en | `public/content/scent-memory.en.json` | `generated` |

Nothing in this index is `integrated`. No asset here has been reshaped into `bc_content_items`, so none of it is served through the engine.

---

## Per-asset notes

### `riddles.es.json` — 232 Spanish riddles

232 items across levels 1–5 (19 / 45 / 64 / 64 / 40) over 77 distinct topics. Each item carries `level`, `riddle`, `answer`, `accepted_answers`, `hint`, `topic`. There is no `language` field on the items; the language is the file.

**Not loaded, and there is no riddles table in the database at all.** The activity was parked behind the voice input path: a riddle needs spoken answer matching against `accepted_answers` to work as intended, and on a tap-only path it degrades into a multiple-choice question. Loading it needs a table and a migration first.

> **This file must not move into `public/`.** It contains the answer key (`answer`, `accepted_answers`). `public/` is Vite's public directory and is served verbatim at the site root, so anything placed there is fetchable by anyone — including the browser of the member being asked the riddle.

### `spatial_navigator_seed.sql` — 600 maps

One `INSERT` into `spatial_nav_maps` with 600 value rows: 20 unique maps per tier × 10 tiers × 3 languages, 200 rows per language. Routes are contiguous, non-repeating and avoid blocked cells.

**Not loaded. `spatial_nav_maps` has 0 rows.** Blocker: the seed is built for **10 tiers** while the engine's level tables use **5 levels**. The rows need reshaping to the 5-level scheme before they are loaded, which is why running this file as-is was not done.

> Same caution as the riddles: the rows carry `route_nodes`, which is the solution. Keep out of `public/`.

### Curious Minds — Spanish: `active`

50 hooks + 41 prompts, `is_active = true`, all 91 rows carry `reviewed_at`. Live to Spanish-speaking members.

### Curious Minds — German: `loaded`

50 hooks + 41 prompts are in Development, but **`is_active = false` on all 91 rows and `reviewed_at` is null on all 91**. German-speaking members get nothing from Curious Minds until these are reviewed and activated through `/admin/content-review`.

The content itself has been read and confirmed; what has not happened is the pass through the review surface that stamps `reviewed_at` and flips `is_active`.

One German hook is a **replacement rather than a translation**. The Spanish hook turned on the etymology of *cuchara* (from Latin *cochlear*), which does not carry over to *Löffel*; it was replaced with an original hook on the history of buttons and buttonholes. The German set is therefore not a row-for-row mirror of the Spanish one.

### Scent Memory — `generated`

150 items, English only, each with `scent_name`, `scent_description`, `guiding_question`, `category`, `language`, `source`.

Lives at `public/content/scent-memory.en.json`. **`scent_memory_prompts` has 0 rows** — nothing has been imported. No application code fetches the file either; `scripts/import-curious-minds-content.js` would insert these rows into `scent_memory_prompts`, but has not been run against Development.

Being in `public/` is harmless for this asset specifically: reminiscence prompts carry no answer key. It is not a precedent for content that does.

---

## What this index does not do

Adding these files changes nothing at runtime. No migration, no schema change, no application code reads them, and no database row was created, altered or activated in the course of recording them. Loading, reviewing or activating any of this content is separate work, gated on the blockers noted above.
