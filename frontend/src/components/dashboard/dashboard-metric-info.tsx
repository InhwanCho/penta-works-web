"use client";
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import Link from "@/components/common/app-link";
import CircleLoader from "@/components/icons/circle-loader";
import WorkspaceDrawer from "../workspace/workspace-drawer";
import { useAuth } from "@/components/provider/auth-provider";
import { apiFetch } from "@/lib/api";
import { isUnmeasuredMetricValue, type MetricKey } from "@/lib/metrics";
import type { SiteRow } from "@/hooks/use-dashboard-query";
import {
  fmt,
  stamp,
  limits,
  stats,
  plot,
  hour,
  type Series,
} from "./metric-series";

export type MetricSelection = {
  siteId: string;
  metricKey: MetricKey;
  label: string;
  unit: string | null;
};
type Reading = NonNullable<
  NonNullable<SiteRow["companyAlertState"]>["readings"][MetricKey]
>;

function Chart({
  series,
  period,
  interval,
  avg,
  metric,
}: {
  series: Series;
  period: number;
  interval: number;
  avg: number | null;
  metric: MetricKey;
}) {
  const { critical, warning, lower, upper } = limits(metric, avg, series);
  const lines = [
    { v: avg, label: "평균", color: "#8496a8" },
    { v: lower, label: "주의", color: "#c88609" },
    { v: upper, label: "주의", color: "#c88609" },
    { v: warning, label: "주의", color: "#c88609" },
    { v: critical, label: "경고", color: "#df5060" },
  ]
    .flatMap((l) => (l.v === null ? [] : [{ ...l, v: l.v }]))
    .sort((a, b) => b.v - a.v);
  const graph = plot(
    series,
    period,
    interval,
    lines.map((l) => l.v),
  );
  if (!graph)
    return <p className="metric-empty">선택한 기간에 측정값이 없습니다.</p>;
  let prev = -10;
  const labels = lines.map((l) => {
    prev = Math.max(prev + 13, graph.y(l.v));
    return prev;
  });
  for (let i = labels.length - 1; i >= 0; i--)
    labels[i] = Math.min(
      labels[i],
      i === labels.length - 1 ? 155 : labels[i + 1] - 13,
    );
  return (
    <>
      <svg
        role="img"
        aria-label={`최근 ${period === 168 ? "7일" : period + "시간"} 측정 추이`}
        className="metric-plot"
        viewBox="0 0 354 184"
      >
        {lines.map(({ v, color, label }, i) => (
          <g key={i}>
            <path
              stroke={color}
              strokeDasharray="4 4"
              d={`M6 ${graph.y(v)} H291`}
            />
            <text
              x="297"
              y={labels[i] + 4}
              fill={color}
              fontSize="11"
            >
              {fmt(v)}
            </text>
            <title>
              {label} {fmt(v)}
            </title>
          </g>
        ))}
        {graph.paths.map((ps, i) => {
          const [x, y] = ps[ps.length - 1].split(",");
          return (
            <g key={i}>
              <polyline
                points={ps.join(" ")}
                fill="none"
                stroke="var(--work-focus)"
                strokeWidth="2"
                strokeLinejoin="round"
              />
              <circle
                cx={x}
                cy={y}
                r={i === graph.paths.length - 1 ? 3.7 : 1.7}
                fill="var(--work-focus)"
              />
            </g>
          );
        })}
        <path
          d="M6 158H288"
          stroke="var(--work-line)"
        />
        {[0, 0.25, 0.5, 0.75, 1].map((f) => (
          <text
            key={f}
            x={6 + 282 * f}
            y="176"
            fill="var(--work-muted)"
            textAnchor={f === 0 ? "start" : f === 1 ? "end" : "middle"}
            fontSize="10"
          >
            {stamp(series.until - (1 - f) * period * hour).slice(
              ...(period === 168 ? [0, 5] : [6]),
            )}
          </text>
        ))}
      </svg>
      <div className="metric-legend">
        <span>측정값</span>
        {lines.map(
          (line, i) =>
            lines.findIndex((l) => l.label === line.label) === i && (
              <span
                key={i}
                style={{ borderColor: line.color }}
              >
                {line.label}
              </span>
            ),
        )}
      </div>
    </>
  );
}

function reason(
  r: Reading,
  value: number | null,
  series: Series | undefined,
  key: MetricKey,
  unit: string,
  lastAt: string | null,
) {
  if (r.message === "정지 의심")
    return "워터칠러 IN·OUT 온도 차이가 0.1°C 이하입니다.";
  if (r.message === "측정 누락" || r.message === "평균 위에서 상승")
    return `${r.message} · 연속 ${r.consecutive}회`;
  if (r.message === "교체 후 안정화 중") return r.message;
  if (!series || value == null) return r.message;
  const { critical, warning, upper, lower } = limits(key, r.average, series);
  if (critical != null && value > critical) {
    const pair = series.points.filter((p) => lastAt && p.time <= Date.parse(lastAt)).slice(-2);
    const times =
      r.consecutive >= 2 &&
      pair.length === 2 &&
      lastAt && pair[1].time === Date.parse(lastAt) && pair.every((p) => p.value != null && p.value > critical)
        ? pair
            .map((p) => stamp(p.time).slice(6) + " " + fmt(p.value) + unit)
            .join(" → ")
        : "";
    return `${fmt(critical)}${unit} 초과 · 연속 ${r.consecutive}회 ${times}`;
  }
  if (warning != null && value >= warning)
    return `고정 주의 기준 ${fmt(warning)}${unit} 이상입니다.`;
  if (upper != null && value > upper)
    return `평균 허용 상한 ${fmt(upper)}${unit}를 넘었습니다.`;
  if (lower != null && value < lower)
    return `평균 허용 하한 ${fmt(lower)}${unit}보다 낮습니다.`;
  return r.message;
}

export default function DashboardMetricInfo({
  selection,
  row,
  onClose,
  onEdit,
}: {
  selection: MetricSelection;
  row: SiteRow;
  onClose: () => void;
  onEdit: () => void;
}) {
  const { session } = useAuth();
  const [period, setPeriod] = useState(24);
  const { metricKey: key, siteId, label } = selection;
  const unit = selection.unit ?? "";
  const query = useQuery({
    queryKey: ["metric-series", session?.id, siteId, key, row.lastAt],
    queryFn: ({ signal }) =>
      apiFetch<Series>(
        `/dashboard/metrics/${encodeURIComponent(siteId)}/${key}`,
        { signal, cache: "no-store" },
      ),
    staleTime: 30000,
    refetchInterval: 300000,
    retry: 1,
  });
  const series = query.data;
  const state = row.companyAlertState,
    r = state?.readings[key];
  const raw = row.metrics[key],
    value = !row.lastAt || isUnmeasuredMetricValue(raw) ? null : raw;
  const avg = r?.average ?? null,
    delta = avg && value != null ? ((value - avg) / Math.abs(avg)) * 100 : null;
  const status =
    r?.level === "RED"
      ? "경고"
      : r?.level === "YELLOW"
        ? "주의"
        : !row.lastAt
          ? "미수집"
          : state?.enabled === false
            ? "알림 꺼짐"
            : state?.collectionLevel === "RED"
              ? "수집 중단"
              : value == null
                ? "미측정"
                : r
                  ? "정상"
                  : "판정 없음";
  const pressure = key === "hepres";
  const range = series ? limits(key, avg, series) : null;
  const summary = series ? stats(series.points, series.until - 24 * hour) : "";
  return (
    <WorkspaceDrawer
      className="metric-sheet"
      title={row.name || siteId}
      titleContent={
        <Link
          href={`/sites/${encodeURIComponent(siteId)}`}
          onNavigate={onClose}
          className="inline underline-offset-4 hover:underline focus-visible:underline"
        >
          {row.name || siteId}
        </Link>
      }
      onClose={onClose}
    >
      <div
        className={series || query.isError ? "metric-body" : "metric-body metric-loading"}
        data-level={value == null && r?.level === "NORMAL" ? undefined : r?.level}
      >
        <div className="metric-row">
          <strong>
            {label}
            {pressure && !label.includes("압력") ? " · 헬륨 압력" : ""}
          </strong>
          <span className="metric-badge">{status}</span>
        </div>
        <div className="metric-row">
          <b className="metric-number">
            {fmt(value)} <small>{unit}</small>
          </b>
          <small>
            {row.lastAt ? stamp(row.lastAt) + " 측정" : "측정 이력 없음"}
          </small>
        </div>
        {r && r.level !== "NORMAL" && (
          <div className="metric-reason">
            {reason(r, value, series, key, unit, row.lastAt)}
          </div>
        )}
        {pressure && state?.pressureQuiet && (
          <p>콜드헤드 교체 후 안정화 기간 · 카톡 중지</p>
        )}
        {r && (
          <div className="metric-compare">
            <div>
              {r.averageDays === 7 ? "7일" : "24시간"} 평균
              <b>
                {fmt(avg)} {avg != null && unit}
              </b>
            </div>
            <div>
              평균 대비
              <b>
                {delta == null
                  ? "—"
                  : (delta > 0 ? "+" : "") + Number(delta.toFixed(2)) + "%"}
              </b>
            </div>
          </div>
        )}
        <div className="metric-row metric-period">
          <strong>측정 추이</strong>
          <div>
            {[6, 24, 168].map((h) => (
              <button
                type="button"
                key={h}
                aria-pressed={period === h}
                onClick={() => setPeriod(h)}
              >
                {h === 168 ? "7일" : h + "시간"}
              </button>
            ))}
          </div>
        </div>
        {series ? (
          <>
            <Chart
              metric={key}
              avg={avg}
              series={series}
              period={period}
              interval={row.collectionIntervalMinutes || 10}
            />
            <details>
              <summary>
                상세 통계{" "}
                <small>
                  {summary} {summary !== "측정값 없음" && unit}
                </small>
              </summary>
              <p>
                24시간 최저 ~ 최고
                <b>
                  {summary} {summary !== "측정값 없음" && unit}
                </b>
              </p>
              {series.active && (
                <>
                  <p>
                    {series.historical
                      ? "최근 유효 평균 기간"
                      : "평균 계산 기간"}
                    <b>
                      {stamp(series.averageStart)} ~ {stamp(series.averageEnd)}
                    </b>
                  </p>
                  <p>
                    유효 측정값<b>{series.samples.toLocaleString()}건</b>
                  </p>
                  <p>
                    {pressure ? "소수점 누락 의심 제외" : "미측정 제외"}
                    <b>{series.excluded.toLocaleString()}건</b>
                  </p>
                </>
              )}
            </details>
            <details>
              <summary>
                알림 기준{" "}
                <small>
                  {!series.active
                    ? "평균 비교 없음"
                    : avg == null
                      ? "평균 미적용"
                      : `평균 ${range?.lower == null ? "+" : "±"}${series.tolerance}%`}
                </small>
              </summary>
              {range?.upper != null && (
                <p>
                  평균 기준
                  <b>
                    {range.lower == null ? "" : fmt(range.lower) + " ~ "}
                    {fmt(range.upper)} {unit}
                    {range.lower == null ? " 초과" : ""}
                  </b>
                </p>
              )}
              {pressure && (
                <>
                  <p>
                    고정 주의<b>{fmt(series.pressureWarning)} psi 이상</b>
                  </p>
                  <p>
                    상승 주의<b>평균 위에서 10회 연속 상승</b>
                  </p>
                  <p>
                    측정 누락
                    <b>
                      주의 {series.missingWarning}회 · 경고{" "}
                      {series.missingCritical}회
                    </b>
                  </p>
                </>
              )}
              {range?.critical != null && (
                <p>
                  경고 기준
                  <b>
                    {fmt(range.critical)} {unit} 초과 2회 연속
                  </b>
                </p>
              )}
              {series.chiller && ["ccflow", "cctemp"].includes(key) && (
                <p>
                  정지 의심<b>IN·OUT 차이 0.1°C 이하</b>
                </p>
              )}
              {!series.active && <p>이 지표에 적용된 평균 알림이 없습니다.</p>}
            </details>
          </>
        ) : query.isError ? (
          <button
            className="metric-empty"
            onClick={() => void query.refetch()}
          >
            측정 이력 불러오기 실패 · 다시 시도
          </button>
        ) : (
          <CircleLoader size="lg" className="flex-1" />
        )}
      </div>
      <footer>
        {series?.active && (
          <button
            type="button"
            className="work-secondary"
            onClick={onEdit}
          >
            알림 기준 보기
          </button>
        )}
        <Link
          className="work-primary"
          href={`/sites/${encodeURIComponent(siteId)}?metric=${key}#measurement-chart`}
          scroll={false}
          onNavigate={onClose}
        >
          측정 상세 →
        </Link>
      </footer>
    </WorkspaceDrawer>
  );
}
