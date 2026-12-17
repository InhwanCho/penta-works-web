export type Point = { time: number; value: number | null };
export type Series = {
  until: number;
  points: Point[];
  averageStart: string | null;
  averageEnd: string | null;
  samples: number;
  excluded: number;
  historical: boolean;
  active: boolean;
  chiller: boolean;
  tolerance: number;
  pressureWarning: number;
  pressureCritical: number;
  gradientCritical: number;
  missingWarning: number;
  missingCritical: number;
};
export const hour = 3600000;
export const fmt = (v: number | null | undefined) =>
  v == null ? "—" : v.toLocaleString("ko-KR", { maximumFractionDigits: 4 });
export function stamp(t: string | number | null) {
  if (t == null) return "—";
  const s = new Date(new Date(t).getTime() + 9 * hour).toISOString();
  return s.slice(5, 10).replace("-", ".") + " " + s.slice(11, 16);
}
export function stats(points: Point[], from: number) {
  let min = Infinity,
    max = -Infinity;
  for (const { time, value } of points) {
    if (time < from || value == null) continue;
    min = Math.min(min, value);
    max = Math.max(max, value);
  }
  return min === Infinity ? "측정값 없음" : fmt(min) + " ~ " + fmt(max);
}
export function limits(key: string, avg: number | null, series: Series) {
  const pressure = key === "hepres";
  const critical = pressure
    ? series.pressureCritical
    : key === "gctemp"
      ? series.gradientCritical
      : null;
  const upper = avg == null ? null : avg + Math.abs(avg) * series.tolerance / 100;
  const lower =
    avg != null && (pressure || key === "heleve")
      ? avg - Math.abs(avg) * series.tolerance / 100
      : null;
  return {
    critical,
    upper,
    lower,
    warning: pressure ? series.pressureWarning : null,
  };
}
export function plot(
  series: Series,
  hours: number,
  interval: number,
  levels: number[],
) {
  const start = series.until - hours * hour;
  const points = series.points.filter((p) => p.time >= start);
  const values = points.flatMap((p) => (p.value == null ? [] : [p.value]));
  if (!values.length) return null;
  const min = Math.min(...values, ...levels),
    max = Math.max(...values, ...levels);
  const pad = Math.max((max - min) * 0.12, Math.abs(max) * 0.02, 0.001);
  const y = (v: number) =>
    154 - ((v - min + pad) * 142) / (max - min + 2 * pad);
  const x = (t: number) => 6 + (282 * (t - start)) / (hours * hour);
  const paths: string[][] = [];
  let last = 0;
  for (const p of points) {
    if (p.value == null) {
      last = 0;
      continue;
    }
    if (!last || p.time - last > interval * 90000) paths.push([]);
    paths[paths.length - 1].push(
      x(p.time).toFixed(2) + "," + y(p.value).toFixed(2),
    );
    last = p.time;
  }
  return { paths, y };
}
