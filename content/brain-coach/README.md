# Brain Coach — cognitive content inventory

Inventory and status for generated Brain Coach content. **Inventory only: this file deliberately holds no content, and no answer-bearing content belongs anywhere in this repository.**

Generated content has accumulated across loose files and database tables with no single record of what exists, what reached the database, and what is actually served to a member. This file is that record.

**This repository is public.** Anything committed here is readable by anyone. Content with answers or scoring keys must stay in verified private storage. The riddles do not yet have a verified private canonical location; a copy remains retrievable through the retained head ref for closed PR #1326.

**Database figures come from a read-only audit of Development (`vyva-b2c-v2`) on 2026-12-02.** A snapshot, not a live view — re-audit before relying on it.

---

## Status ladder

Each asset sits at one rung. A rung implies every rung before it.

| Status | Means |
|---|---|
| `generated` | The content exists as a file. Nothing loaded into any database. |
| `loaded` | Rows are in Development, `is_active = false`. Served to nobody. |
| `reviewed` | A human reviewed the rows through the admin review surface; `reviewed_at` is stamped. |
| `active` | `is_active = true`. Served to members on the legacy path. |
| `integrated` | Reshaped into `bc_content_items` and served through the Brain Coach engine. |

AI-generated content lands `is_active = FALSE` and requires human review before activation. `reviewed` is the gate, not a formality.

---

## Inventory

| Asset | Activity | Items | Language | Storage | Status |
|---|---|---|---|---|---|
| Riddles | Riddles (no activity key assigned) | **232** | es | Owner-only Drive folder: `riddles.es.json`; historical copy still reachable through closed PR #1326 ref | `generated` |
| Spatial Navigator maps | Spatial Navigator | **600** (200 per language) | de, en, es | Owner-only Drive file `spatial_navigator_seed.sql`; public copy remains in `schema/` pending PR #1328 | `generated` |
| Curious Minds hooks + prompts | Curious Minds | **91** (50 + 41) | es | Development: `curious_minds_hooks`, `curious_minds_prompts` | **`active`** |
| Curious Minds hooks + prompts | Curious Minds | **91** (50 + 41) | de | Development: `curious_minds_hooks`, `curious_minds_prompts` | `loaded` |
| Scent Memory prompts | Scent Memory | **150** | en | `public/content/scent-memory.en.json` | `generated` |

Nothing here is `integrated`. No asset has been reshaped into `bc_content_items`, so none of it reaches the engine.

---

## Where content may and may not live

| Location | Published to the web? | Readable by anyone? | Suitable for |
|---|---|---|---|
| Private storage outside the repository | no | no | Anything, including answer keys |
| `public/` in this repository | **yes** — Vite's public directory, served at the site root | yes | Content with nothing to protect |
| Anywhere else in this repository | no | **yes — the repository is public** | Inventory, code, non-sensitive content |

Two separate exposures, often confused:

1. **Web publication.** `public/` is Vite's public directory. It is copied into `dist/`, which Express serves (`server/index.ts`), so anything in it is fetchable at a URL — including by the browser of the member being asked the question.
2. **Repository visibility.** This repository is public, so *every* committed file is readable regardless of whether it is web-served. Keeping an answer key out of `public/` protects nothing here.

Content that carries an answer, a solution or a scoring key should therefore live in verified private storage and be referenced from this file by name.

---

## Per-asset notes

### Riddles — 232 items, Spanish, `generated`

232 items across levels 1–5 (19 / 45 / 64 / 64 / 40) spanning 77 topics. Each item holds the question, its answer with accepted variants, a hint and a topic.

**Private source copy:** the exact `riddles.es.json` file is stored in the owner-only Drive folder `VYVA Cognitive Content - Private Source` (103,623 bytes). The closed PR #1326 remains publicly retrievable through GitHub's retained ref; a GitHub Support purge request is needed and has not yet been filed. The accepted-answer variants are the scoring key for the activity.

Not loaded, and **there is no riddles table in the database at all.** The activity is parked behind the voice input path, because matching a spoken answer against the accepted variants is what makes it work; on a tap-only path it degrades into multiple choice. Loading needs a table and a migration first.

### Spatial Navigator — 600 maps, `generated`

One `INSERT` of 600 rows: 20 unique maps per tier × 10 tiers × 3 languages, 200 rows per language. Routes are contiguous, non-repeating and avoid blocked cells.

**Private source copy:** the exact `spatial_navigator_seed.sql` file is stored in the owner-only Drive folder (217,129 bytes). The public copy remains in this repository under `schema/` until PR #1328 is merged; it contains the route solutions.

Not loaded. `spatial_nav_maps` has 0 rows. Blocker beyond storage: the seed is built for **10 tiers** while the engine's level tables use **5 levels**, so the rows need reshaping before any load.

### Curious Minds, Spanish — `active`

50 hooks + 41 prompts, `is_active = true`, all 91 rows carry `reviewed_at`. Live to Spanish-speaking members.

### Curious Minds, German — `loaded`

50 hooks + 41 prompts are in Development, but **all 91 rows are `is_active = false` with `reviewed_at` null**. German-speaking members get nothing from Curious Minds until these are reviewed and activated through the admin review surface.

The content has been read and confirmed; what has not happened is the pass through the review surface that stamps `reviewed_at` and flips `is_active`.

The German set is **not a row-for-row mirror** of the Spanish one: one hook turned on an etymology with no equivalent in German and was replaced with an original hook rather than translated.

### Scent Memory — `generated`

150 items, English only. Each holds a scent name, a description, a guiding question, a category, a language and a source.

Lives at `public/content/scent-memory.en.json`, which is web-published. That is acceptable for this asset specifically — reminiscence prompts carry no answer to protect — and it is not a precedent for content that does.

**Never imported.** `scent_memory_prompts` has 0 rows, and no application code fetches the file. An importer exists in `scripts/` but has not been run against Development.

---

## Outstanding

- Relocate the Spatial Navigator seed out of this repository into private storage.
- Review and activate the German Curious Minds rows, or decide not to.
- Reshape the Spatial Navigator rows from 10 tiers to 5 levels before any load.
- Riddles need a table, a migration, and the voice answer-matching path.
- Scent Memory needs importing, or a decision that the file is the delivery mechanism.

Adding this file changes nothing at runtime: no migration, no schema change, no application code reads it, and no database row was created, altered or activated in recording any of it.
