"use client";
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useTheme } from "@/components/provider/theme-provider";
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
  const { isDark, isLargeText } = useTheme();
  const ticks = {
    color: isDark ? "#c3d4e0" : "#465e70",
    font: { size: isLargeText ? 14 : 12 },
  };
  const grid = { color: isDark ? "#385062" : "#e2eaf0" };
  const lineColor = isDark ? "#5ccac2" : "#267b76";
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
  const values = labels.map((date) => rows.find((r) => r.date === date)?.rate ?? null);
  const failed =
    hours.isError || history.isError || (settings?.enabled && calendar.isError);
  const loading =
    hours.isPending ||
    history.isPending ||
    (settings?.enabled && calendar.isPending);
  return (
    <div className="mt-3 min-w-0">
      <HospitalSection
        title="야간 회복률"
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
                <div className="work-pills mb-0!">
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
              <p className="text-text-secondary text-xs">
                주간 상승분 중 익일 아침까지 회복한 비율 (%) · ▲ 해당일 아침 압력이 전날보다 0.05 psi 이상 상승
              </p>
              {values.some((v) => v !== null) || rising.some(Boolean) ? (
                <div className="relative h-48">
                  <Line
                    role="img"
                    aria-label="일별 야간 회복률과 아침 압력 상승일"
                    data={{
                      labels: labels.map((d) => d.slice(5)),
                      datasets: [
                        {
                          label: "회복률 (%)",
                          yAxisID: "y",
                          data: values,
                          borderColor: lineColor,
                          pointBackgroundColor: lineColor,
                          borderWidth: 2,
                          pointRadius: 3,
                          spanGaps: false,
                        },
                        {
                          label: "아침 압력 상승",
                          data: rising.map((signal) => signal ? 1 : null),
                          yAxisID: "signal",
                          showLine: false,
                          pointStyle: "triangle",
                          pointRadius: 5,
                          backgroundColor: isDark ? "#ffb75b" : "#af5e0b",
                        },
                      ],
                    }}
                    options={{
                      responsive: true,
                      maintainAspectRatio: false,
                      plugins: {
                        legend: { display: false },
                        tooltip: { callbacks: { label: (item) => item.dataset.yAxisID === "signal" ? "아침 압력 상승" : `회복률 ${item.formattedValue}%` } },
                      },
                      scales: {
                        signal: { axis: "y", display: false, min: 0, max: 1.06 },
                        x: { offset: true, ticks: { ...ticks, maxRotation: 0, maxTicksLimit: 7 }, grid },
                        y: { ticks: { ...ticks, maxTicksLimit: 5 }, grid, grace: "16%" },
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
