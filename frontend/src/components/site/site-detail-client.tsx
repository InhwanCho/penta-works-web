"use client";
import AnimatedDetails from "@/components/common/animated-details";

import { HospitalProfile, useHospitalProfile } from "@/components/workspace/hospital-profile";
import PressureRecovery from "./pressure-recovery";
import HospitalSection from "./hospital-section";
import PeriodDateTimePicker from "./period-date-time-picker";
import ChevronDownIcon from "@/components/icons/chevron-down-icon";
import PullToRefresh from "@/components/common/pull-to-refresh";
import HospitalDetailTabs from "./hospital-detail-tabs";
import HospitalPlanning from "@/components/workspace/hospital-planning";
import HospitalEquipmentPanel from "./hospital-equipment-panel";
import HospitalWork, { useHospitalHistory } from "@/components/workspace/hospital-work";

import { useHospitalAssets } from "@/components/workspace/hospital-assets";
import { usePlanning } from "@/components/workspace/workspace-data";
import { useImportedHospitalAssetsQuery } from "@/hooks/use-imported-hospital-assets-query";
import { useAuth } from "@/components/provider/auth-provider";
import { useQuery } from "@tanstack/react-query";
import { apiFetch, type SiteAlertSettings } from "@/lib/api";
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
  const sp = useSearchParams();
  const router = useRouter();
  const from = sp.get("from");
  const to = sp.get("to");
  const periodActive = !!(from && to);
  const activePeriod = from && to ? QUICK_PERIODS.find(period => Math.abs(quickPeriodStart(new Date(to), period).getTime() - new Date(from).getTime()) < 1000)?.label : undefined;
  const [periodStart, setPeriodStart] = useState(() => localDate(from, new Date(Date.now() - 86400000)));
  const [periodEnd, setPeriodEnd] = useState(() => localDate(to, new Date()));
  const [periodError, setPeriodError] = useState("");
  const [queryOpen, setQueryOpen] = useState(false);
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
  const { session } = useAuth();
  const detailSiteId = data?.site.siteDb ?? "";
  const profile = useHospitalProfile(detailSiteId);
  const assets = useHospitalAssets(detailSiteId);
  const importedHospitalAssets = useImportedHospitalAssetsQuery(detailSiteId, !!session);
  const planning = usePlanning();
  const history = useHospitalHistory(detailSiteId);
  const alertSettings = useQuery({queryKey:["alert-thresholds"], queryFn:()=>apiFetch<SiteAlertSettings[]>("/alerts/thresholds"), staleTime:60_000, enabled: !!session && !!data && data.monitoringConnected !== false});
  const detailLoading = !!data && (profile.isPending || assets.isPending || importedHospitalAssets.isPending || planning.isPending || history.isPending || (data.monitoringConnected !== false && alertSettings.isPending));
  const openedSite = useRef<string | null>(null);
  useLayoutEffect(() => {
    if (isLoading || detailLoading || !data || openedSite.current === slug) return;
    openedSite.current = slug;
    // Next can preserve scroll while the loading placeholder is replaced by the page.
    // Reset only on entering a hospital, not on chart filters, refetches or anchor links.
    if (!window.location.hash) scrollPageToTop();
  }, [slug, isLoading, detailLoading, data]);
  const metrics = useMemo(() => companyMetrics(data?.metricConfig), [data?.metricConfig]);
  const [selected, setSelected] = useState<MetricKey[]>(["hepres"]);
  const [mode, setMode] = useState<ViewMode>("single");
  const [focused, setFocused] = useState<MetricKey>("hepres");
  const [pickerOpen, setPickerOpen] = useState(false);
  const [metricLimitReached, setMetricLimitReached] = useState(false);
  const pickerTrigger = useRef<HTMLButtonElement>(null);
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
          setFocused(keys.includes(saved.focused) ? saved.focused : keys[0]);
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
  const currentFocus = selection.includes(focused) ? focused : selection[0];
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

  const requestedMetric = sp.get("metric");
  const chartTarget = useRef<HTMLDivElement>(null);
  const openedMetric = useRef<string | null>(null);
  useLayoutEffect(() => {
    if (!requestedMetric) {
      openedMetric.current = null;
      return;
    }
    if (!preferencesReady || isLoading || detailLoading || !data || data.monitoringConnected === false) return;
    const metric = metrics.find((item) => item.key === requestedMetric);
    const target = `${slug}:${requestedMetric}`;
    if (!metric || openedMetric.current === target) return;
    if (mode !== "single" || currentFocus !== metric.key) {
      setSelected((keys) => [metric.key, ...keys.filter((key) => key !== metric.key)].slice(0, 4));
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
  }, [requestedMetric, slug, preferencesReady, isLoading, detailLoading, data, metrics, mode, currentFocus]);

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



  if (isLoading || detailLoading) {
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

  const lastAtLabel = data.lastAt ? fmtDate(new Date(data.lastAt)) : "-";

  return (
    <PullToRefresh onRefresh={() => refetch()}>
    <main className="site-detail-page mobile-safe-inline mx-auto w-full max-w-7xl overflow-x-hidden px-3 py-3 sm:px-4 sm:py-4 lg:px-6 lg:py-5">
      <div className="hospital-dashboard-back mb-2 sm:mb-3">
        <Link
          className="text-text-secondary hover:bg-background-tertiary hover:text-text-major dark:text-text-dark-primary/70 dark:hover:bg-background-dark-secondary dark:hover:text-text-dark-primary inline-flex min-h-10 items-center justify-center gap-x-1.5 rounded-lg px-2 text-sm font-bold transition-colors"
          href={monitoringConnected ? `/?scrollTo=${encodeURIComponent(slug)}` : "/hospitals"}
        >
          <ArrowBackIconMini className="h-4 w-4" /> {monitoringConnected ? "대시보드" : "병원 목록"}
        </Link>
      </div>

      <div className="hospital-detail-card">
        <div className="site-title-row min-w-0">
          <h1 className="text-text-major dark:text-text-dark-primary text-2xl font-extrabold tracking-tight break-words">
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

      {monitoringConnected && <section className="hospital-detail-card site-chart-workspace" aria-label="측정값 그래프">
      <header className="site-chart-heading">
        <h2>측정값 그래프</h2>
        <p>{periodActive ? `${fmtDate(from).slice(0,16)} ~ ${fmtDate(to).slice(0,16)}` : "최근 측정 기록"} · {rowsDesc.length.toLocaleString()}개 측정값 표시</p>
        {rowsDesc.length > 0 && !periodActive && <small>{fmtDate(rowsDesc[rowsDesc.length - 1].date)} ~ {fmtDate(rowsDesc[0].date)}</small>}
      </header>
      <AnimatedDetails className="site-chart-query" open={queryOpen} onToggle={event => {
        if (event.target === event.currentTarget) setQueryOpen(event.currentTarget.open);
      }}>
        <summary><span>조회 조건 변경</span><span>{periodActive ? "기간 지정" : "최신 기록"} · 최대 100건</span></summary>
      <fieldset className="site-chart-query-body">
        <legend className="sr-only">그래프 조회 조건</legend>
        <p className="site-chart-field-label">조회 기간</p>
        <div role="group" aria-label="빠른 기간 조회" className="site-query-grid mt-3 flex flex-wrap gap-2">
          {QUICK_PERIODS.map(period=><button key={period.label} type="button" aria-pressed={activePeriod === period.label} onClick={()=>{
            const end = new Date();
            const start = quickPeriodStart(end, period);
            setPeriodError("");
            router.push(`/sites/${encodeURIComponent(slug)}?${new URLSearchParams({from:start.toISOString(),to:end.toISOString()})}`,{scroll:false});
          }} className={`min-h-11 whitespace-nowrap rounded-lg border px-2 text-sm font-bold disabled:opacity-50 ${activePeriod === period.label ? "border-brand-primary bg-brand-primary text-white" : "border-slate-300 bg-white text-sky-800 dark:border-slate-600 dark:bg-background-dark-secondary dark:text-sky-200"}`}>{period.label}</button>)}
        </div>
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
              onClick={() => router.push(`/sites/${encodeURIComponent(slug)}`, {scroll:false})}>
              <svg aria-hidden="true" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M4 10a8 8 0 1 1 1 7M4 4v6h6" /></svg>
              <span>기간 해제</span>
            </button>
          </div>
        </form>
        {periodError && <p role="alert" className="mt-2 text-xs text-rose-600 dark:text-rose-300">{periodError}</p>}
        {periodActive && !data.rows.length && <p className="mt-3 text-xs">해당 기간에 수집된 기록이 없습니다.</p>}
        <p className="text-text-secondary mt-2 text-[11px]">한국 시간 기준입니다. 기간을 지정하면 해당 기간에서 최대 100건을 고르게 추려 모든 그래프에 동일하게 적용합니다.</p>
      </fieldset>
      </AnimatedDetails>

      <div className="site-chart-toolbar" aria-label="그래프 보기 설정">
        <p className="site-chart-field-label">그래프 배치</p>
        <div className="flex flex-wrap items-center justify-between gap-2">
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
                onClick={() => setMode(item.key)}
                className={mode === item.key ? "is-active" : ""}
              >
                <span className={`chart-layout-icon chart-layout-${item.key}`} aria-hidden="true"><i /><i /><i /><i /></span>
                {item.label}
              </button>
            ))}
          </div>
          <button
            ref={pickerTrigger}
            type="button"
            onClick={() => {
              setMetricLimitReached(false);
              setPickerOpen((open) => !open);
            }}
            aria-expanded={pickerOpen}
            aria-controls="metric-picker"
            className="inline-flex min-h-11 max-w-full items-center gap-2 rounded-lg border border-slate-200 bg-white px-3 text-left text-sm font-bold text-text-major transition-colors hover:bg-slate-50 active:bg-slate-100 aria-expanded:border-slate-300 aria-expanded:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-text-dark-primary dark:hover:bg-slate-800 dark:active:bg-slate-800 dark:aria-expanded:bg-slate-800"
          >
            <span>측정항목</span>
            <span className="rounded-full bg-slate-100 px-2 py-0.5 text-xs tabular-nums text-slate-600 dark:bg-slate-700 dark:text-slate-200">
              {selection.length}/4
            </span>
            <ChevronDownIcon className={`h-4 w-4 shrink-0 text-slate-500 transition-transform duration-200 motion-reduce:transition-none dark:text-slate-300 ${pickerOpen ? "rotate-180" : ""}`} />
          </button>
        </div>
        <div
          id="metric-picker"
          inert={!pickerOpen}
          className={`grid transition-[grid-template-rows,opacity] duration-200 ease-in-out motion-reduce:transition-none ${pickerOpen ? "grid-rows-[1fr] opacity-100" : "grid-rows-[0fr] opacity-0"}`}
        >
          <div className="min-h-0 overflow-hidden">
            <div className="mt-3 border-t pt-3">
              <div className="grid grid-cols-1 gap-2 min-[360px]:grid-cols-2 sm:grid-cols-3 lg:grid-cols-4">
                {metrics.map((metric) => {
                  const active = selection.includes(metric.key);
                  return (
                    <button
                      key={metric.key}
                      type="button"
                      aria-pressed={active}
                      disabled={active && selection.length === 1}
                      onClick={() => toggleMetric(metric.key)}
                      className={`min-h-11 min-w-0 rounded-lg border px-3 py-2 text-left text-sm break-words disabled:opacity-50 ${active ? "border-brand-primary bg-brand-primary text-white" : "dark:bg-background-dark-secondary"}`}
                    >
                      {active ? "✓ " : "+ "}
                      {metricTitle(metric)}
                    </button>
                  );
                })}
              </div>
              {metricLimitReached && selection.length === 4 && (
                <p role="status" className="mt-2 text-sm text-amber-800 dark:text-amber-300">
                  최대 4개까지 선택할 수 있습니다. 다른 항목을 추가하려면 선택한 항목을 하나 해제하세요.
                </p>
              )}
              <button
                type="button"
                onClick={() => {
                  setMetricLimitReached(false);
                  pickerTrigger.current?.focus({ preventScroll: true });
                  setPickerOpen(false);
                }}
                className="bg-brand-primary mt-3 min-h-11 w-full rounded-lg px-3 text-sm font-bold text-white"
              >
                선택 완료 · 차트 보기
              </button>
            </div>
          </div>
        </div>
        <p className="site-chart-mode-hint">{mode === "single" ? "아래에서 선택한 항목 하나를 큰 그래프로 봅니다." : mode === "grid" ? "선택한 항목을 작은 그래프로 나란히 봅니다." : "선택한 항목을 큰 그래프로 위에서 아래로 봅니다."}</p>
        {mode === "single" && <div
          className="site-chart-focus-items"
          role="group"
          aria-label="크게 볼 측정항목"
        >
          {selection.map((key) => {
            const metric = metrics.find((item) => item.key === key)!;
            return (
              <button
                key={key}
                type="button"
                onClick={() => {
                  setFocused(key);
                  setMode("single");
                }}
                aria-pressed={mode === "single" && currentFocus === key}
                className={`min-h-11 max-w-full rounded-md border px-3 py-1 text-sm break-words ${mode === "single" && currentFocus === key ? "bg-brand-primary font-bold text-white" : ""}`}
              >
                {metricTitle(metric)}
              </button>
            );
          })}
        </div>}
      </div>

      <div
        id="measurement-chart"
        ref={chartTarget}
        aria-busy={isFetching}
        style={{ scrollMarginTop: "calc(68px + env(safe-area-inset-top, 0px))" }}
        className={
          mode === "grid"
            ? "relative grid min-w-0 grid-cols-1 gap-3 min-[360px]:grid-cols-2"
            : "relative grid min-w-0 grid-cols-1 gap-3"
        }
      >
        {isPlaceholderData && <div className="absolute inset-0 z-10 grid place-items-center rounded-lg bg-white/85 dark:bg-background-dark-card/85" role="status" aria-live="polite">
          <span className="inline-flex items-center gap-2 text-sm"><CircleLoader size="xs" inline />조회 중…</span>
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
                  title={metricTitle(metric)}
                  zoomControls={mode === "single"}
                  headerExtra={<div className="site-chart-reading"><span>{periodActive ? "기간 마지막 값" : "최신 값"} <strong>{formatMetricMeasurement(rowsDesc[0]?.[metric.key], metric.unit)}</strong></span>{mode !== "single" && <button type="button" aria-label={`${metricTitle(metric)} 크게 보기`} onClick={() => { setFocused(metric.key); setMode("single"); }}>크게 보기</button>}</div>}
                  showMidnightGuides={periodActive}
                  points={points}
                  series={[{ key: metric.key, name: metricTitle(metric) }]}
                  height={mode === "grid" ? 190 : 280}
                  interactive={false}
                />
              ) : (
                <div className="dark:bg-background-dark-card rounded-lg border bg-white p-4 text-sm">
                  <div className="flex flex-wrap items-center gap-2"><h2 className="font-bold">{metricTitle(metric)}</h2>{chartPeriodLabel && <span className="rounded-md bg-sky-50 px-2 py-1 text-xs font-bold text-sky-800 dark:bg-sky-950/50 dark:text-sky-200">기간 조회</span>}</div>
                  {chartPeriodLabel && <p className="text-text-secondary mt-2 text-xs leading-5">{chartPeriodLabel}</p>}
                  <p className="mt-2">선택한 기간에 측정된 값이 없습니다.</p>
                </div>
              )}
              {metric.key === "hepres" && <PressureRecovery slug={slug} site={detailSiteId} until={periodActive ? to : null} />}
            </div>
          ))}
      </div>
      </section>}
      </HospitalDetailTabs>
    </main>
    </PullToRefresh>
  );
}
