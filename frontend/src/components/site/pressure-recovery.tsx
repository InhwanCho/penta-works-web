"use client";
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { apiFetch } from "@/lib/api";
import { useOperatingHours } from "@/lib/site-operating-hours";
import { recoveries, type Point } from "@/lib/pressure-recovery";
import HospitalSection from "./hospital-section";

const signed = (n: number) => (n > 0 ? "+" : "") + n.toFixed(3);
const percent = (n: number | null) => (n === null ? "—" : n.toFixed(0) + "%");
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
  const latest = rows[0];
  const rates = rows.flatMap((row) => (row.rate === null ? [] : [row.rate]));
  const average = rates.length
    ? rates.reduce((a, b) => a + b, 0) / rates.length
    : null;
  const failed =
    hours.isError || history.isError || (settings?.enabled && calendar.isError);
  const loading =
    hours.isPending ||
    history.isPending ||
    (settings?.enabled && calendar.isPending);
  return (
    <div className="mt-3 min-w-0">
      <HospitalSection
        title="야간 압력 회복"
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
              {latest ? (
                <>
                  <p className="text-text-secondary text-xs">
                    {latest.date} 밤 · 최근 분석 가능일
                  </p>
                  <dl className="grid grid-cols-2 gap-3">
                    {[
                      ["회복률", percent(latest.rate)],
                      ["아침 압력 변화", signed(latest.delta) + " psi"],
                      [
                        "야간 하강량",
                        latest.drop === null
                          ? "—"
                          : signed(latest.drop) + " psi/h",
                      ],
                      [
                        days + "일 평균 (" + rates.length + "일)",
                        percent(average),
                      ],
                    ].map(([label, value]) => (
                      <div key={label}>
                        <dt className="text-text-secondary text-xs">{label}</dt>
                        <dd className="mt-1 font-semibold">{value}</dd>
                      </div>
                    ))}
                  </dl>
                  <div className="overflow-x-auto">
                    <table className="w-full text-right text-xs leading-6 whitespace-nowrap">
                      <caption className="text-text-secondary text-left">
                        일별 압력 (psi)
                      </caption>
                      <thead>
                        <tr>
                          {[
                            "날짜",
                            "시작 전",
                            "주간 최고",
                            "익일 아침",
                            "회복률",
                            "아침 변화",
                            "하강량/h",
                          ].map((title) => (
                            <th
                              key={title}
                              className="px-2 py-1 first:text-left"
                            >
                              {title}
                            </th>
                          ))}
                        </tr>
                      </thead>
                      <tbody>
                        {rows.map((r) => (
                          <tr
                            key={r.date}
                            className="border-t border-(--work-line)"
                          >
                            {[
                              r.date.slice(5),
                              r.base.toFixed(3),
                              r.peak.toFixed(3),
                              r.end.toFixed(3),
                              percent(r.rate),
                              signed(r.delta),
                              r.drop === null ? "—" : signed(r.drop),
                            ].map((value, i) => (
                              <td
                                key={i}
                                className="px-2 py-1 first:text-left"
                              >
                                {value}
                              </td>
                            ))}
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </>
              ) : (
                <p>이 기간에 비교 가능한 야간 기록이 없습니다.</p>
              )}
              <p className="text-text-secondary text-xs leading-5">
                {settings?.enabled
                  ? "현재 병원 운영시간을 과거 기록에도 적용합니다."
                  : "운영시간 미설정으로 매일 09~18시를 기준으로 비교합니다."}{" "}
                실제 스캔 시간과 차이가 있을 수 있습니다.
              </p>
              <details className="text-text-secondary text-xs leading-5">
                <summary className="cursor-pointer py-2">계산 기준</summary>
                <p>
                  시작 전 1시간 평균에서 주간 최고까지 오른 폭 중 다음 날 시작
                  전까지 떨어진 비율입니다. 100%면 원래 압력으로 돌아온
                  상태입니다. 음수와 100% 초과도 그대로 표시합니다.
                </p>
                <p>
                  아침 변화는 익일 평균에서 전일 평균을 뺀 값입니다. 야간
                  하강량은 종료 직후와 익일 시작 직전 각 1시간 평균의 차이를
                  실제 평균 측정 시각 간격으로 나눕니다. 양수면 하강입니다.
                </p>
                <p>
                  주간 상승폭이 0.05 psi 미만이면 회복률과 평균에서 제외합니다.
                  각 평균에 2건 이상, 주간 시간대의 70% 이상에 기록이
                  필요합니다. 휴무 전날은 같은 시작 시각을 사용합니다. 비교할
                  밤이 2시간 미만인 날은 제외합니다.
                </p>
              </details>
            </div>
          )}
        </div>
      </HospitalSection>
    </div>
  );
}
