// Legacy schedules were explicitly agreed in Paris time. New ones carry an IANA zone.
export const legacyZone = "Europe/Paris";
const clocks = new Map();
export function validZone(zone) {
  if (typeof zone !== "string" || zone.length > 80 ||
      !/^(?:UTC|[A-Za-z_]+(?:\/[A-Za-z0-9_+-]+)+)$/.test(zone)) return false;
  try {
    if (!clocks.has(zone)) {
      const clock = new Intl.DateTimeFormat("sv-SE", {
        timeZone: zone, year: "numeric", month: "2-digit", day: "2-digit",
        hour: "2-digit", minute: "2-digit", hourCycle: "h23",
      });
      if (clocks.size >= 128) clocks.delete(clocks.keys().next().value);
      clocks.set(zone, clock);
    }
    return true;
  } catch { return false; }
}
export function localStamp(ms, zone = legacyZone) {
  if (!validZone(zone)) throw RangeError("Invalid schedule time zone");
  const parts = Object.fromEntries(clocks.get(zone).formatToParts(ms).map(v => [v.type, v.value]));
  return parts.year+"-"+parts.month+"-"+parts.day+"T"+parts.hour+":"+parts.minute;
}
export const localDay = (ms, zone) => localStamp(ms, zone).slice(0, 10);
export function wallTime(day, time, zone) {
  const wanted = Date.parse(day+"T"+time+":00Z");
  const wall = ms => Date.parse(localStamp(ms, zone)+":00Z");
  // Try offsets on both sides. Take the first instant of a fold, or advance
  // by the actual gap (which can be less than an hour) for a missing time.
  const options = [-36, 0, 36].map(h => wanted + h * 3600000)
    .map(t => wanted - (wall(t) - t))
    .map(at => ({at, delta: wall(at) - wanted}))
    .filter(x => x.delta >= 0)
    .sort((a,b) => a.delta - b.delta || a.at - b.at);
  if (!options.length) throw RangeError("Invalid local time");
  return options[0].at;
}
export function weeklyDue(p, now) {
  const today = localDay(now, p.timeZone);
  const first = Date.parse((p.start > today ? p.start : today)+"T12:00Z");
  for (let i=0; i<=7; i++) {
    const date = new Date(first+i*86400000);
    if (!p.days.includes(date.getUTCDay() || 7)) continue;
    const at = wallTime(date.toISOString().slice(0,10), p.time, p.timeZone);
    if (at > now) return at;
  }
  throw Error("Invalid schedule");
}

export function bookingZone({ timeZone = legacyZone }) {
  return validZone(timeZone) ? timeZone : undefined;
}
