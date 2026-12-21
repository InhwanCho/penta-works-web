"use client";
import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useAuth } from "@/components/provider/auth-provider";
import { useTheme } from "@/components/provider/theme-provider";
import { apiFetch } from "@/lib/api";
import { pressureTrend, type Point } from "@/lib/pressure-recovery";
import { companyAlertPolicyQuery } from "@/components/baselines/company-alert-settings";
import HospitalSection from "./hospital-section";
import { Line } from "react-chartjs-2";
import {
  Chart,
  CategoryScale,
  LinearScale,
  PointElement,
  LineElement,
  Tooltip,
  Filler,
} from "chart.js";
import "./pressure-trend.css";
Chart.register(
  CategoryScale,
  LinearScale,
  PointElement,
  LineElement,
  Tooltip,
  Filler,
);

const fmt = (x: number | null, signed = false) =>
  x == null
    ? "—"
    : (signed && x > 0 ? "+" : "") +
      (
        (Math.sign(x) * Math.round((Math.abs(x) + 1e-10) * 1000)) /
        1000
      ).toFixed(3);
const short = (s: string) => s.slice(5).replace("-", "/");
const day = 86400;
type Props = { slug: string; site: string; until: string | null };
export default function PressureRecovery(props: Props) {
  return <PressurePanel key={JSON.stringify([props.slug,props.site,props.until])} {...props} />;
}
function PressurePanel(props: Props) {
  const [days, setDays] = useState(30);
  const [selected, setSelected] = useState<string | null>(null);

  return (
    <div className="mt-3 min-w-0">
      <HospitalSection
        title="He Pressure 추세"
        anchor="pressure-recovery"
        lazy
        allScreens
      >
        <Trend
          days={days} setDays={setDays} selected={selected} setSelected={setSelected}
          {...props}
        />
      </HospitalSection>
    </div>
  );
}
function Trend({ slug, site, until, days, setDays, selected, setSelected }: Props & {
  days:number; setDays:(days:number)=>void; selected:string|null; setSelected:(date:string|null)=>void;
}) {
  const { session } = useAuth();
  const { isDark, isLargeText } = useTheme();
  const policyQuery = useQuery({
    ...companyAlertPolicyQuery,
    enabled: !!session,
  });
  const policy = policyQuery.data?.policy;
  const minimum =
    (policy?.hospitals?.[site]?.intervalMinutes ?? 10) >= 60 ? 1 : 2;
  const limit = until ? Date.parse(until) : Infinity;
  const end = Math.floor(Math.min(Date.now(), limit) / 1000);
  const read = (to: number, signal: AbortSignal) =>
    apiFetch<Point[]>(
      "/sites/" +
        encodeURIComponent(slug) +
        "/pressure-history?until=" +
        encodeURIComponent(new Date(to * 1000).toISOString()),
      { method: "GET", signal },
    );
  const key = ["pressure-trend", session?.id, site, slug, until];
  const recent = useQuery({
    queryKey: key,
    queryFn: ({ signal }) =>
      read(Math.floor(Math.min(Date.now(), limit) / 1000), signal),
    enabled: !!session && Number.isFinite(end),
    staleTime: 300000,
    refetchInterval: until ? false : 300000,
  });
  // History responses span 33 days. Overlap at the boundaries is deduplicated by timestamp.
  const older = useQuery({
    queryKey: [...key, "older", Math.floor(end / day)],
    queryFn: async ({ signal }) =>
      (
        await Promise.all([32, 64].map((n) => read(end - n * day, signal)))
      ).flat(),
    enabled: days === 90 && !!session && Number.isFinite(end),
    staleTime: 3600000,
  });
  const { rows, streak, week } = useMemo(
    () =>
      pressureTrend(
        [...(days === 90 ? (older.data ?? []) : []), ...(recent.data ?? [])],
        Number.isFinite(end) ? end : 0,
        days,
        minimum,
      ),
    [recent.data, older.data, end, days, minimum],
  );
  const latest = rows[days - 1],
    picked = rows.find((r) => r.date === selected) ?? latest;
  const warning = policy?.pressureWarning,
    critical = policy?.pressureCritical;
  const blue = isDark ? "#80bbff" : "#2467ce",
    green = isDark ? "#64e1c8" : "#087e71",
    red = isDark ? "#ff998b" : "#ca493c",
    gold = isDark ? "#fbc76b" : "#b57717";
  const ticks = {
    color: isDark ? "#c3d4e0" : "#465e70",
    font: { size: isLargeText ? 14 : 11 },
  };
  const active = (i: number) => streak && i >= streak.first && i <= streak.last;
  const error =
    recent.isError || (days === 90 && older.isError) || !Number.isFinite(end);
  const loading = recent.isPending || (days === 90 && older.isPending);
  return (
    <div className="hospital-detail-card pressure-insight">
      <div className="pi-row">
        <small>
          {short(rows[0].date)} – {short(latest.date)} · KST · psi
        </small>
        <div className="work-pills mb-0!">
          {[7, 30, 90].map((n) => (
            <button
              type="button"
              key={n}
              aria-pressed={days === n}
              onClick={() => {
                setSelected(null);
                setDays(n);
              }}
            >
              {n}일
            </button>
          ))}
        </div>
      </div>
      {error ? (
        <button
          className="work-secondary"
          onClick={() => {
            void recent.refetch();
            if (days === 90) void older.refetch();
          }}
        >
          조회 실패 · 다시 시도
        </button>
      ) : loading ? (
        <p role="status">측정 기록 조회 중…</p>
      ) : (
        <>
          <div className="pi-stats">
            {[
              [until ? "종료일 아침" : "오늘 아침", fmt(latest.morning)],
              ["전일 대비", fmt(latest.delta, true)],
              ["7일 전 대비", fmt(week, true)],
            ].map(([label, value]) => (
              <div key={label}>
                <small>{label}</small>
                <strong>{value}</strong>
              </div>
            ))}
          </div>
          {rows.some((r) => r.morning != null) ? (
            <>
              <div className="pi-key">
                <span style={{ color: blue }}>━ 아침 평균</span>
                {critical != null && (
                  <span style={{ color: red }}>┄ 경고 {critical}</span>
                )}
                {warning != null && (
                  <span style={{ color: gold }}>┄ 주의 {warning}</span>
                )}
                {streak && <span style={{ color: green }}>■ 최장 상승</span>}
              </div>
              <div className="pi-chart">
                <Line
                  key={[
                    days,
                    streak?.first,
                    streak?.last,
                    warning,
                    critical,
                    isDark,
                  ].join(":")}
                  role="img"
                  aria-label="아침 평균 압력과 최장 연속 상승 구간"
                  data={{
                    labels: rows.map((r) => short(r.date)),
                    datasets: [
                      {
                        label: "아침 평균",
                        data: rows.map((r) => r.morning),
                        borderColor: blue,
                        backgroundColor: blue + "16",
                        fill: true,
                        borderWidth: 2,
                        spanGaps: false,
                        pointBackgroundColor: rows.map((_, i) =>
                          active(i) ? green : blue,
                        ),
                        pointRadius: rows.map((r) =>
                          r === picked ? 5 : days === 90 ? 1 : 3,
                        ),
                        pointBorderWidth: 1,
                        pointBorderColor: isDark ? "#163149" : "white",
                        segment: {
                          borderColor: (c) =>
                            active(c.p0DataIndex) && active(c.p1DataIndex)
                              ? green
                              : blue,
                        },
                      },
                    ],
                  }}
                  options={{
                    responsive: true,
                    maintainAspectRatio: false,
                    animation: false,
                    interaction: { mode: "index", intersect: false },
                    onClick: (_, items) => {
                      if (items.length) setSelected(rows[items[0].index].date);
                    },
                    plugins: {
                      legend: { display: false },
                      tooltip: {
                        callbacks: {
                          label: (item) => fmt(item.parsed.y) + " psi",
                        },
                      },
                    },
                    scales: {
                      x: {
                        offset: true,
                        grid: { display: false },
                        ticks: { ...ticks, maxRotation: 0, maxTicksLimit: 6 },
                      },
                      y: {
                        suggestedMin: warning,
                        suggestedMax: critical,
                        grace: "8%",
                        ticks: { ...ticks, maxTicksLimit: 6 },
                        grid: { color: isDark ? "#385062" : "#e2eaf0" },
                      },
                    },
                  }}
                  plugins={[
                    {
                      id: "pressureGuides",
                      beforeDatasetsDraw({
                        ctx,
                        scales: { x, y },
                        chartArea: a,
                      }) {
                        ctx.save();
                        if (streak) {
                          ctx.fillStyle = green + "20";
                          ctx.fillRect(
                            x.getPixelForValue(streak.first),
                            a.top,
                            x.getPixelForValue(streak.last) -
                              x.getPixelForValue(streak.first),
                            a.height,
                          );
                        }
                        ctx.setLineDash([5, 4]);
                        for (const [level, color] of [
                          [warning, gold],
                          [critical, red],
                        ] as const) {
                          if (level == null) continue;
                          ctx.strokeStyle = color;
                          ctx.beginPath();
                          ctx.moveTo(a.left, y.getPixelForValue(level));
                          ctx.lineTo(a.right, y.getPixelForValue(level));
                          ctx.stroke();
                        }
                        ctx.restore();
                      },
                    },
                  ]}
                />
              </div>
              <div
                className="pi-key"
                aria-live="polite"
              >
                <b>{short(picked.date)}</b>
                <span>아침 {fmt(picked.morning)}</span>
                <span>전일 대비 {fmt(picked.delta, true)}</span>
                {critical != null &&
                  picked.morning != null &&
                  picked.morning > critical && (
                    <span style={{ color: red }}>
                      경고 기준보다 {fmt(picked.morning - critical)} psi 높음
                    </span>
                  )}
              </div>
              {streak && (
                <div className="pi-run">
                  <strong>최장 {streak.length}일 연속 상승</strong>
                  <small>
                    {short(rows[streak.first].date)} –{" "}
                    {short(rows[streak.last].date)} ·{" "}
                    {fmt(rows[streak.first].morning)} →{" "}
                    {fmt(rows[streak.last].morning)} psi
                  </small>
                  <b>{fmt(streak.gain, true)} psi</b>
                </div>
              )}
            </>
          ) : (
            <p>이 기간에 비교할 아침 측정값이 없습니다.</p>
          )}
          {policyQuery.isError && (
            <button onClick={() => void policyQuery.refetch()}>
              기준선 조회 실패 · 재시도
            </button>
          )}
          <details>
            <summary>
              야간 회복 상세　<small>최근 5일 · psi</small>
            </summary>
            <div className="pi-stats">
              <div>
                <small>전날 저녁</small>
                <strong>{fmt(latest.evening)}</strong>
              </div>
              <div>
                <small>야간 변화</small>
                <strong>{fmt(latest.change, true)}</strong>
              </div>
              <div>
                <small>아침 평균</small>
                <strong>{fmt(latest.morning)}</strong>
              </div>
            </div>
            <div className="overflow-x-auto">
              <table>
                <thead>
                  <tr>
                    {["날짜", "전날 저녁", "아침", "변화량", "회복률"].map(
                      (t) => (
                        <th key={t}>{t}</th>
                      ),
                    )}
                  </tr>
                </thead>
                <tbody>
                  {rows
                    .slice(-5)
                    .reverse()
                    .map((r) => (
                      <tr key={r.date}>
                        <td>{short(r.date)}</td>
                        <td>{fmt(r.evening)}</td>
                        <td>{fmt(r.morning)}</td>
                        <td>{fmt(r.change, true)}</td>
                        <td>
                          {r.rate == null ? "—" : r.rate.toFixed(1) + "%"}
                        </td>
                      </tr>
                    ))}
                </tbody>
              </table>
            </div>
            <p>
              전날 09~18시 최고값이 전날 아침보다 0.05 psi 이상 높고, 주간 7개
              이상 시간대에 기록이 있고 양쪽 아침에 각각 2건 이상 측정된 경우
              회복률을 표시합니다.
            </p>
          </details>
          <details>
            <summary>계산 기준 보기</summary>
            <p>
              한국 시간 08~09시와 전날 18~19시의 평균입니다. 각 구간 종료 후{" "}
              {minimum}건 이상일 때 표시합니다. 미측정 및 100 psi 이상은
              제외합니다. 연속 상승은 전날 아침보다 높아진 일수이며 결측일에는
              끊깁니다. 기준선은 현재 회사 설정이며 추세 분석으로 알림을
              발송하지 않습니다.
            </p>
          </details>
        </>
      )}
    </div>
  );
}
