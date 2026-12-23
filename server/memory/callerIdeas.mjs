import library from "./year-of-conversations.json" with { type: "json" };
const prefixes = {
  famille: "FAM",
  jardinage: "GAR",
  voyages: "TRA",
  musique: "MUS",
  lecture: "REA",
  cuisine: "COO",
  sport: "SPO",
  animaux: "ANI",
  actualites: "NEW",
  cinema: "FIL",
  souvenirs: "MEM",
  creation: "CRE",
};
export const keys = Object.keys(prefixes);
const light = [
  "jardinage",
  "musique",
  "lecture",
  "cinema",
  "creation",
  "cuisine",
  "animaux",
];
export function pick(
  topics = [],
  avoid = [],
  history = {},
  date = new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Paris" }).format(
    Date.now(),
  ),
  random = Math.random,
  previous = [],
) {
  const month = +date.slice(5, 7);
  const pool = [...new Set(topics.length ? topics : light)]
    .filter((k) => keys.includes(k) && !avoid.includes(k))
    .map((k) => prefixes[k]);
  const latest = {};
  for (const [code, day] of Object.entries(history)) {
    const k = code.split("-")[0];
    if (day > (latest[k] || "")) latest[k] = day;
  }
  const oldEnough = (day) => {
    const start = new Date(day + "T00:00Z");
    const end = new Date(
      Date.UTC(start.getUTCFullYear(), start.getUTCMonth() + 7, 0),
    );
    end.setUTCDate(Math.min(start.getUTCDate(), end.getUTCDate()));
    return end.toISOString().slice(0, 10) <= date;
  };
  let options = library
    .filter(
      (x) =>
        !previous.includes(x.code) &&
        pool.includes(x.code.split("-")[0]) &&
        (!x.months.length || x.months.includes(month)) &&
        (!history[x.code] || oldEnough(history[x.code])),
    )
    .map((x) => ({
      x,
      k: x.code.split("-")[0],
      day: history[x.code] || "",
      r: random(),
    }));
  const result = [],
    used = new Set();
  while (options.length && result.length < 3) {
    options.sort(
      (a, b) =>
        a.day.localeCompare(b.day) ||
        Number(used.has(a.k)) - Number(used.has(b.k)) ||
        Number(!a.x.months.length) - Number(!b.x.months.length) ||
        (latest[a.k] || "").localeCompare(latest[b.k] || "") ||
        a.r - b.r,
    );
    const { x, k } = options.shift();
    if (!topics.length && used.has(k)) continue;
    const { code, theme, opener, deeper, together, search } = x;
    result.push({ code, theme, opener, deeper, together, search });
    used.add(k);
  }
  return result.length ? JSON.stringify(result) : "none";
}
export function offered(codes) {
  return codes
    .map((code) => library.find((x) => x.code === code))
    .filter(Boolean)
    .map(({ code, theme, opener }) => ({ code, theme, opener }));
}
