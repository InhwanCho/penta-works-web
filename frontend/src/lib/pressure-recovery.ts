import type { OperatingHours } from "./site-operating-hours";

export type Point = { time: number; pressure: number };
const hour = 3600;
const day = 24 * hour;
const offset = 9 * hour;
const weekdays = [
  "SUNDAY",
  "MONDAY",
  "TUESDAY",
  "WEDNESDAY",
  "THURSDAY",
  "FRIDAY",
  "SATURDAY",
] as const;
const dateKey = (time: number) =>
  new Date((time + offset) * 1000).toISOString().slice(0, 10);
function seconds(clock: string) {
  const [hours, minutes] = clock.split(":").map(Number);
  return hours * hour + minutes * 60;
}
function windowFor(
  midnight: number,
  settings?: OperatingHours,
  holidays: Record<string, string> = {},
) {
  const key = dateKey(midnight);
  if (!settings?.enabled)
    return { start: midnight + 9 * hour, end: midnight + 18 * hour };
  const weekday = weekdays[new Date((midnight + offset) * 1000).getUTCDay()];
  let window = settings.days[weekday];
  if (holidays[key] && settings.holidayMode === "CUSTOM")
    window = settings.holidayWindow;
  const exception = settings.exceptions[key];
  if (!exception && holidays[key] && settings.holidayMode === "CLOSED")
    return null;
  window = exception ?? window;
  if (window.closed) return null;
  if (window.allDay || !window.start || !window.end)
    return { start: midnight, end: midnight + day };
  const start = midnight + seconds(window.start);
  const end = midnight + seconds(window.end);
  return { start, end: end <= start ? end + day : end };
}
function mean(points: Point[]) {
  return points.reduce((sum, p) => sum + p.pressure, 0) / points.length;
}
export function recoveries(
  points: Point[],
  until: number,
  days: number,
  settings?: OperatingHours,
  holidays: Record<string, string> = {},
) {
  const today = Math.floor((until + offset) / day) * day - offset;
  const buckets = new Map<number, Point[]>();
  for (const p of points) {
    if (!Number.isFinite(p.pressure) || p.time > until) continue;
    const key = Math.floor((p.time + offset) / day) * day - offset;
    if (!buckets.has(key)) buckets.set(key, []);
    buckets.get(key)!.push(p);
  }
  const rows = [];
  for (let i = 1; i <= days; i++) {
    const date = today - i * day;
    const current = windowFor(date, settings, holidays);
    if (!current) continue;
    const next = windowFor(date + day, settings, holidays);
    const morning = next?.start ?? current.start + day;
    if (morning > until || morning - current.end < 2 * hour) continue;
    const samples = [-1, 0, 1, 2].flatMap(
      (n) => buckets.get(date + n * day) ?? [],
    );
    const between = (a: number, b: number) =>
      samples.filter((p) => p.time >= a && p.time < b);
    const before = between(current.start - hour, current.start);
    const after = between(morning - hour, morning);
    const daytime = between(current.start, current.end);
    const evening = between(current.end, current.end + hour);
    const covered = new Set(
      daytime.map((p) => Math.floor((p.time - current.start) / hour)),
    ).size;
    if (
      before.length < 2 ||
      after.length < 2 ||
      covered < Math.ceil(((current.end - current.start) / hour) * 0.7)
    )
      continue;
    const base = mean(before),
      end = mean(after);
    const peak = daytime.reduce(
      (max, p) => Math.max(max, p.pressure),
      -Infinity,
    );
    const rise = peak - base;
    const elapsed = evening.length
      ? (meanTime(after) - meanTime(evening)) / hour
      : 0;
    rows.push({
      date: dateKey(date),
      base,
      peak,
      end,
      delta: end - base,
      rate: rise >= 0.05 - 1e-9 ? (100 * (peak - end)) / rise : null,
      drop:
        evening.length >= 2 && elapsed > 0
          ? (mean(evening) - end) / elapsed
          : null,
    });
  }
  return rows;
}
function meanTime(points: Point[]) {
  return points.reduce((sum, p) => sum + p.time, 0) / points.length;
}
