import { describe, expect, it } from "vitest";
// @ts-expect-error — plain .mjs module, no type declarations.
import { csvCell, escapeHtml, groupByFrame, toCsv, toHtml } from "./voiceStoryReview.mjs";

/**
 * Rendering for the native-review export.
 *
 * The export script itself needs a database, so it cannot run in CI or in an
 * agent shell without credentials. That would leave its formatting unverified
 * — and formatting is exactly where this kind of script fails quietly: a comma
 * inside a German story silently shifts every later column, and a reviewer
 * reads the wrong accepted answers against the wrong question without ever
 * knowing. So the rendering is pure and tested here, with no connection.
 *
 * Fixtures use real-shaped content: German stories with commas, quotation
 * marks and umlauts, because those are the characters that break CSV and HTML.
 */

const item = (over: Record<string, unknown> = {}) => ({
  item_id: "aaaaaaaa-0000-4000-8000-000000000001",
  level: 2,
  max_points: 2,
  story: "Am Samstag bringt Lea einen blauen Schal ins Gemeindehaus.",
  scorer: "role_responses",
  scorer_version: 3,
  details: [
    { detail_id: "object", question: "Was nahm Lea mit?", accepted: ["blauen Schal", "blauer Schal"] },
    { detail_id: "place", question: "Wohin ging sie damit?", accepted: ["Gemeindehaus"] },
  ],
  ...over,
});

describe("CSV cell quoting", () => {
  it("quotes the characters that would shift every later column", () => {
    // A bare comma is the whole hazard: unquoted, the reviewer's accepted
    // answers end up under the wrong heading.
    expect(csvCell("Suppe mit Ingwer, Brot mit Rosmarin")).toBe('"Suppe mit Ingwer, Brot mit Rosmarin"');
    expect(csvCell('Darauf steht „Zum Markt"')).toBe('"Darauf steht „Zum Markt"""');
    expect(csvCell("zwei\nZeilen")).toBe('"zwei\nZeilen"');
  });

  it("leaves safe cells unquoted and renders empties as empty", () => {
    expect(csvCell("Gemeindehaus")).toBe("Gemeindehaus");
    expect(csvCell("Pflaumen | Zwetschgen")).toBe("Pflaumen | Zwetschgen");
    expect(csvCell(null)).toBe("");
    expect(csvCell(undefined)).toBe("");
  });

  it("does not mangle umlauts or non-ASCII", () => {
    expect(csvCell("Äpfel, Kürbis und Brötchen")).toBe('"Äpfel, Kürbis und Brötchen"');
  });
});

describe("CSV export", () => {
  it("writes one row per question, with blank verdict columns for the reviewer", () => {
    const csv = toCsv([item()]);
    const lines = csv.trimEnd().split("\n");

    expect(lines[0]).toBe(
      "item_id,level,max_points,story,question_no,detail_id,question,accepted_answers," +
        "only_one_accepted,verdict,suggested_rewrite,notes",
    );
    expect(lines).toHaveLength(3); // header + two questions
    expect(lines[1]).toContain("1,object,Was nahm Lea mit?");
    expect(lines[1]).toContain("blauen Schal | blauer Schal");
    expect(lines[2]).toContain("2,place,Wohin ging sie damit?");
    // Three trailing empties: verdict, suggested_rewrite, notes.
    expect(lines[1].endsWith(",,,")).toBe(true);
  });

  it("flags questions that accept only one phrasing", () => {
    // 90 German and 99 Spanish questions accept a single phrasing. Those are
    // where a correct answer in other words is currently marked wrong, so they
    // are the highest-value thing for a native speaker to look at.
    const lines = toCsv([item()]).trimEnd().split("\n");
    expect(lines[1]).toContain("blauen Schal | blauer Schal,,"); // two variants -> blank
    expect(lines[2]).toContain("Gemeindehaus,yes,"); // one variant -> flagged
  });

  it("keeps every row's column count identical, even with commas in the story", () => {
    // The real failure mode. Count columns outside quotes rather than trusting
    // a naive split, which is what a broken implementation would pass.
    const csv = toCsv([
      item(),
      item({ item_id: "bbbb", story: "Heute gibt es zwei Spezialitäten: Suppe, Brot und Käse." }),
    ]);
    const columns = (line: string) => {
      let inQuotes = false;
      let n = 1;
      for (let i = 0; i < line.length; i += 1) {
        const ch = line[i];
        if (ch === '"') inQuotes = !inQuotes;
        else if (ch === "," && !inQuotes) n += 1;
      }
      return n;
    };
    const counts = new Set(csv.trimEnd().split("\n").map(columns));
    // 12 columns since `only_one_accepted` was added; this assertion is what
    // notices a schema change, as it did when that column went in.
    expect(counts).toEqual(new Set([12]));
  });
});

describe("question-frame grouping", () => {
  it("puts template siblings together and leaves unrelated stories apart", () => {
    // 100 stories sit behind ~61 frames per locale; siblings differ only in
    // the swapped noun. Grouping is what makes an inconsistent variant visible.
    const sibling = item({
      item_id: "sibling",
      story: "Am Samstag bringt Lea einen roten Schal ins Gemeindehaus.",
    });
    const unrelated = item({
      item_id: "other",
      level: 2,
      details: [{ detail_id: "d1", question: "Was hängten die Nachbarn auf?", accepted: ["Lampions"] }],
    });

    const frames = groupByFrame([item(), sibling, unrelated]);
    expect(frames).toHaveLength(2);
    expect(frames[0].items.map((i: { item_id: string }) => i.item_id)).toEqual([
      "aaaaaaaa-0000-4000-8000-000000000001",
      "sibling",
    ]);
    expect(frames[1].items).toHaveLength(1);
  });

  it("does not merge identical questions across different levels", () => {
    // Same question at level 2 and level 4 is not the same frame: the level is
    // what the reviewer is judging the difficulty against.
    const frames = groupByFrame([item({ level: 2 }), item({ level: 4, item_id: "l4" })]);
    expect(frames).toHaveLength(2);
    expect(frames.map((f: { level: number }) => f.level)).toEqual([2, 4]);
  });

  it("orders by level, then by how many variants a frame has", () => {
    const frames = groupByFrame([
      item({ level: 3, item_id: "lonely", details: [{ detail_id: "x", question: "Einzeln?", accepted: ["ja"] }] }),
      item({ level: 2, item_id: "a" }),
      item({ level: 2, item_id: "b" }),
    ]);
    expect(frames[0].level).toBe(2);
    expect(frames[0].items).toHaveLength(2);
    expect(frames[1].level).toBe(3);
  });
});

describe("HTML review sheet", () => {
  it("escapes content rather than letting it become markup", () => {
    const html = toHtml("de", [item({ story: 'Ein <b>Schild</b> & "Zum Markt"' })], groupByFrame([
      item({ story: 'Ein <b>Schild</b> & "Zum Markt"' }),
    ]));
    expect(html).toContain("&lt;b&gt;Schild&lt;/b&gt; &amp;");
    expect(html).not.toContain("<b>Schild</b>");
    expect(escapeHtml("a<b>&'\"")).toBe("a&lt;b&gt;&amp;&#39;&quot;");
  });

  it("states the counts a reviewer needs to scope the work", () => {
    const items = [item(), item({ item_id: "two" }), item({ level: 5, item_id: "three" })];
    const html = toHtml("de", items, groupByFrame(items));
    expect(html).toContain("3 current items in 2 question-frames");
    expect(html).toContain("L2: 2");
    expect(html).toContain("L5: 1");
    // Each fixture item has one two-variant and one single-variant question.
    expect(html).toContain("<strong>3 of 6 questions accept only one phrasing</strong>");
  });

  it("marks single-variant answers so they stand out on the page", () => {
    const html = toHtml("de", [item()], groupByFrame([item()]));
    // "Gemeindehaus" has one variant and must be marked; the two-variant
    // answer beside it must not be.
    expect(html).toContain('<span class="one">Gemeindehaus</span>');
    expect(html).not.toContain('<span class="one">blauen Schal | blauer Schal</span>');
  });

  it("warns on the page that it holds accepted answers", () => {
    // The sheet leaves the repository and lands in someone's inbox. It has to
    // say what it is without the covering email.
    //
    // Whitespace is normalised first: the footer is a wrapped template
    // literal, so asserting on the raw string would fail on a line break
    // rather than on missing content — which is what happened when this was
    // first written.
    const flat = toHtml("de", [item()], groupByFrame([item()])).replace(/\s+/g, " ");
    expect(flat).toMatch(/accepted answers/i);
    expect(flat).toMatch(/out of the public repository/i);
  });

  it("renders dark mode behind a light-theme escape hatch", () => {
    const html = toHtml("de", [item()], groupByFrame([item()]));
    expect(html).toContain("prefers-color-scheme: dark");
    expect(html).toContain(':root:not([data-theme="light"])');
  });
});
