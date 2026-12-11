"use client";
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { apiFetch } from "@/lib/api";
import { useOperatingHours } from "@/lib/site-operating-hours";
import { recoveries, type Point } from "@/lib/pressure-recovery";
import { Line } from "react-chartjs-2";
import {
  Chart,
  CategoryScale,
  LinearScale,
  PointElement,
  LineElement,
  Tooltip,
} from "chart.js";
Chart.register(CategoryScale, LinearScale, PointElement, LineElement, Tooltip);
import HospitalSection from "./hospital-section";

export default function PressureRecovery({
  slug,
  site,
  until,
}: {
  slug: string;
  site: string;
  until: string | null;
}) {
  const [days, setDays] = useState(7);
  const [view, setView] = useState<"pressure" | "rate">("pressure");
  const hours = useOperatingHours();
  const settings = hours.data?.[site]?.settings;
  const calendar = useQuery({
    queryKey: ["public-holiday-calendar"],
    queryFn: () =>
      apiFetch<{ dates: Record<string, string> }>(
        "/alerts/operating-hours/calendar",
      ),
    enabled: !!settings?.enabled,
    staleTime: 3600000,
  });
  const history = useQuery({
    queryKey: ["pressure-history", slug, until],
    queryFn: () =>
      apiFetch<Point[]>(
        "/sites/" +
          encodeURIComponent(slug) +
          "/pressure-history" +
          (until
            ? "?until=" + encodeURIComponent(new Date(until).toISOString())
            : ""),
      ),
    staleTime: 300000,
    refetchInterval: until ? false : 300000,
  });
  const end = Math.min(Date.now(), until ? Date.parse(until) : Infinity) / 1000;
  const rows = recoveries(
    history.data ?? [],
    end,
    days,
    settings,
    calendar.data?.dates,
  );
  const mornings = new Map<string, number[]>();
  for (const point of history.data ?? []) {
    if (point.time > end) continue;
    const local = new Date((point.time + 9 * 3600) * 1000).toISOString();
    if (local.slice(11, 13) !== "08") continue;
    const key = local.slice(0, 10);
    if (!mornings.has(key)) mornings.set(key, []);
    mornings.get(key)!.push(point.pressure);
  }
  const dates = Array.from({ length: days + 1 }, (_, i) =>
    new Date((end + 9 * 3600 - (days - i) * 86400) * 1000)
      .toISOString()
      .slice(0, 10),
  );
  const means = dates.map((date) => {
    const values = mornings.get(date);
    return values &&
      values.length >= 2 &&
      Date.parse(date + "T09:00:00+09:00") <= end * 1000
      ? values.reduce((a, b) => a + b, 0) / values.length
      : null;
  });
  const labels = dates.slice(1);
  const rising = labels.map(
    (_, i) =>
      means[i] !== null &&
      means[i + 1] !== null &&
      means[i + 1]! - means[i]! >= 0.05 - 1e-9,
  );
  const values =
    view === "pressure"
      ? means.slice(1)
      : labels.map((date) => rows.find((r) => r.date === date)?.rate ?? null);
  const failed =
    hours.isError || history.isError || (settings?.enabled && calendar.isError);
  const loading =
    hours.isPending ||
    history.isPending ||
    (settings?.enabled && calendar.isPending);
  return (
    <div className="mt-3 min-w-0">
      <HospitalSection
        title="아침 압력 · 야간 회복"
        defaultOpen
        anchor="pressure-recovery"
        allScreens
      >
        <div className="hospital-detail-card min-w-0">
          {failed ? (
            <button
              className="work-secondary"
              onClick={() => {
                void history.refetch();
                void hours.refetch();
                if (settings?.enabled) void calendar.refetch();
              }}
            >
              조회 실패 · 다시 시도
            </button>
          ) : loading ? (
            <p role="status">측정 기록 조회 중…</p>
          ) : (
            <div className="space-y-3 text-sm tabular-nums">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-text-secondary">
                  {until ? "조회 종료일" : "오늘"} 기준 · 한국 시간
                </span>
                <div className="work-pills">
                  {[7, 30].map((n) => (
                    <button
                      key={n}
                      type="button"
                      aria-pressed={days === n}
                      onClick={() => setDays(n)}
                    >
                      {n}일
                    </button>
                  ))}
                </div>
              </div>
              <div
                className="work-pills"
                aria-label="그래프 선택"
              >
                {(["pressure", "rate"] as const).map((key) => (
                  <button
                    type="button"
                    key={key}
                    aria-pressed={view === key}
                    onClick={() => setView(key)}
                  >
                    {key === "pressure" ? "아침 압력" : "야간 회복률"}
                  </button>
                ))}
              </div>
              <p className="text-text-secondary text-xs">
                {view === "pressure"
                  ? "08~09시 평균 (psi) · ▲ 전날보다 0.05 psi 이상 상승"
                  : "주간 상승분 중 익일 아침까지 회복한 비율 (%) · 날짜는 주간 측정일"}
              </p>
              {values.some((v) => v !== null) ? (
                <div className="relative h-48">
                  <Line
                    role="img"
                    aria-label={
                      view === "pressure"
                        ? "아침 헬륨 압력과 첫날부터의 상승 표시"
                        : "일별 야간 압력 회복률"
                    }
                    data={{
                      labels: labels.map((d) => d.slice(5)),
                      datasets: [
                        {
                          label:
                            view === "pressure"
                              ? "아침 압력 (psi)"
                              : "회복률 (%)",
                          data: values,
                          borderColor: "#308a86",
                          borderWidth: 2,
                          pointBackgroundColor: rising.map((r) =>
                            view === "pressure" && r ? "#c26b12" : "#308a86",
                          ),
                          pointStyle: rising.map((r) =>
                            view === "pressure" && r ? "triangle" : "circle",
                          ),
                          pointRadius: rising.map((r) =>
                            view === "pressure" && r ? 6 : 3,
                          ),
                          spanGaps: false,
                        },
                      ],
                    }}
                    options={{
                      responsive: true,
                      maintainAspectRatio: false,
                      plugins: { legend: { display: false } },
                      scales: {
                        x: { ticks: { maxTicksLimit: 7 } },
                        y: { ticks: { maxTicksLimit: 5 } },
                      },
                    }}
                  />
                </div>
              ) : (
                <p>이 기간에 표시할 측정값이 없습니다.</p>
              )}
            </div>
          )}
        </div>
      </HospitalSection>
    </div>
  );
}
