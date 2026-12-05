# GitHub Support: history purge request — `VYVA-b2c/vyva-2.0`

Draft for the owner to send. Not a task anyone but a repository owner can complete:
GitHub Support will only act on a request from an account with admin rights.

**Why this is needed at all.** Deleting a file, closing a pull request and deleting its
branch do none of them make a Git object unreachable. GitHub retains `refs/pull/N/head`
for every pull request ever opened, and every commit that reached the remote stays
addressable by SHA. Each of the objects below has been removed from the current tree and
is still fetchable today.

**Nothing in this file is itself sensitive.** It names paths, sizes and object hashes,
not content.

---

## What to purge

Two distinct blobs carry the bulk of it. The second one is reachable at two different
paths, from two different pull requests, because the same file was committed twice.

| Object | Size | Paths it is reachable at | How it became public |
|---|---|---|---|
| `1376aaaeac1adc53da3d84451649502c6ccd746e` | 103,623 B | `content/brain-coach/source/riddles.es.json` | PR #1326, closed unmerged; retained as `refs/pull/1326/head` |
| `306c72655c668b7da08a79ba4dab183833776b30` | 217,129 B | `schema/spatial_navigator_seed.sql` (on `main` from 2026-10-06, commit `76a1979bad`, PR #1256, until PR #1328 removed it on 2026-12-02) and `content/brain-coach/source/spatial_navigator_seed.sql` (PR #1326) | merged to `main` and later deleted; also retained as `refs/pull/1326/head` |

Seven further blobs, pending the merge of PR #1329. Request their purge **after** it
merges, so the paths are already gone from the current tree:

| Object | Path |
|---|---|
| `d8eb051a5b9e…` | `scripts/curious-minds-es-draft-current.json` |
| `0b71cc1ac81b…` | `scripts/curious-minds-es-draft-current.sql` |
| `5806599ef1b4…` | `scripts/curious-minds-es-draft-sample.json` |
| `13ce32bcbd83…` | `scripts/curious-minds-es-draft-batch-02.json` |
| `cef8a07fdc94…` | `scripts/curious-minds-es-draft-batch-03.json` |
| `f8b0ec84b661…` | `scripts/curious-minds-es-draft-batch-04.json` |
| `4c7d7981cd87…` | `scripts/curious-minds-es-draft-batch-05.json` |

## What is fine and should not be purged

- `schema/spatial_navigator.sql` — the `spatial_nav_maps` table definition. No `INSERT`
  statement in it, so no route solutions.
- `migrations/0011_spatial_navigator.sql` — migration record. Removing applied migration
  files is not a history-cleanup strategy and would break the migration record.
- `scripts/generate-spatial-nav-seed.mjs` — the generator. It produces maps; it contains
  none.
- `public/content/scent-memory.en.json` — reminiscence prompts with no answer key. Public
  on purpose.

## Draft message

> Repository: `VYVA-b2c/vyva-2.0` (public).
>
> We committed generated assessment content that contains answer keys and solution paths.
> It has been removed from the current tree, but the objects remain fetchable by SHA and
> through a retained pull-request ref. Please permanently remove the following Git objects
> and any retained refs that reach them:
>
> - blob `1376aaaeac1adc53da3d84451649502c6ccd746e`
> - blob `306c72655c668b7da08a79ba4dab183833776b30`
> - the retained ref `refs/pull/1326/head` and its commits
>
> The current `main` no longer contains either path. We are not asking for any change to
> `main` or to migration files, and we understand history rewriting may be required on our
> side; tell us what you need from us.

## After the purge

Confirm each object is gone rather than assuming it. An anonymous fetch of a purged blob
should fail:

```
curl -sS -o /dev/null -w '%{http_code}\n' \
  https://raw.githubusercontent.com/VYVA-b2c/vyva-2.0/76a1979bad/schema/spatial_navigator_seed.sql
```

Treat anything other than a 404 as still exposed.

## Standing rule

Answer keys, accepted-answer lists and route solutions do not go in this repository.
Verified private storage, or the `bc_editorial` schema in Development, which has RLS on
with zero policies and is reachable only through Express.
