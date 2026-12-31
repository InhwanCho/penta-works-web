"use client";
import { useMobileWorkspace } from "@/hooks/use-mobile-workspace";
import "./site-measurements.css";

import { HospitalProfile } from "@/components/workspace/hospital-profile";
import HospitalSection from "./hospital-section";
import PeriodDateTimePicker from "./period-date-time-picker";
import PullToRefresh from "@/components/common/pull-to-refresh";
import HospitalDetailTabs from "./hospital-detail-tabs";
import HospitalPlanning from "@/components/workspace/hospital-planning";
import HospitalEquipmentPanel from "./hospital-equipment-panel";
import HospitalWork from "@/components/workspace/hospital-work";

import type { TimeSeriesPoint } from "@/components/charts/time-series-lines";
import { ArrowBackIconMini } from "@/components/icons/arrow-back-icon";
import CircleLoader from "@/components/icons/circle-loader";
import PageLoader from "@/components/common/page-loader";
import { scrollPageToTop } from "@/components/common/route-scroll-reset";
import SiteAlertSummary from "@/components/site/site-alert-summary";
import { useSiteDetailQuery } from "@/hooks/use-site-detail-query";
import { fmtDate, fmtTime } from "@/lib/format";
import { formatMetricMeasurement, isUnmeasuredMetricValue, METRICS, type MetricDef, type MetricKey } from "@/lib/metrics";
import dynamic from "next/dynamic";
import Link from "@/components/common/app-link";
import { useSearchParams, useRouter } from "next/navigation";
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { companyMetrics } from "@/lib/company-metrics";

const TimeSeriesLines = dynamic(
  () =>
    import("@/components/charts/time-series-lines").then(
      (m) => m.TimeSeriesLines,
    ),
  {
    ssr: false,
    loading: () => (
      <div className="flex min-h-64 items-center justify-center"><CircleLoader size="s" inline /></div>
    ),
  },
);

const QUICK_PERIODS = [
  { label: "3일", days: 3 }, { label: "1주", weeks: 1 }, { label: "2주", weeks: 2 },
  { label: "3주", weeks: 3 }, { label: "1달", months: 1 }, { label: "2달", months: 2 },
];
function quickPeriodStart(end: Date, period: { days?: number; weeks?: number; months?: number }) {
  const start = new Date(end.getTime() + 9*60*60*1000);
  if (period.months) {
    const day = start.getUTCDate();
    start.setUTCDate(1);
    start.setUTCMonth(start.getUTCMonth()-period.months);
    const lastDay = new Date(Date.UTC(start.getUTCFullYear(),start.getUTCMonth()+1,0)).getUTCDate();
    start.setUTCDate(Math.min(day,lastDay));
  } else start.setUTCDate(start.getUTCDate() - (period.days ?? 7 * (period.weeks ?? 1)));
  start.setTime(start.getTime()-9*60*60*1000);
  return start;
}

type ViewMode = "single" | "grid" | "list";
const MODES: { key: ViewMode; label: string }[] = [
  { key: "single", label: "하나씩" },
  { key: "grid", label: "모아 보기" },
  { key: "list", label: "세로 보기" },
];

function metricTitle(metric: MetricDef) {
  return `${metric.label ?? metric.code}${metric.unit ? ` (${metric.unit})` : ""}`;
}

function toPointNumber(v: number | null | undefined): number | null {
  return typeof v === "number" && Number.isFinite(v) && !isUnmeasuredMetricValue(v) ? v : null;
}

function localDate(value: string | null, fallback: Date) {
  const date = value ? new Date(value) : fallback;
  if (!Number.isFinite(date.getTime())) return "";
  return new Intl.DateTimeFormat("sv-SE", {timeZone:"Asia/Seoul", year:"numeric", month:"2-digit", day:"2-digit"}).format(date);
}

export default function SiteDetailClient({ slug }: { slug: string }) {
  const mobile = useMobileWorkspace();
  const sp = useSearchParams();
  const router = useRouter();
  const from = sp.get("from");
  const to = sp.get("to");
  const periodActive = !!(from && to);
  const activePeriod = from && to ? QUICK_PERIODS.find(period => Math.abs(quickPeriodStart(new Date(to), period).getTime() - new Date(from).getTime()) < 1000)?.label : undefined;
  const [periodStart, setPeriodStart] = useState(() => localDate(from, new Date(Date.now() - 86400000)));
  const [periodEnd, setPeriodEnd] = useState(() => localDate(to, new Date()));
  const [periodError, setPeriodError] = useState("");
  const [customOpen, setCustomOpen] = useState(false);
  useEffect(() => {
    if (from && to) {
      setPeriodStart(localDate(from, new Date()));
      setPeriodEnd(localDate(to, new Date()));
    }
    setPeriodError("");
  }, [from, to]);
  const { data, isLoading, error, refetch, isFetching, isPlaceholderData, dataUpdatedAt } = useSiteDetailQuery(
    slug,
    from,
    to,
  );
  const openedSite = useRef<string | null>(null);
  useLayoutEffect(() => {
    if (isLoading || !data || openedSite.current === slug) return;
    openedSite.current = slug;
    // Next can preserve scroll while the loading placeholder is replaced by the page.
    // Reset only on entering a hospital, not on chart filters, refetches or anchor links.
    if (!window.location.hash) scrollPageToTop();
  }, [slug, isLoading, data]);
  const metrics = useMemo(() => companyMetrics(data?.metricConfig), [data?.metricConfig]);
  const [selected, setSelected] = useState<MetricKey[]>(["hepres"]);
  const [mode, setMode] = useState<ViewMode>("single");
  const [focused, setFocused] = useState<MetricKey>("hepres");
  const [metricLimitReached, setMetricLimitReached] = useState(false);
  const [loadedKey, setLoadedKey] = useState("");
  const hospitalKey = /^\d{1,3}$/.test(slug) ? slug.padStart(3, "0") : slug;
  const preferencesKey = `detail-chart-preferences:${hospitalKey}`;
  const preferencesReady = loadedKey === preferencesKey;
  useEffect(() => {
    setSelected(["hepres"]);
    setFocused("hepres");
    setMode("single");
    try {
      const saved = JSON.parse(
        localStorage.getItem(preferencesKey) ?? "null",
      );
      if (saved) {
        const keys = Array.isArray(saved.selected)
          ? [
              ...new Set<MetricKey>(
                saved.selected.filter((key: MetricKey) =>
                  METRICS.some((m) => m.key === key),
                ),
              ),
            ].slice(0, 4)
          : [];
        // Retire the old paired default once. Later manual selections stay intact.
        if (!saved.pressureOnlyDefault && keys.includes("hepres") && keys.includes("heleve") &&
            !(saved.mode === "single" && saved.focused === "heleve")) {
          keys.splice(keys.indexOf("heleve"), 1);
        }
        if (keys.length) {
          setSelected(keys);
          setFocused(METRICS.some(m => m.key === saved.focused) ? saved.focused : keys[0]);
        }
        if (MODES.some((item) => item.key === saved.mode)) setMode(saved.mode);
      }
    } catch {
      /* 저장소를 사용할 수 없으면 기본 설정을 사용합니다. */
    }
    setLoadedKey(preferencesKey);
  }, [preferencesKey]);
  useEffect(() => {
    if (!preferencesReady) return;
    try {
      localStorage.setItem(
        preferencesKey,
        JSON.stringify({ selected, focused, mode, pressureOnlyDefault: true }),
      );
    } catch {
      /* 저장 실패가 차트 조작을 막지 않도록 합니다. */
    }
  }, [selected, focused, mode, preferencesReady, preferencesKey]);
  const selection = useMemo(() => {
    const available = selected.filter((key) => metrics.some((metric) => metric.key === key));
    return available.length ? available : metrics.slice(0, 1).map((metric) => metric.key);
  }, [metrics, selected]);
  const singleMode = mode === "single";
  const currentFocus = (singleMode ? metrics.some(m => m.key === focused) : selection.includes(focused))
    ? focused : selection[0];
  const visibleKeys = mode === "single" ? [currentFocus] : selection;
  const visibleMetrics = visibleKeys.flatMap((key) =>
    metrics.filter((m) => m.key === key),
  );

  useEffect(() => {
    if (!data || !metrics.length) return;
    if (selected.length !== selection.length || selected.some((key, index) => key !== selection[index])) {
      setSelected(selection);
    }
    if (focused !== currentFocus) setFocused(currentFocus);
  }, [currentFocus, data, focused, metrics.length, selected, selection]);

  const chartLayout = mode === "grid" && visibleMetrics.length === 1 ? "single" : mode;
  const requestedMetric = sp.get("metric");
  const chartTarget = useRef<HTMLDivElement>(null);
  const openedMetric = useRef<string | null>(null);
  useLayoutEffect(() => {
    if (!requestedMetric) {
      openedMetric.current = null;
      return;
    }
    if (!preferencesReady || isLoading || !data || data.monitoringConnected === false) return;
    const metric = metrics.find((item) => item.key === requestedMetric);
    const target = `${slug}:${requestedMetric}`;
    if (!metric || openedMetric.current === target) return;
    if (mode !== "single" || currentFocus !== metric.key) {
      setFocused(metric.key);
      setMode("single");
      return;
    }
    const frame = requestAnimationFrame(() => {
      if (!chartTarget.current) return;
      chartTarget.current.scrollIntoView({ block: "start" });
      openedMetric.current = target;
    });
    return () => cancelAnimationFrame(frame);
  }, [requestedMetric, slug, preferencesReady, isLoading, data, metrics, mode, currentFocus]);

  const toggleMetric = (key: MetricKey) => {
    if (selection.includes(key)) {
      const next = selection.filter((item) => item !== key);
      if (!next.length) return;
      setMetricLimitReached(false);
      setSelected(next);
      if (focused === key) setFocused(next[0]);
    } else if (selection.length < 4) {
      setSelected([...selection, key]);
      setFocused(key);
    } else {
      setMetricLimitReached(true);
    }
  };



  if (isLoading) {
    return (
      <PageLoader as="main" />
    );
  }

  if (!data) {
    return (
      <main className="mx-auto w-full max-w-7xl px-3 py-4 sm:px-4 lg:px-6">
        <div className="rounded-lg border border-red-200 bg-red-50/60 p-4 text-sm font-medium text-red-700 dark:border-red-900/40 dark:bg-red-950/30 dark:text-red-300">
          {error instanceof Error ? error.message : "데이터를 불러오지 못했습니다. 다시 시도해주세요."}
          <Link href={`/sites/${encodeURIComponent(slug)}`} className="ml-2 inline-flex min-h-11 items-center underline">최신 기록 보기</Link>
          <button
            type="button"
            onClick={() => refetch()}
            disabled={isFetching}
            className="ml-2 min-h-11 rounded-lg border px-3"
          >
            다시 시도
          </button>
        </div>
      </main>
    );
  }

  const monitoringConnected = data.monitoringConnected ?? true;
  const monitoringSiteId = data.monitoringSiteId || data.site.siteDb;
  const rowsDesc = data.rows; // desc
  const chartPeriodLabel = periodActive ? `${fmtDate(from).slice(0,16)} ~ ${fmtDate(to).slice(0,16)} · ${rowsDesc.length}건` : undefined;
  const points: TimeSeriesPoint[] = rowsDesc
    .slice()
    .reverse()
    .map((r) => {
      const d = r.date ? new Date(r.date) : null;
      return {
        t: d ? fmtTime(d) : "-",
        at: d ? fmtDate(d) : "-",
        timeMs: d?.getTime(),
        ...Object.fromEntries(
          visibleKeys.map((key) => [key, toPointNumber(r[key])]),
        ),
      };
    });

  function resetPeriod() {
    setCustomOpen(false);
    setPeriodError("");
    router.push(`/sites/${encodeURIComponent(slug)}`, { scroll: false });
  }
  function applyQuickPeriod(period: typeof QUICK_PERIODS[number]) {
    const end = new Date();
    const start = quickPeriodStart(end, period);
    setCustomOpen(false);
    setPeriodError("");
    router.push(`/sites/${encodeURIComponent(slug)}?${new URLSearchParams({from:start.toISOString(),to:end.toISOString()})}`, {scroll:false});
  }
  const periodForm = <>
    <form className="site-period-form mt-3 grid gap-2 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto] lg:items-end" onSubmit={event => {
      event.preventDefault();
      // Include both selected calendar days in Korean local time.
      const inputs = new FormData(event.currentTarget);
      const start = new Date(`${inputs.get("periodStart")}T00:00:00.000+09:00`);
      const end = new Date(`${inputs.get("periodEnd")}T23:59:59.999+09:00`);
      if (!Number.isFinite(start.getTime()) || !Number.isFinite(end.getTime()) || start >= end) {
        setPeriodError("종료일은 시작일과 같거나 이후여야 합니다."); return;
      }
      setPeriodError("");
      setCustomOpen(false);
      const nextFrom = start.toISOString(), nextTo = end.toISOString();
      if (from === nextFrom && to === nextTo) void refetch();
      else router.push(`/sites/${encodeURIComponent(slug)}?${new URLSearchParams({from:nextFrom, to:nextTo})}`, {scroll:false});
    }}>
      <PeriodDateTimePicker label="시작일" name="periodStart" value={periodStart} onChange={setPeriodStart} />
      <PeriodDateTimePicker label="종료일" name="periodEnd" value={periodEnd} onChange={setPeriodEnd} />
      <div className="site-period-actions">
        <button type="submit" className="site-period-submit">
          {isPlaceholderData ? <CircleLoader size="xs" inline /> : <svg aria-hidden="true" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round"><circle cx="10.5" cy="10.5" r="6.5" /><path d="m16 16 4.5 4.5" /></svg>}
          <span>기간 조회</span>
        </button>
        <button type="button" className="site-period-reset" disabled={!periodActive} aria-label="기간 해제 · 최신 100건"
          onClick={resetPeriod}>
          <svg aria-hidden="true" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M4 10a8 8 0 1 1 1 7M4 4v6h6" /></svg>
          <span>기간 해제</span>
        </button>
      </div>
    </form>
    {periodError && <p role="alert" className="mt-2 text-xs text-rose-600 dark:text-rose-300">{periodError}</p>}
    {periodActive && !data.rows.length && <p className="mt-3 text-xs">해당 기간에 수집된 기록이 없습니다.</p>}
  </>;
  const modeButtons = (
    <div
      className="site-chart-modes"
      role="group"
      aria-label="보기 모드"
    >
      {MODES.map((item) => (
        <button
          key={item.key}
          type="button"
          aria-pressed={mode === item.key}
          onClick={() => { setMetricLimitReached(false); setMode(item.key); }}
          className={mode === item.key ? "is-active" : ""}
        >
          <span className={`chart-layout-icon chart-layout-${item.key}`} aria-hidden="true"><i /><i /><i /><i /></span>
          {item.label}
        </button>
      ))}
    </div>
  );
  const customPeriod = periodActive && !activePeriod;
  const lastAtLabel = data.lastAt ? fmtDate(new Date(data.lastAt)) : "-";

  return (
    <PullToRefresh onRefresh={() => refetch()}>
    <main className="site-detail-page mobile-safe-inline mx-auto w-full max-w-7xl overflow-x-hidden px-3 py-3 sm:px-4 sm:py-4 lg:px-6 lg:py-5">
      <div className="hospital-detail-card">
        <div className="site-title-row min-w-0">
          <Link
            className="hidden size-10 shrink-0 items-center justify-center rounded-lg hover:bg-background-tertiary lg:inline-flex"
            href={monitoringConnected ? `/?scrollTo=${encodeURIComponent(slug)}` : "/hospitals"}
            aria-label={monitoringConnected ? "대시보드로 돌아가기" : "병원 목록으로 돌아가기"}
          >
            <ArrowBackIconMini className="h-5 w-5" />
          </Link>
          <h1 className="mr-auto text-text-major dark:text-text-dark-primary text-2xl font-extrabold tracking-tight break-words">
            {data.site.name || "-"}
          </h1>
          <small className="site-last-queried">최신 조회 {dataUpdatedAt ? new Date(dataUpdatedAt).toLocaleTimeString("ko-KR", { hour12: false, timeZone: "Asia/Seoul" }) : "-"}</small>
        </div>
      </div>

      <HospitalDetailTabs key={slug} monitoringConnected={monitoringConnected} history={<section id="hospital-history" aria-label="병원 정비이력"><HospitalWork siteId={data.site.siteDb} /></section>} management={<>
      <HospitalSection key={`${slug}-info`} title="병원 정보" anchor="hospital-info" allScreens defaultOpen>
        <div className="hospital-detail-card">
        {monitoringConnected && <div className="text-text-secondary dark:text-text-dark-primary/60 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm">
          <span>
            최신 수집
            <span className="text-text-major dark:text-text-dark-primary/80 ml-1 font-medium tabular-nums">
              {lastAtLabel}
            </span>
          </span>
        </div>}
        <HospitalProfile siteId={data.site.siteDb} />
        </div>
      </HospitalSection>

      {monitoringConnected && <HospitalSection key={`${slug}-alerts`} title="내 알림 기준" anchor="hospital-alert-summary" allScreens>
        <SiteAlertSummary siteId={monitoringSiteId} names={Object.fromEntries(metrics.map(metric=>[metric.key,metric.label ?? metric.code]))} />
      </HospitalSection>}

      <HospitalSection key={`${slug}-equipment`} title="장비·부품" anchor="hospital-equipment" allScreens>
        <HospitalEquipmentPanel siteId={data.site.siteDb} returnPath={`/sites/${encodeURIComponent(slug)}`} />
      </HospitalSection>
      <HospitalSection key={`${slug}-plan`} title="점검 주기·지정일" anchor="inspection-plan" allScreens>
        <HospitalPlanning siteId={data.site.siteDb} />
      </HospitalSection>

      </>}>

      {monitoringConnected && <section className="site-measurements" aria-label="측정값 그래프">
        <div className="site-periods" role="group" aria-label="조회 기간">
          <button type="button" aria-pressed={!customOpen && !periodActive} onClick={resetPeriod}>최신</button>
          {QUICK_PERIODS.map(period => (
            <button key={period.label} type="button" aria-pressed={!customOpen && activePeriod === period.label}
              onClick={() => applyQuickPeriod(period)}>{period.label}</button>
          ))}
          <button type="button" aria-pressed={customOpen || customPeriod} aria-expanded={customOpen}
            onClick={() => setCustomOpen(open => !open)}>직접</button>
        </div>
        {modeButtons}
        {customOpen && <div className="site-chart-query-body">{periodForm}</div>}
        <div className="site-metric-label">
          <strong>측정항목</strong>
          {!singleMode && <span>{selection.length} / 4 선택</span>}
          {mobile && metrics.length > 4 && <small>좌우로 밀기 ↔</small>}
        </div>
        <div className="site-metric-options" role="group" aria-label="측정항목">
          {metrics.map(metric => {
            const active = singleMode ? currentFocus === metric.key : selection.includes(metric.key);
            return <button key={metric.key} type="button" aria-pressed={active}
              disabled={!singleMode && active && selection.length === 1}
              onClick={() => singleMode ? setFocused(metric.key) : toggleMetric(metric.key)}>
              {!singleMode && <span aria-hidden="true">{active ? "✓" : "+"}</span>}
              {metric.label ?? metric.code}
            </button>;
          })}
        </div>
        {!singleMode && metricLimitReached && <p role="status" className="col-span-full mb-2 text-xs">최대 4개까지 선택할 수 있습니다. 선택한 항목을 먼저 해제해 주세요.</p>}
      <div
        id="measurement-chart"
        ref={chartTarget}
        aria-busy={isFetching}
        style={{ scrollMarginTop: "calc(68px + env(safe-area-inset-top, 0px))" }}
        className={
          chartLayout === "grid"
            ? "relative grid min-w-0 grid-cols-2 gap-2 lg:gap-3"
            : "relative grid min-w-0 grid-cols-1 gap-3"
        }
      >
        {isPlaceholderData && <div className="absolute inset-0 z-10 grid place-items-center rounded-lg bg-white/85 dark:bg-background-dark-card/85">
          <CircleLoader size="lg" inline label="측정 이력 조회 중" />
        </div>}
        {points.length === 0 && (
          <div className="text-text-secondary dark:border-background-dark-secondary dark:bg-background-dark-card dark:text-text-dark-primary/60 rounded-lg border bg-white p-5 text-sm">
            표시할 데이터가 없습니다.
          </div>
        )}

        {points.length > 0 &&
          visibleMetrics.map((metric) => (
            <div
              key={metric.key}
              className="min-w-0 touch-pan-y"
            >
              {points.some((point) => point[metric.key] != null) ? (
                <TimeSeriesLines
                  key={`${slug}:${from}:${to}:${mode}:${metric.key}`}
                  layout={mobile ? chartLayout : "desktop"}
                  title={mobile ? metric.label ?? metric.code : metricTitle(metric)}
                  headerExtra={
                    <strong className="site-plot-reading">
                      {formatMetricMeasurement(rowsDesc[0]?.[metric.key])} <small>{metric.unit}</small>
                    </strong>
                  }
                  showMidnightGuides={periodActive}
                  points={points}
                  series={[{ key: metric.key, name: metricTitle(metric) }]}
                  height={mobile ? { single: 246, grid: 105, list: 152 }[chartLayout] : chartLayout === "grid" ? 190 : 280}
                />
              ) : (
                <div className="dark:bg-background-dark-card rounded-lg border bg-white p-4 text-sm">
                  <div className="flex flex-wrap items-center gap-2"><h2 className="font-bold">{metricTitle(metric)}</h2>{chartPeriodLabel && <span className="rounded-md bg-sky-50 px-2 py-1 text-xs font-bold text-sky-800 dark:bg-sky-950/50 dark:text-sky-200">기간 조회</span>}</div>
                  {chartPeriodLabel && <p className="text-text-secondary mt-2 text-xs leading-5">{chartPeriodLabel}</p>}
                  <p className="mt-2">선택한 기간에 측정된 값이 없습니다.</p>
                </div>
              )}
            </div>
          ))}
      </div>
      {rowsDesc.length > 0 && <p className="site-plot-range">
        {fmtDate(from || rowsDesc[rowsDesc.length - 1].date).slice(5,16)} – {fmtDate(to || rowsDesc[0].date).slice(5,16)} · {rowsDesc.length}건
      </p>}
      </section>}
      </HospitalDetailTabs>
    </main>
    </PullToRefresh>
  );
}
