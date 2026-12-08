/**
 * Pure rendering for `export-voice-story-review.mjs`.
 *
 * Separated for the same reason as the drift ratchet's arithmetic: the export
 * script needs a database and cannot run in CI or in an agent shell without
 * credentials, which would leave its formatting — CSV quoting, HTML escaping,
 * frame grouping — entirely unverified. These functions take rows and return
 * strings, so `voiceStoryReview.test.ts` can exercise them with synthetic
 * items and no connection.
 *
 * Row shape, as the script's query returns it:
 *   { item_id, level, max_points, story, scorer, scorer_version,
 *     details: [{ detail_id, question, accepted: string[] }] }
 */

const csvCell = (value) => {
  const text = value === null || value === undefined ? "" : String(value);
  return /[",\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
};

const escapeHtml = (value) =>
  String(value ?? "").replace(/[&<>"']/g, (c) =>
    ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c],
  );

/** Items sharing a question-frame are template siblings; group them. */
function groupByFrame(items) {
  const frames = new Map();
  for (const item of items) {
    const key = `${item.level}::${item.details.map((d) => d.question).join(" || ")}`;
    if (!frames.has(key)) {
      frames.set(key, { level: item.level, questions: item.details.map((d) => d.question), items: [] });
    }
    frames.get(key).items.push(item);
  }
  return [...frames.values()].sort((a, b) => a.level - b.level || b.items.length - a.items.length);
}

function toCsv(items) {
  const lines = [
    [
      "item_id", "level", "max_points", "story", "question_no", "detail_id",
      "question", "accepted_answers", "only_one_accepted",
      "verdict", "suggested_rewrite", "notes",
    ].join(","),
  ];
  for (const item of items) {
    item.details.forEach((d, i) => {
      lines.push([
        item.item_id, item.level, item.max_points, item.story, i + 1, d.detail_id,
        d.question, d.accepted.join(" | "), d.accepted.length === 1 ? "yes" : "",
        "", "", "",
      ].map(csvCell).join(","));
    });
  }
  return `${lines.join("\n")}\n`;
}

function toHtml(locale, items, frames) {
  const questions = items.reduce((n, i) => n + i.details.length, 0);
  const singles = items.reduce(
    (n, i) => n + i.details.filter((d) => d.accepted.length === 1).length, 0);
  const byLevel = [1, 2, 3, 4, 5].map((lvl) => ({
    lvl,
    n: items.filter((i) => i.level === lvl).length,
  }));

  return `<!doctype html>
<meta charset="utf-8">
<title>Story recall review — ${escapeHtml(locale)}</title>
<style>
  :root { --ink:#1a1a1a; --muted:#666; --line:#e2e2e2; --accent:#0b6; --bg:#fff; }
  @media (prefers-color-scheme: dark) { :root:not([data-theme="light"]) {
    --ink:#eee; --muted:#aaa; --line:#333; --bg:#151515; } }
  body { background:var(--bg); color:var(--ink); max-width:48rem; margin:0 auto;
    padding:2rem 1rem; font:16px/1.6 ui-serif, Georgia, serif; }
  h1 { font-size:1.5rem; margin:0 0 .25rem; }
  .sub { color:var(--muted); font-size:.9rem; margin-bottom:2rem; }
  .frame { border:1px solid var(--line); border-radius:.6rem; padding:1rem 1.2rem; margin:0 0 1.5rem; }
  .frame > h2 { font-size:1rem; margin:0 0 .5rem; font-family:ui-sans-serif,system-ui,sans-serif; }
  .q { color:var(--muted); font-size:.9rem; font-family:ui-sans-serif,system-ui,sans-serif; margin:0 0 .75rem; }
  .item { border-top:1px solid var(--line); padding:.75rem 0 0; margin:.75rem 0 0; }
  .story { margin:0 0 .4rem; }
  .ans { font-size:.85rem; color:var(--muted); font-family:ui-monospace,monospace; }
  .one { color:var(--ink); border-bottom:2px solid var(--accent); }
  .id { font-size:.7rem; color:var(--muted); font-family:ui-monospace,monospace; }
  .lvl { display:inline-block; font-size:.7rem; border:1px solid var(--line);
    border-radius:1rem; padding:.05rem .5rem; color:var(--muted); vertical-align:.1rem; }
  footer { color:var(--muted); font-size:.85rem; border-top:1px solid var(--line);
    margin-top:2rem; padding-top:1rem; }
</style>
<h1>Story recall — ${escapeHtml(locale)} review sheet</h1>
<p class="sub">
  ${items.length} current items in ${frames.length} question-frames
  (${byLevel.map((b) => `L${b.lvl}: ${b.n}`).join(" · ")}).
  Grouped so template siblings sit together — judge the frame once, then scan
  its variants for anything inconsistent. Please check the wording and register
  for a speaker aged 65+, and whether the accepted answers cover what someone
  would naturally say.
</p>
<p class="sub">
  <strong>${singles} of ${questions} questions accept only one phrasing</strong>, <span class="one">marked
  like this</span>. Those matter most: if a member answers correctly in other
  words, the only accepted phrasing is what decides they were wrong. Adding a
  natural alternative is usually more valuable than rewording the story.
</p>
${frames
  .map(
    (f) => `<section class="frame">
  <h2><span class="lvl">level ${f.level}</span> ${f.items.length} variant${f.items.length === 1 ? "" : "s"}</h2>
  <p class="q">${f.questions.map((q, i) => `${i + 1}. ${escapeHtml(q)}`).join("<br>")}</p>
  ${f.items
    .map(
      (it) => `<div class="item">
    <p class="story">${escapeHtml(it.story)}</p>
    <p class="ans">${it.details
      .map((d) => {
        const text = escapeHtml(d.accepted.join(" | "));
        return d.accepted.length === 1 ? `<span class="one">${text}</span>` : text;
      })
      .join(" &nbsp;·&nbsp; ")}</p>
    <p class="id">${escapeHtml(it.item_id)}</p>
  </div>`,
    )
    .join("\n")}
</section>`,
  )
  .join("\n")}
<footer>
  Record verdicts in the matching CSV — one row per question, with
  <code>verdict</code>, <code>suggested_rewrite</code> and <code>notes</code>
  columns left blank for you. Contains accepted answers: keep it out of the
  public repository.
</footer>
`;
}

export { csvCell, escapeHtml, groupByFrame, toCsv, toHtml };
