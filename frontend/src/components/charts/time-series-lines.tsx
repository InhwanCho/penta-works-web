"use client";

import {
  CategoryScale,
  Chart as ChartJS,
  Filler,
  Legend,
  LinearScale,
  LineElement,
  PointElement,
  Tooltip,
  type ChartData,
  type ChartOptions,
  type ChartType,
  type Plugin,
} from "chart.js";
import React from "react";
import { Line } from "react-chartjs-2";
import { interpolateChartGaps } from "./chart-interpolation";

ChartJS.register(
  CategoryScale,
  LinearScale,
  PointElement,
  LineElement,
  Tooltip,
  Legend,
  Filler,
);

type MidnightOptions = { positions: number[]; color: string };
declare module "chart.js" {
  interface PluginOptionsByType<TType extends ChartType> {
    midnightGuides?: MidnightOptions;
  }
}

function midnightPositions(times: (number | undefined)[]) {
  const day = 86_400_000;
  const offset = 9 * 3_600_000;
  const positions: number[] = [];
  let previous: { time: number; index: number } | undefined;
  times.forEach((time, index) => {
    if (time === undefined || !Number.isFinite(time)) return;
    if (previous && time > previous.time) {
      const next = (Math.floor((previous.time + offset) / day) + 1) * day - offset;
      for (let midnight = next; midnight <= time; midnight += day) {
        positions.push(previous.index + (index - previous.index) * (midnight - previous.time) / (time - previous.time));
      }
    } else if (!previous && (time + offset) % day === 0) {
      positions.push(index);
    }
    previous = { time, index };
  });
  return positions;
}

const midnightGuides: Plugin<"line", MidnightOptions> = {
  id: "midnightGuides",
  beforeDatasetsDraw({ ctx, chartArea, scales }, _args, options) {
    if (!options.positions.length) return;
    const x = scales.x;
    const visible = options.positions.filter(position => position >= x.min && position <= x.max);
    if (!visible.length) return;
    const showEveryMidnight = visible.length <= 7;
    const limit = Math.max(1, Math.min(5, Math.floor(chartArea.width / 80)));
    const minimumStep = showEveryMidnight ? 1 : Math.ceil(visible.length / limit);
    const step = [1, 2, 3, 7, 14, 28].find(days => days >= minimumStep) ?? Math.ceil(minimumStep / 7) * 7;
    const first = options.positions.indexOf(visible[0]);
    let lastPixel = -Infinity;
    ctx.save();
    ctx.strokeStyle = options.color;
    ctx.lineWidth = 1;
    ctx.setLineDash([5, 4]);
    ctx.beginPath();
    for (let i = (step - first % step) % step; i < visible.length; i += step) {
      const position = visible[i];
      const left = Math.floor(position);
      const pixel = x.getPixelForValue(left) + (position - left) * (x.getPixelForValue(left + 1) - x.getPixelForValue(left));
      if (!showEveryMidnight && pixel - lastPixel < 60) continue;
      lastPixel = pixel;
      ctx.moveTo(pixel, chartArea.top);
      ctx.lineTo(pixel, chartArea.bottom);
    }
    ctx.stroke();
    ctx.restore();
  },
};

let zoomRegistered = false;

export type TimeSeriesPoint = {
  t: string;
  timeMs?: number;
  [k: string]: number | string | null | undefined;
};

type Series = {
  key: string;
  name: string;
};

function cssVar(name: string, fallback: string) {
  if (typeof window === "undefined") return fallback;
  const v = getComputedStyle(document.documentElement)
    .getPropertyValue(name)
    .trim();
  return v || fallback;
}

function useDarkMode() {
  const [dark, setDark] = React.useState(false);

  React.useEffect(() => {
    const el = document.documentElement;
    const update = () => setDark(el.classList.contains("dark"));
    update();

    const obs = new MutationObserver(update);
    obs.observe(el, { attributes: true, attributeFilter: ["class"] });
    return () => obs.disconnect();
  }, []);

  return dark;
}

function toNumber(v: unknown): number | null {
  if (v == null) return null;
  if (typeof v === "number") return Number.isFinite(v) ? v : null;
  const s = String(v).trim().replace(/,/g, "");
  if (!s || s === "-") return null;
  const n = Number(s);
  return Number.isFinite(n) ? n : null;
}

function hexToRgba(hex: string, alpha: number) {
  const h = hex.replace("#", "").trim();
  if (h.length !== 6) return hex;
  const r = parseInt(h.slice(0, 2), 16);
  const g = parseInt(h.slice(2, 4), 16);
  const b = parseInt(h.slice(4, 6), 16);
  return `rgba(${r},${g},${b},${alpha})`;
}

function linePaletteBase(): string[] {
  return [
    "#3B82F6",
    "#10B981",
    "#F59E0B",
    "#EC4899",
    "#8B5CF6",
    "#06B6D4",
    "#F97316",
    "#22C55E",
  ];
}

function gridColors(dark: boolean) {
  const grid = cssVar(
    "--chart-grid",
    dark ? "rgba(148,163,184,0.12)" : "rgba(148,163,184,0.16)",
  );
  const border = cssVar(
    "--chart-axis-border",
    dark ? "rgba(148,163,184,0.18)" : "rgba(148,163,184,0.22)",
  );
  return { grid, border };
}

export function TimeSeriesLines({
  title,
  points,
  series,
  height = 280,
  interactive = true,
  zoomControls = false,
  showMidnightGuides = false,
  periodLabel,
  headerExtra,
}: {
  title: string;
  points: TimeSeriesPoint[];
  series: Series[];
  height?: number;
  interactive?: boolean;
  zoomControls?: boolean;
  showMidnightGuides?: boolean;
  periodLabel?: string;
  headerExtra?: React.ReactNode;
}) {
  const labels = points.map((p) => p.t);

  const dark = useDarkMode();
  const palette = linePaletteBase();
  const { grid, border } = gridColors(dark);

  const [zoomReady, setZoomReady] = React.useState(false);
  const [zoomRange, setZoomRange] = React.useState<{ min: number; max: number } | null>(null);
  const showZoomButton = zoomControls && labels.length > 2;
  const zoomed = showZoomButton && zoomRange !== null;
  const loadZoom = interactive || showZoomButton;

  function toggleZoom() {
    setZoomRange(zoomed ? null : { min: Math.floor(labels.length / 2), max: labels.length - 1 });
  }

  React.useEffect(() => {
    if (!loadZoom) return;
    let alive = true;

    (async () => {
      if (zoomRegistered) {
        if (alive) setZoomReady(true);
        return;
      }

      // 브라우저에서만 로드/등록
      const mod = await import("chartjs-plugin-zoom");
      ChartJS.register(mod.default);
      zoomRegistered = true;

      if (alive) setZoomReady(true);
    })();

    return () => {
      alive = false;
    };
  }, [loadZoom]);

  const maxTicksLimit = Math.min(labels.length, dark ? 18 : 22);
  const times = points.map((point) => point.timeMs);
  const renderedSeries = series.map((item) => interpolateChartGaps(points.map((point) => toNumber(point[item.key])), times));
  const estimateColor = dark ? "#fca5a5" : "#b91c1c";
  const hasEstimates = renderedSeries.some(({ estimated }) => estimated.size > 0);

  const data: ChartData<"line"> = {
    labels,
    datasets: series.map((s, idx) => {
      const base = palette[idx % palette.length];
      const { displayed, estimated } = renderedSeries[idx];
      const measuredColor = dark ? base : hexToRgba(base, 0.65);

      return {
        label: s.name,
        data: displayed,
        borderWidth: 2,
        pointRadius: 0,
        pointHoverBackgroundColor: dark ? "#fbbf24" : "#a84300",
        pointHoverBorderColor: dark ? "#1e293b" : "#ffffff",
        pointHoverBorderWidth: 1,
        pointHoverRadius: 4,
        pointHitRadius: 12,
        tension: estimated.size ? 0 : 0.25,
        spanGaps: true,
        borderColor: measuredColor,
        segment: estimated.size ? {
          borderColor: ({ p0DataIndex, p1DataIndex }) => estimated.has(p0DataIndex) || estimated.has(p1DataIndex) ? estimateColor : measuredColor,
          borderDash: ({ p0DataIndex, p1DataIndex }) => estimated.has(p0DataIndex) || estimated.has(p1DataIndex) ? [5, 4] : [],
        } : undefined,
        backgroundColor: "transparent",
      };
    }),
  };

  const options: ChartOptions<"line"> = {
    // Reading values is always available. `interactive` only controls zoom/pan.
    events: ["mousemove", "mouseout", "click", "touchstart", "touchmove", "touchend"],
    responsive: true,
    maintainAspectRatio: false,
    interaction: { mode: "index", intersect: false },
    plugins: {
      midnightGuides: { positions: showMidnightGuides ? midnightPositions(times) : [], color: dark ? "rgba(251, 113, 133, 0.48)" : "rgba(220, 38, 38, 0.35)" },
      legend: {
        display: series.length > 1,
        labels: {
          color: cssVar(
            dark ? "--color-text-dark-primary" : "--color-text-major",
            dark ? "rgba(255,255,255,0.92)" : "rgba(15,23,42,0.90)",
          ),
          boxWidth: 12,
          boxHeight: 12,
          usePointStyle: true,
          pointStyle: "line",
        },
      },
      tooltip: {
        enabled: true,
        callbacks: {
          title: items => String(points[items[0]?.dataIndex]?.at ?? items[0]?.label ?? ""),
          label: item => {
            if (item.parsed.y == null) return `${item.dataset.label}: 측정 안됨`;
            const value = item.parsed.y.toLocaleString("ko-KR", { maximumFractionDigits: 6 });
            const estimated = renderedSeries[item.datasetIndex].estimated.has(item.dataIndex);
            return `${item.dataset.label}: ${value}${estimated ? " (추정값 · 측정 누락)" : ""}`;
          },
        },
      },

      // zoom 플러그인은 준비된 이후에만 옵션을 넣는 것이 안전합니다.
      ...(zoomReady && loadZoom
        ? {
            zoom: {
              zoom: {
                wheel: { enabled: interactive },
                pinch: { enabled: interactive },
                mode: "x",
              },
              pan: {
                enabled: interactive || zoomed,
                mode: "x",
                modifierKey: interactive ? "shift" : undefined,
                onPanComplete: ({ chart }) => {
                  if (zoomed) setZoomRange({ min: chart.scales.x.min, max: chart.scales.x.max });
                },
              },
              limits: {
                x: { min: 0, max: Math.max(0, labels.length - 1) },
              },
            },
          }
        : {}),
    },
    scales: {
      x: {
        // Retain the viewport when the chart refreshes its data or options.
        ...(zoomed && zoomRange ? {
          min: Math.min(zoomRange.min, labels.length - 2),
          max: Math.min(zoomRange.max, labels.length - 1),
        } : {}),
        ticks: {
          color: cssVar(
            dark ? "--color-text-dark-primary" : "--color-text-secondary",
            dark ? "rgba(255,255,255,0.70)" : "rgba(51,65,85,0.72)",
          ),
          minRotation: 45,
          maxRotation: 45,
          align: "end",
          autoSkip: true,
          maxTicksLimit,
          font: { size: 10 },
          padding: 2,
        },
        grid: { color: grid, lineWidth: 1, drawTicks: false },
        border: { color: border },
      },
      y: {
        ticks: {
          color: cssVar(
            dark ? "--color-text-dark-primary" : "--color-text-secondary",
            dark ? "rgba(255,255,255,0.70)" : "rgba(51,65,85,0.72)",
          ),
          font: { size: 10 },
          padding: 4,
        },
        grid: { color: grid, lineWidth: 1, drawTicks: false },
        border: { color: border },
      },
    },
  };

  return (
    <section className="dark:bg-background-dark-card dark:border-background-dark-secondary w-full min-w-0 max-w-full overflow-hidden rounded-lg border bg-white shadow-[0_1px_2px_0_rgb(0_0_0_/_0.03)]">
      <div className="dark:border-background-dark-secondary/60 border-b border-border/60 px-4 py-3">
        <div className={showZoomButton ? "grid min-w-0 grid-cols-[minmax(0,1fr)_auto] items-center gap-3" : "min-w-0"}>
          <div className="min-w-0 space-y-1">
            <div className="flex min-w-0 flex-wrap items-center gap-2">
              <strong className="text-text-major dark:text-text-dark-primary text-sm font-semibold tracking-tight">
                {title}
              </strong>
              {periodLabel && <span className="rounded-md bg-sky-50 px-2 py-1 text-xs font-bold text-sky-800 dark:bg-sky-950/50 dark:text-sky-200">기간 조회</span>}
            </div>
            {headerExtra}
          </div>
          {showZoomButton && <div className="flex shrink-0 items-center gap-2">
            <span aria-hidden={!zoomed} className={`${zoomed ? "" : "invisible"} text-text-secondary dark:text-text-dark-primary/70 w-14 shrink-0 text-right text-[10px] leading-4 sm:w-auto sm:text-xs`}>좌우로 밀어 이동</span>
            <button
              type="button"
              className="min-h-11 shrink-0 rounded-lg border border-border px-3 text-xs font-semibold text-text-secondary transition-colors hover:bg-[var(--surface-hover)] active:bg-[var(--surface-hover)] disabled:opacity-50 dark:text-text-dark-primary"
              disabled={!zoomReady}
              aria-label={`${title} 그래프 ${zoomed ? "축소" : "확대"}`}
              onClick={toggleZoom}
            >{zoomed ? "− 축소" : "+ 확대"}</button>
          </div>}
        </div>
        {interactive && <div className="mt-2 flex flex-wrap items-center gap-2">
          <span className="text-text-secondary dark:text-text-dark-primary/50 hidden text-[11px] font-medium sm:inline">
            휠/핀치 확대 · Shift + 드래그 이동
          </span>
        </div>}
        {hasEstimates && <p className="mt-2 flex items-center gap-2 text-xs text-text-secondary dark:text-text-dark-primary/70">
          <span aria-hidden="true" className="w-5 border-t-2 border-dashed" style={{ borderColor: estimateColor }} />
          측정 누락 구간 추정값
        </p>}
        {periodLabel && <p className="text-text-secondary dark:text-text-dark-primary/70 mt-2 text-xs leading-5">{periodLabel}</p>}
      </div>

      <div
        style={{ height }}
        className="w-full min-w-0 max-w-full overflow-hidden px-2 py-3"
      >
        <Line
          plugins={[midnightGuides]}
          data={data}
          options={options}
          role="img"
          aria-label={`${title} 측정 그래프.${periodLabel ? ` 기간 조회: ${periodLabel}.` : ""} 마우스를 올리거나 터치하면 시각과 측정값을 확인할 수 있습니다.`}
        />
      </div>
    </section>
  );
}
