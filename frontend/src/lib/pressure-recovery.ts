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

// Use the same KST windows on every date, including holidays, so a change in
// opening hours cannot itself create a rising streak. Timestamps are seconds.
export function pressureTrend(
  points: Point[],
  until: number,
  days: number,
  minimum = 2,
) {
  const today = Math.floor((until + offset) / day) * day - offset;
  const distinct = new Map<number, Point>();
  for (const p of points) {
    if (
      p.time <= until &&
      p.pressure > 0 &&
      p.pressure < 100 &&
      ![0.001, 0.01, 0.1].includes(p.pressure)
    )
      distinct.set(p.time, p);
  }
  const clean = Array.from(distinct.values());
  const recovery = new Map(
    recoveries(clean, until, days).map((r) => [r.date, r.rate]),
  );
  const buckets = new Map<number, Point[]>();
  for (const p of clean) {
    const key = Math.floor(p.time / hour) * hour;
    if (!buckets.has(key)) buckets.set(key, []);
    buckets.get(key)!.push(p);
  }
  const avg = (start: number) => {
    const values = buckets.get(start) ?? [];
    return start + hour <= until && values.length >= minimum
      ? mean(values)
      : null;
  };
  const rows = Array.from({ length: days + 1 }, (_, i) => {
    const date = today - (days - i) * day;
    const morning = avg(date + 8 * hour),
      evening = avg(date - 6 * hour);
    return {
      date: dateKey(date),
      morning,
      evening,
      rate: recovery.get(dateKey(date - day)) ?? null,
      change: morning != null && evening != null ? morning - evening : null,
    };
  });
  const visible = rows.slice(1).map((r, i) => {
    const previous = rows[i].morning;
    return {
      ...r,
      delta:
        r.morning != null && previous != null ? r.morning - previous : null,
    };
  });
  let length = 0,
    run = 0,
    last = 0;
  visible.forEach(({ delta }, i) => {
    run = i > 0 && delta != null && delta > 1e-9 ? run + 1 : 0;
    if (run > 0 && run >= length) {
      length = run;
      last = i;
    }
  });
  const latest = rows[days].morning,
    weekAgo = rows[days - 7]?.morning;
  return {
    rows: visible,
    week: latest != null && weekAgo != null ? latest - weekAgo : null,
    streak: length
      ? {
          first: last - length,
          last,
          length,
          gain: visible[last].morning! - visible[last - length].morning!,
        }
      : null,
  };
}
