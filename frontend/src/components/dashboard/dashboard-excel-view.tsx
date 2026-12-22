"use client";
import { useDismissPanel } from "@/components/common/use-dismiss-panel";
import {useOperatingHours,nextMonitoringLabel} from "@/lib/site-operating-hours";

import type { CtrlRange, SiteRow } from "@/hooks/use-dashboard-query";
import { formatMetricMeasurement, isMetricOutOfRange, isUnmeasuredMetricValue, type MetricDef } from "@/lib/metrics";
import Link from "@/components/common/app-link";
import type { CompanyMetric } from "@/lib/company-metrics";
import CollectionStatus, { collectionMissing } from "./collection-status";
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";

/**
 * 고정(freeze) 열: 병원명.
 *
 * table-layout: auto 에서는 내용 길이가 열 너비를 결정하므로 병원명은
 * 고정 너비 래퍼로 감싸 가로 스크롤 중에도 첫 열 너비를 유지합니다.
 * 모바일에서는 큰글씨 모드에서도 여백이 함께 커지지 않도록 px 단위를 씁니다.
 */
const COL_NAME =
  "w-[80px] min-w-[80px] max-w-[80px] sm:w-[130px] lg:w-[190px] sm:min-w-[130px] lg:min-w-[190px] sm:max-w-[130px] lg:max-w-[190px]";
const COL_NAME_INNER = "block w-[74px] truncate sm:w-[118px] lg:w-[166px]";

/**
 * z-index 레이어링
 * 코너셀(40) > 헤더행(30) > 고정열(20) > 일반셀(기본)
 */
const Z_CORNER = "z-40";
const Z_HEAD = "z-30";
const Z_FIXED = "z-20";

/** 셀 공통 보더. border-collapse 대신 border-separate 를 쓰므로 셀마다 지정합니다. */
const CELL_BORDER = "dark:border-background-dark-secondary border-b border-r";

// Status text follows the measured column width without contributing to it.
const METRIC_STATUS = "block truncate text-[9px] leading-tight [contain:inline-size] lg:text-[10px]";
const SHORT_METRIC_STATUS: Record<string, string> = {
  "기준 초과": "초과",
  "측정 누락": "누락",
  "평균 위에서 상승": "상승",
  "교체 후 안정화 중": "안정화",
};

/** sticky 셀은 반드시 불투명 배경이어야 아래 셀이 비치지 않습니다. */
const HEAD_BG = "bg-[#dce9f2] lg:bg-[#eaf0f4] dark:bg-[#294454] dark:lg:bg-[#253b48]";
const FIXED_BG =
  "bg-white group-hover:bg-[var(--monitor-row-hover,var(--surface-hover))] group-active:bg-[var(--surface-hover)] dark:bg-background-dark-card dark:group-hover:bg-[var(--monitor-row-hover,var(--surface-hover))] dark:group-active:bg-[var(--surface-hover)]";

function parseIso(iso: string | null) {
  if (!iso) return null;
  const ms = Date.parse(iso);
  if (Number.isNaN(ms)) return null;
  return new Date(ms);
}

function fmtYmd(d: Date | null) {
  if (!d) return "-";
  const yyyy = d.getFullYear();
  const mm = String(d.getMonth() + 1).padStart(2, "0");
  const dd = String(d.getDate()).padStart(2, "0");
  return `${yyyy}-${mm}-${dd}`;
}

function fmtHms(d: Date | null) {
  if (!d) return "-";
  const hh = String(d.getHours()).padStart(2, "0");
  const mi = String(d.getMinutes()).padStart(2, "0");
  const ss = String(d.getSeconds()).padStart(2, "0");
  return `${hh}:${mi}:${ss}`;
}

function fmtNum(v: number | null | undefined) {
  if (v == null || Number.isNaN(v)) return "-";
  // 원본 mrtb 값은 소수점 3자리까지 있습니다 (예: recosi 3.743, hepres 0.912).
  // 전체 데이터를 살펴보는 화면이므로 반올림으로 정보를 잃지 않게 3자리까지 유지합니다.
  return v.toLocaleString("ko-KR", { maximumFractionDigits: 3 });
}

function metricSubLabel(label: string | null, unit: string | null) {
  if (!label) return null;
  return unit ? `${label} (${unit})` : label;
}

export default function DashboardExcelView({
  rows,
  ctrl,
  metrics,
  columns,
  onOpenAlertSettings,
  selectedMetric,
  onInspectMetric,
  onResetFilters,
  emptyMessage,
  statusLabel,
}: {
  statusLabel: string;
  emptyMessage: string;
  onResetFilters: () => void;
  rows: SiteRow[];
  ctrl: Record<string, CtrlRange>;
  metrics: MetricDef[];
  columns: CompanyMetric[];
  selectedMetric: {siteId:string;metricKey:string} | null;
  onInspectMetric: (row: SiteRow, metric: MetricDef) => void;
  onOpenAlertSettings: (siteId: string, metricKey?: string) => void;
}) {
  const operatingHours=useOperatingHours();
  const [selectedCell, setSelectedCell] = useState<{
    key: string;
    hospital: string;
    column: string;
  } | null>(null);
  const helpRef = useRef<HTMLDetailsElement>(null);
  useDismissPanel(helpRef);
  const headerScrollRef = useRef<HTMLDivElement>(null);
  const bodyScrollRef = useRef<HTMLDivElement>(null);
  // Widths are positional, so a reordered table must be measured again.
  const layoutKey = columns.map(column => column.key).join(",");
  const [layout, setLayout] = useState({key: "", widths: [] as number[]});
  const columnWidths = layout.key === layoutKey ? layout.widths : [];
  useLayoutEffect(() => {
    const header = headerScrollRef.current;
    const body = bodyScrollRef.current;
    if (!header || !body) return;
    const measure = () => {
      const heads = header.querySelectorAll("th");
      const cells = body.querySelector("tbody tr")?.children;
      if (!cells || heads.length !== cells.length) return;
      const widths = Array.from(heads, (head, index) => {
        if (index > 0 && columns[index - 1]?.key === "lastAt" && window.innerWidth < 1024) {
          const cell = cells[index];
          const style = getComputedStyle(cell);
          const textWidth = Array.from(cell.children).reduce((sum, child) => sum + child.getBoundingClientRect().width, 0);
          return Math.ceil(Math.max(72, textWidth + parseFloat(style.paddingLeft) + parseFloat(style.paddingRight) + 4));
        }
        return Math.ceil(Math.max(head.getBoundingClientRect().width, cells[index].getBoundingClientRect().width));
      });
      setLayout(previous => previous.key === layoutKey && previous.widths.every((width, index) => width === widths[index]) && previous.widths.length === widths.length ? previous : {key: layoutKey, widths});
    };
    const observer = new ResizeObserver(measure);
    observer.observe(header);
    observer.observe(body);
    measure();
    const resize = () => setLayout({key: "", widths: []});
    window.addEventListener("resize", resize);
    return () => { observer.disconnect(); window.removeEventListener("resize", resize); };
  }, [columns, rows, columnWidths.length, layoutKey]);
  const syncScroll = (source: HTMLDivElement, target: HTMLDivElement | null) => {
    if (target && target.scrollLeft !== source.scrollLeft) target.scrollLeft = source.scrollLeft;
  };
  const tableStyle = columnWidths.length === columns.length + 1
    ? { width: columnWidths.reduce((sum, width) => sum + width, 0), minWidth: "100%", tableLayout: "fixed" as const }
    : { minWidth: 80 + columns.length * 64 };
  const columnGroup = columnWidths.length === columns.length + 1
    ? <colgroup>{columnWidths.map((width, index) => <col key={index} style={{width}} />)}</colgroup> : null;

  const selectionTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const selectMetric = (cell: HTMLTableCellElement, row: SiteRow, metric: MetricDef) => {
    // Reveal only the portion hidden behind the sticky hospital column.
    const body = bodyScrollRef.current;
    const fixed = cell.closest("tr")?.cells[0];
    if (body && fixed) {
      const overlap = fixed.getBoundingClientRect().right - cell.getBoundingClientRect().left;
      if (overlap > 0) body.scrollLeft -= Math.ceil(overlap);
    }
    setSelectedCell(null);
    onInspectMetric(row, metric);
  };

  const selectCell = (row: SiteRow, column: string) => {
    if (selectionTimer.current) clearTimeout(selectionTimer.current);
    setSelectedCell({
      key: `${row.siteDb}:${column}`,
      hospital: row.name ?? "병원명 없음",
      column,
    });
    selectionTimer.current = setTimeout(() => setSelectedCell(null), 3000);
  };

  useEffect(
    () => () => {
      if (selectionTimer.current) clearTimeout(selectionTimer.current);
    },
    [],
  );

  return (
    <section className="relative flex min-h-0 flex-[0_1_auto] flex-col border-b border-slate-200/80 bg-white sm:rounded-2xl sm:border dark:border-white/8 dark:bg-background-dark-card">
      <div className="dashboard-table-heading hidden shrink-0 items-center gap-3 border-b border-slate-200 px-5 lg:flex dark:border-white/10">
        <h2 className="text-base font-bold">{statusLabel}</h2>
        <span className="rounded-lg bg-blue-50 px-2 py-1 text-[13px] font-bold text-blue-800 dark:bg-blue-950 dark:text-blue-200">{rows.length}개 병원</span>
        <span className="ml-auto hidden border-r border-slate-200 pr-4 text-[13px] text-[var(--work-muted)] xl:block dark:border-white/20">병원명 클릭 시 상세 보기　·　수치 우클릭 시 알림 설정</span>
        <details ref={helpRef} className="monitor-help ml-auto xl:ml-0">
          <summary>
            <svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
              <circle cx="12" cy="12" r="10" />
              <path d="M9 9a3 3 0 1 1 4.5 2.6Q12 12.4 12 14M12 17.5v.01" />
            </svg>
            표 사용법
          </summary>
          <p>병원명을 클릭하면 병원 상세가 열립니다. 측정값을 클릭하면 항목 상세를, 우클릭하면 알림 기준을 확인할 수 있습니다. 표를 좌우로 스크롤하면 다른 지표도 볼 수 있습니다.</p>
        </details>
      </div>

      {rows.length === 0 ? (
        <div className="text-text-secondary dark:text-text-dark-primary/60 py-12 text-center text-sm">
          {emptyMessage}
          <button type="button" onClick={onResetFilters} className="mx-auto mt-3 block min-h-11 px-4 text-sky-700 underline">전체 병원 보기</button>
        </div>
      ) : (
        <>
        <div className="dashboard-sticky-columns sticky z-30 bg-white dark:bg-background-dark-card">
          <div data-ptr-ignore ref={headerScrollRef} onScroll={event => syncScroll(event.currentTarget, bodyScrollRef.current)} tabIndex={0} aria-label="표 컬럼명, 가로로 스크롤할 수 있습니다" className="overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
            <table aria-label="병원별 전체표 컬럼명" className="w-full border-separate border-spacing-0 text-xs lg:text-sm" style={tableStyle}>
              {columnGroup}
            <thead>
              <tr>
                {/* 코너셀: 세로 + 가로 양방향 고정 */}
                <th
                  scope="col"
                  className={[
                    "text-text-secondary dark:text-text-dark-primary/80 sticky top-0 left-0 px-[3px] py-[5px] text-left align-middle text-xs leading-tight font-bold tracking-wide lg:px-3 lg:py-2.5 lg:text-sm",
                    COL_NAME,
                    CELL_BORDER,
                    HEAD_BG,
                    Z_CORNER,
                  ].join(" ")}
                >
                  <span className={COL_NAME_INNER}>병원명</span>
                </th>
                {columns.map((column) => {
                  const m = metrics.find(metric => metric.key === column.key);
                  if (!m) return <HeadCell key={column.key} className="min-w-[72px] text-center">{column.displayName}</HeadCell>;
                  const sub = metricSubLabel(m.label, m.unit);
                  return (
                    <th
                      key={m.key}
                      scope="col"
                      className={[
                        "sticky top-0 min-w-[64px] px-[3px] py-[5px] text-center align-middle whitespace-nowrap md:min-w-[80px] lg:min-w-[104px] lg:px-3 lg:py-2.5",
                        CELL_BORDER,
                        HEAD_BG,
                        Z_HEAD,
                      ].join(" ")}
                    >
                      <span className="relative inline-block">
                        <span className="text-text-major dark:text-text-dark-primary text-xs font-bold lg:text-sm">{column.displayName}</span>
                      </span>
                      {sub ? (
                        <span className="text-text-secondary dark:text-text-dark-primary/70 mt-0.5 block text-[10px] font-medium">
                          <span className="hidden sm:inline">{m.key === "cctemp" ? "cc-in" : m.key === "ccflow" ? "cc-out" : m.code} </span>{m.unit ? `(${m.unit})` : ""}
                        </span>
                      ) : null}
                    </th>
                  );
                })}

              </tr>
            </thead>
            </table>
          </div>
        </div>
        <div
          ref={bodyScrollRef}
          onScroll={event => syncScroll(event.currentTarget, headerScrollRef.current)}
          data-dashboard-scroll
          data-dashboard-layout-ready={columnWidths.length === columns.length + 1 && !operatingHours.isPending ? "true" : "false"}
          tabIndex={0}
          aria-label="병원별 전체표, 가로로 스크롤할 수 있습니다"
          className="dashboard-touch-scroll overflow-x-auto pb-2"
        >
          <table className="w-full border-separate border-spacing-0 text-xs lg:text-sm" style={tableStyle}>
            {columnGroup}
            <caption className="sr-only">병원별 최신 수집값 전체 지표 표</caption>
            <thead className="sr-only"><tr><th scope="col">병원명</th>{columns.map(column => <th key={column.key} scope="col">{column.displayName}</th>)}</tr></thead>


            <tbody>
              {rows.map((row) => {
                const lastAtDate = parseIso(row.lastAt);
                const range = ctrl[row.siteDb] ?? null;

                return (
                  <tr
                    key={row.siteDb}
                    id={`site-grid-${row.siteSlug}`}
                    onContextMenu={(event) => { event.preventDefault(); onOpenAlertSettings(row.siteDb); }}
                    // 고정열은 불투명 배경이라 알파 hover 를 쓸 수 없습니다.
                    // 행 전체와 고정열의 hover 색이 어긋나지 않도록 양쪽 모두
                    // 알파 없는 같은 색(FIXED_BG 의 group-hover)을 사용합니다.
                    className={`group monitor-row transition-colors ${collectionMissing(row) ? "bg-rose-50 hover:bg-rose-100 dark:bg-rose-950/30 dark:hover:bg-rose-950/50" : "hover:bg-[var(--monitor-row-hover,var(--surface-hover))] active:bg-[var(--surface-hover)]"}`}
                  >
                    {/* 고정열 1 — 병원명 */}
                    <td
                      className={[
                        "text-text-major dark:text-text-dark-primary sticky left-0 transition-colors px-[3px] py-[5px] font-medium lg:px-3 lg:py-2",
                        COL_NAME,
                        CELL_BORDER,
                        collectionMissing(row) ? "bg-rose-50 group-hover:bg-rose-100 dark:bg-rose-950 dark:group-hover:bg-rose-900" : FIXED_BG,
                        Z_FIXED,
                      ].join(" ")}
                      title={row.name ?? undefined}
                    >
                      <Link
                        className="text-text-major dark:text-text-dark-primary block font-bold underline decoration-transparent underline-offset-4 hover:decoration-current"
                        href={`/sites/${row.siteSlug}`}
                      >
                        <span className={COL_NAME_INNER}>
                          {row.name ?? "-"}
                        </span>
                      </Link>
                      {row.lastAt != null && operatingHours.data?.[row.siteDb]?.status.enabled && !operatingHours.data[row.siteDb].status.monitoring
                        ? <span className="mt-1 block text-[9px] font-semibold leading-tight text-slate-500 sm:text-[10px]" title={`병원 공통 운영 시간 · 다음 감시 ${nextMonitoringLabel(operatingHours.data[row.siteDb].status.nextMonitoringAt)}`}>{operatingHours.data[row.siteDb].status.label}<span className="block">{operatingHours.data[row.siteDb].status.nextMonitoringAt?`다음 감시 ${nextMonitoringLabel(operatingHours.data[row.siteDb].status.nextMonitoringAt)}`:'예정 시간 없음'}</span></span>
                        : <CollectionStatus row={row} />}
                      {row.alertStatus !== "NORMAL" && !(operatingHours.data?.[row.siteDb]?.status.enabled && !operatingHours.data[row.siteDb].status.monitoring) && <span className={`mt-1 inline-flex max-w-[74px] items-center rounded-full px-1 py-0.5 text-[9px] font-extrabold sm:max-w-[166px] sm:px-1.5 sm:text-[10px] ${row.alertStatus === "NO_DATA" ? "bg-rose-100 text-rose-700 dark:bg-rose-950/60 dark:text-rose-300" : "bg-amber-100 text-amber-700 dark:bg-amber-950/60 dark:text-amber-300"}`} title={row.alertIssues.map((issue) => issue.message).join("\n")}>{row.alertStatus === "NO_DATA" ? "수신 중단" : "기준 이탈"}{row.openAlertCount > 0 ? ` ${row.openAlertCount}` : ""}</span>}
                    </td>

                    {columns.map((column) => {
                      const m = metrics.find(metric => metric.key === column.key);
                      if (!m) return <td key={column.key} onClick={() => selectCell(row, column.displayName)} className={`${CELL_BORDER} cursor-cell px-1 py-1.5 text-right whitespace-nowrap tabular-nums lg:px-3 lg:py-2`}>
                        {column.key === "lastAt" ? (
                          lastAtDate ? (
                            <>
                              <span className="text-[10px] tracking-tight lg:block lg:text-xs">{fmtYmd(lastAtDate)}</span>
                              <span className="lg:hidden"> </span>
                              <span className="text-[10px] tracking-tight opacity-70 lg:block lg:text-xs">{fmtHms(lastAtDate)}</span>
                            </>
                          ) : <span className="text-[10px] lg:text-xs">-</span>
                        ) : fmtNum(column.key === "count1h" ? row.count1h : row.count24h)}
                      </td>;
                      const value = row.metrics?.[m.key] ?? null;
                      const reading = row.companyAlertState?.readings[m.key];
                      const alert = row.companyAlertState ? reading?.level === "RED" : isMetricOutOfRange(value, m.bound, range);
                      const warning = reading?.level === "YELLOW";
                      const status = reading && (alert || warning) ? reading : undefined;
                      const quiet = m.key === "hepres" && row.companyAlertState?.pressureQuiet;
                      const statusDetail = [
                        status && `${status.message}${status.consecutive > 0 ? ` · 연속 ${status.consecutive}회` : ""}`,
                        quiet && "콜드헤드 교체 후 카톡 쉬는 중",
                      ].filter(Boolean).join(" · ");

                      return (
                        <td
                          key={m.key}
                          onClick={(event) => selectMetric(event.currentTarget, row, m)}
                          onContextMenu={(event) => { event.preventDefault(); event.stopPropagation(); onOpenAlertSettings(row.siteDb, m.key); }}
                          title={statusDetail || "우클릭하여 알림값 확인·설정"}
                          tabIndex={0}
                          aria-label={`${row.name ?? "병원명 없음"}, ${metricSubLabel(m.label, m.unit) ?? m.code}, ${row.lastAt != null && (value == null || !Number.isFinite(value) || isUnmeasuredMetricValue(value)) ? "측정 안됨" : formatMetricMeasurement(value, null, row.lastAt != null)}${statusDetail ? `, ${statusDetail}` : ""}`}
                          onKeyDown={(event) => {
                            if (event.key === "ContextMenu" || (event.shiftKey && event.key === "F10")) {
                              event.preventDefault();
                              onOpenAlertSettings(row.siteDb, m.key);
                            } else if (event.key === "Enter" || event.key === " ") {
                              event.preventDefault();
                              selectMetric(event.currentTarget, row, m);
                            }
                          }}
                          className={[
                            "cursor-cell px-[3px] py-[5px] text-right leading-tight whitespace-nowrap tabular-nums lg:px-3 lg:py-2",
                            CELL_BORDER,
                            selectedMetric?.siteId === row.siteDb && selectedMetric.metricKey === m.key
                              ? "inset-ring-1 inset-ring-[var(--control-active-border)] bg-[var(--control-active-bg)]"
                              : "",
                            alert
                              ? "bg-red-50 font-semibold text-red-600 dark:bg-red-950/30 dark:text-red-400"
                              : warning ? "bg-amber-50 font-semibold text-amber-800 dark:bg-amber-950/40 dark:text-amber-200" : "text-text-major dark:text-text-dark-primary/90",
                          ].join(" ")}
                        >
                          {formatMetricMeasurement(value, null, row.lastAt != null, "-")}
                          {status && <span className={`${METRIC_STATUS} font-medium`}>{SHORT_METRIC_STATUS[status.message] ?? status.message}{status.consecutive > 0 ? ` ${status.consecutive}회` : ""}</span>}
                          {quiet && <span className={METRIC_STATUS}>카톡 중지</span>}
                        </td>
                      );
                    })}

                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        </>
      )}

      <div className="dashboard-table-legend text-text-secondary dark:border-background-dark-secondary dark:text-text-dark-primary/70 hidden shrink-0 border-t px-[8px] py-[7px] text-sm font-medium sm:block sm:px-4 lg:py-2.5">
        <p>
          <span className="font-semibold text-red-600 dark:text-red-400">
            빨간 값
          </span>
          은 확인이 필요한 상태입니다. 노란 값은 주의 상태이며 카톡을 보내지 않습니다.
        </p>
      </div>

      {selectedCell ? (
        <div
          role="status"
          aria-live="polite"
          className="pointer-events-none absolute right-3 bottom-16 left-3 z-50 rounded-md bg-slate-900/90 px-3 py-2 text-center text-sm font-semibold break-words text-white shadow-lg dark:bg-white/90 dark:text-slate-900"
        >
          {selectedCell.hospital} · {selectedCell.column}
        </div>
      ) : null}
    </section>
  );
}

/* ---- 이하 UI 컴포넌트 ---- */

/**
 * 세로 방향만 고정되는 일반 헤더 셀.
 * text-align 은 기본값을 두지 않고 호출부에서 지정합니다.
 * (기본 text-left 를 두면 className 의 text-right 와 충돌해 승자가
 *  클래스 문자열 순서가 아니라 생성된 CSS 순서에 좌우됩니다.)
 */
function HeadCell({
  children,
  className = "",
}: {
  children?: ReactNode;
  className?: string;
}) {
  return (
    <th
      scope="col"
      className={[
        "text-text-secondary dark:text-text-dark-primary/80 sticky top-0 px-[3px] py-[5px] align-middle text-xs leading-tight font-bold tracking-wide whitespace-nowrap lg:px-3 lg:py-2.5 lg:text-sm",
        CELL_BORDER,
        HEAD_BG,
        Z_HEAD,
        className,
      ].join(" ")}
    >
      {children}
    </th>
  );
}
