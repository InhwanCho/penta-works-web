"use client";
import AnimatedDetails from "@/components/common/animated-details";

import Select from "@/components/common/select";
import CircleLoader from "@/components/icons/circle-loader";
import PageLoader from "@/components/common/page-loader";

import HelpButton from "@/components/common/context-help";
import { useEffect, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import CompanyAlertSettings from "./company-alert-settings";
import { windowLabel } from "./hours-label";
import { apiFetch, type SiteAlertSettings } from "@/lib/api";
import { useAuth } from "@/components/provider/auth-provider";
import {
  WEEKDAYS,
  useOperatingHours,
  nextMonitoringLabel,
  type HoursView,
  type OperatingHours,
  type HoursWindow,
} from "@/lib/site-operating-hours";
import SiteCoolingControl from "./site-cooling-control";

const preset = (): HoursWindow => ({
  closed: false,
  allDay: false,
  start: "09:00",
  end: "18:00",
});
function WindowFields({
  label,
  value,
  onChange,
  disabled,
}: {
  label: string;
  value: HoursWindow;
  onChange: (value: HoursWindow) => void;
  disabled: boolean;
}) {
  return (
    <fieldset
      className="hours-window"
      disabled={disabled}
    >
      <legend className="sr-only">{label}</legend>
      <label>
        <b>{label}</b>
        <select
          aria-label={label + " 운영 방식"}
          value={value.closed ? "휴무" : value.allDay ? "24시간" : "시간 지정"}
          onChange={(e) =>
            onChange({
              ...value,
              closed: e.target.value === "휴무",
              allDay: e.target.value === "24시간",
              start: value.start || "09:00",
              end: value.end || "18:00",
            })
          }
        >
          {["시간 지정", "24시간", "휴무"].map((v) => (
            <option key={v}>{v}</option>
          ))}
        </select>
      </label>
      {!value.closed && !value.allDay && (
        <div className="hours-times">
          {(["start", "end"] as const).map((k) => (
            <input
              key={k}
              type="time"
              aria-label={label + (k === "start" ? " 시작" : " 종료")}
              required
              value={value[k]?.slice(0, 5) || ""}
              onChange={(e) => onChange({ ...value, [k]: e.target.value })}
            />
          ))}
        </div>
      )}
    </fieldset>
  );
}
export default function HospitalSettingsPage({
  siteId,
  site,
  onClose,
  visibility,
}: {
  siteId: string;
  site: SiteAlertSettings;
  onClose?: () => void;
  visibility?: (id: string, visible: boolean) => Promise<void>;
}) {
  const { session } = useAuth();
  const hours = useOperatingHours(),
    client = useQueryClient();
  const [split, setSplit] = useState(false);
  const [base, setBase] = useState<OperatingHours | null>(null);
  const [changing, setChanging] = useState(false);
  const [visibilityError, setVisibilityError] = useState("");
  const calendar = useQuery({
    queryKey: ["public-holiday-calendar"],
    queryFn: () =>
      apiFetch<{ dates: Record<string, string>; throughYear: number }>(
        "/alerts/operating-hours/calendar",
      ),
    staleTime: 3_600_000,
  });
  const [draft, setDraft] = useState<OperatingHours | null>(null),
    [saving, setSaving] = useState(false),
    [error, setError] = useState(""),
    [saved, setSaved] = useState(false),
    [date, setDate] = useState("");
  const entry = hours.data?.[siteId];
  const canEdit = ["PLATFORM_ADMIN", "SUPER_ADMIN", "ADMIN"].includes(
    session?.role || "",
  );
  useEffect(() => {
    if (entry && (!draft || draft === base)) {
      setBase(entry.settings);
      setDraft(entry.settings);
    }
  }, [entry, draft, base]);
  const name = site.name || siteId;
  async function save(e: React.FormEvent) {
    e.preventDefault();
    if (!draft || saving || !canEdit) return;
    setSaving(true);
    setError("");
    setSaved(false);
    try {
      if (JSON.stringify(base) !== JSON.stringify(entry?.settings))
        throw new Error(
          "운영 시간이 변경되었습니다. 취소 후 최신 설정을 확인해주세요.",
        );
      const result = await apiFetch<HoursView>(
        "/alerts/operating-hours/" + encodeURIComponent(siteId),
        { method: "PATCH", body: JSON.stringify(draft) },
      );
      client.setQueryData<Record<string, HoursView>>(
        ["site-operating-hours", session?.id],
        (old) => ({ ...old, [siteId]: result }),
      );
      setBase(result.settings);
      setDraft(result.settings);
      setSaved(true);
      await Promise.all(
        ["site-operating-hours", "dashboard", "alert-events"].map((key) =>
          client.invalidateQueries({ queryKey: [key] }),
        ),
      );
      onClose?.();
    } catch (e) {
      setError(e instanceof Error ? e.message : "저장하지 못했습니다.");
    } finally {
      setSaving(false);
    }
  }
  const button =
    "min-h-11 rounded-lg border border-slate-200 px-3 text-sm font-bold dark:border-white/15";
  if (hours.isPending) return <PageLoader as="main" />;
  if (!draft || !base)
    return entry ? (
      <CircleLoader size="xs" />
    ) : (
      <p>접근 가능한 병원이 아닙니다.</p>
    );
  const disabled = !canEdit || saving;
  const grouped =
    !split &&
    WEEKDAYS.slice(1, 5).every(
      ([k]) => windowLabel(draft.days[k]) === windowLabel(draft.days.MONDAY),
    );
  const days = grouped
    ? WEEKDAYS.filter((_, i) => i === 0 || i >= 5)
    : WEEKDAYS;
  function patchDays(keys: string[], v: HoursWindow) {
    if (!draft) return;
    setSaved(false);
    setDraft({
      ...draft,
      days: {
        ...draft.days,
        ...Object.fromEntries(keys.map((k) => [k, { ...v }])),
      },
    });
  }
  const changes =
    draft.enabled !== base.enabled
      ? [
          draft.enabled
            ? "24시간 → 운영 시간에만 감시"
            : "운영 시간 → 24시간 감시",
        ]
      : draft.enabled
        ? WEEKDAYS.flatMap(([k, label]) =>
            windowLabel(base.days[k]) === windowLabel(draft.days[k])
              ? []
              : [
                  label +
                    " " +
                    windowLabel(base.days[k]) +
                    " → " +
                    windowLabel(draft.days[k]),
                ],
          )
        : [];
  const dirty = JSON.stringify(draft) !== JSON.stringify(base);
  const enabled = site.dashboardVisible && site.alertsEnabled;
  return (
    <section className="hours-card hours-editor">
      <div className="hours-between">
        {!onClose && <h2>{name}</h2>}
        <span className={"hours-tag " + (enabled ? "on" : "")}>
          {!site.dashboardVisible
            ? "회사 숨김"
            : enabled
              ? "알림 켜짐"
              : "알림 꺼짐"}
        </span>
        <HelpButton
          title="운영시간과 알림"
          message="운영 시간 밖에는 새 알림과 알림톡 발송을 중지합니다. 개인 수신 시간도 함께 적용됩니다."
        />
      </div>
      <small>
        병원 공통 설정 · 모든 담당자에게 적용 · 한국 시간
        {!canEdit ? " · 관리자만 변경" : ""}
      </small>
      <form
        id="hours-form"
        data-dirty={dirty}
        data-saving={saving}
        onInvalidCapture={(e) => {
          const target = e.target as HTMLElement;
          const panel = target.closest("details");
          if (panel) panel.open = true;
        }}
        onChange={() => setSaved(false)}
        onSubmit={save}
      >
        <fieldset
          className="hours-mode"
          disabled={disabled}
        >
          {["24시간 감시", "운영 시간에만 감시"].map((v, i) => (
            <button
              type="button"
              key={v}
              aria-pressed={draft.enabled === !!i}
              onClick={() => {
                setSaved(false);
                setDraft({ ...draft, enabled: !!i });
              }}
            >
              {v}
            </button>
          ))}
        </fieldset>
        {draft.enabled && (
          <>
            {onClose && canEdit && (
              <div className="hours-note hours-between">
                <b>주말 빠른 설정</b>
                {["토·일 휴무", "일요일 휴무"].map((v, i) => (
                  <button
                    key={v}
                    type="button"
                    disabled={disabled}
                    onClick={() => {
                      setSaved(false);
                      setDraft({
                        ...draft,
                        days: {
                          ...draft.days,
                          SATURDAY: {
                            ...draft.days.SATURDAY,
                            closed: !i,
                            start: draft.days.SATURDAY.start || "09:00",
                            end: draft.days.SATURDAY.end || "13:00",
                          },
                          SUNDAY: { ...draft.days.SUNDAY, closed: true },
                        },
                      });
                    }}
                  >
                    {v}
                  </button>
                ))}
              </div>
            )}
            <div className="hours-between">
              <h3>요일별 감시 시간</h3>
              {grouped ? (
                <button
                  type="button"
                  className="hours-link"
                  onClick={() => setSplit(true)}
                >
                  요일별로 분리
                </button>
              ) : (
                <button
                  type="button"
                  className="hours-link"
                  disabled={disabled}
                  onClick={() => {
                    if (confirm("월요일 시간을 모든 요일에 적용할까요?")) {
                      patchDays(
                        WEEKDAYS.map(([k]) => k),
                        draft.days.MONDAY,
                      );
                      setSplit(false);
                    }
                  }}
                >
                  월요일 시간 전체 적용
                </button>
              )}
            </div>
            {days.map(([k, label]) => (
              <WindowFields
                key={k}
                label={grouped && k === "MONDAY" ? "월 ~ 금" : label}
                value={draft.days[k]}
                disabled={disabled}
                onChange={(v) =>
                  patchDays(
                    grouped && k === "MONDAY"
                      ? WEEKDAYS.slice(0, 5).map(([d]) => d)
                      : [k],
                    v,
                  )
                }
              />
            ))}
            <details>
              <summary>
                공휴일 · 날짜별 예외 ({Object.keys(draft.exceptions).length})
              </summary>
              <section className="mt-5">
                <h3 className="font-bold">공휴일</h3>
                <label className="mt-2 block text-sm">
                  공휴일 운영 방식
                  <Select
                    disabled={!canEdit || saving}
                    value={draft.holidayMode}
                    onChange={(e) =>
                      setDraft({
                        ...draft,
                        holidayMode: e.target
                          .value as OperatingHours["holidayMode"],
                      })
                    }
                    className="mt-2 min-h-11 w-full rounded-lg border border-slate-200 bg-transparent px-3 dark:border-white/15"
                  >
                    <option value="WEEKDAY">해당 요일 시간대로 운영</option>
                    <option value="CUSTOM">공휴일은 별도 시간으로 운영</option>
                    <option value="CLOSED">공휴일은 운영 안 함</option>
                  </Select>
                </label>
                {draft.holidayMode === "CUSTOM" && (
                  <WindowFields
                    label="공휴일 시간"
                    value={draft.holidayWindow}
                    disabled={!canEdit || saving}
                    onChange={(v) => setDraft({ ...draft, holidayWindow: v })}
                  />
                )}
                <p className="text-text-secondary mt-2 text-xs leading-5">
                  대한민국 공휴일 캘린더 기준 · 대체공휴일 포함. 병원 사정이
                  다르면 날짜별 예외를 지정하세요.
                  {calendar.isError
                    ? " 공휴일 목록을 불러오지 못했습니다."
                    : calendar.data
                      ? ` 현재 ${calendar.data.throughYear}년까지 반영되어 있습니다.`
                      : ""}
                </p>
                <AnimatedDetails className="mt-2">
                  <summary className="min-h-11 cursor-pointer py-3 text-sm font-bold">
                    올해 공휴일 확인
                  </summary>
                  <ul className="max-h-52 overflow-y-auto text-sm leading-7">
                    {Object.entries(calendar.data?.dates || {})
                      .filter(([d]) =>
                        d.startsWith(String(new Date().getFullYear())),
                      )
                      .sort()
                      .map(([d, n]) => (
                        <li key={d}>
                          {d} · {n}
                        </li>
                      ))}
                  </ul>
                </AnimatedDetails>
              </section>
              <section className="mt-5 border-t border-slate-100 pt-4 dark:border-white/10">
                <h3 className="font-bold">날짜별 예외</h3>
                <p className="text-text-secondary mt-1 text-sm">
                  임시 휴무·단축 운영은 요일과 공휴일보다 우선합니다.
                </p>
                <div className="mt-3 flex min-w-0 flex-wrap gap-2">
                  <input
                    aria-label="예외 날짜"
                    disabled={!canEdit || saving}
                    type="date"
                    value={date}
                    onInput={(e) => setDate(e.currentTarget.value)}
                    onChange={(e) => setDate(e.target.value)}
                    className="min-h-11 max-w-full min-w-0 flex-[1_1_10rem] rounded-lg border border-slate-200 bg-transparent px-2 dark:border-white/15"
                  />
                  <button
                    type="button"
                    disabled={
                      !canEdit ||
                      saving ||
                      !date ||
                      !!draft.exceptions[date] ||
                      Object.keys(draft.exceptions).length >= 100
                    }
                    className={`work-secondary ${button}`}
                    onClick={() => {
                      setDraft({
                        ...draft,
                        exceptions: {
                          ...draft.exceptions,
                          [date]: { ...preset(), closed: true },
                        },
                      });
                      setDate("");
                    }}
                  >
                    날짜 추가
                  </button>
                </div>
                {Object.entries(draft.exceptions)
                  .sort()
                  .map(([d, w]) => (
                    <div
                      key={d}
                      className="mt-2"
                    >
                      <WindowFields
                        label={d}
                        value={w}
                        disabled={!canEdit || saving}
                        onChange={(v) =>
                          setDraft({
                            ...draft,
                            exceptions: { ...draft.exceptions, [d]: v },
                          })
                        }
                      />
                      <button
                        type="button"
                        disabled={!canEdit || saving}
                        className={`${button} mt-2`}
                        onClick={() => {
                          const exceptions = { ...draft.exceptions };
                          delete exceptions[d];
                          setDraft({ ...draft, exceptions });
                        }}
                      >
                        예외 삭제
                      </button>
                    </div>
                  ))}
              </section>
            </details>
            <details>
              <summary>감시 시작 유예　{draft.graceMinutes}분</summary>
              <label className="mt-5 block text-sm font-bold">
                운영 시작 후 감시 유예(분)
                <input
                  type="number"
                  min={0}
                  max={120}
                  required
                  disabled={!canEdit || saving}
                  value={draft.graceMinutes}
                  onChange={(e) =>
                    setDraft({ ...draft, graceMinutes: Number(e.target.value) })
                  }
                  className="mt-2 min-h-11 w-full rounded-lg border border-slate-200 bg-transparent px-3 dark:border-white/15"
                />
              </label>
              <p className="text-text-secondary mt-2 text-sm leading-6">
                예: 09:00 시작·10분 유예 → 09:10부터 감시합니다. 수집 중단은
                이후 설정한 연속 누락 기준도 충족해야 알립니다.
              </p>
            </details>
          </>
        )}
      </form>
      {entry?.status.enabled && (
        <small>
          현재 {entry.status.label}
          {entry.status.nextMonitoringAt
            ? " · 다음 감시 " +
              nextMonitoringLabel(entry.status.nextMonitoringAt)
            : ""}
        </small>
      )}
      <details>
        <summary>
          알림 켜기·끄기 및 수집 주기 · {site.collectionIntervalMinutes}분 ·{" "}
          {enabled
            ? "수집 중단 " + site.noDataMinutes + "분 후 카톡"
            : "알림 꺼짐"}
        </summary>
        <p className="hours-note">아래 설정은 감시 시간과 별도로 저장됩니다.</p>
        <CompanyAlertSettings
          hospitalOnly
          siteId={siteId}
        />
        <SiteCoolingControl
          siteId={siteId}
          name={name}
        />
        {visibility && (
          <button
            className="hours-link"
            disabled={changing}
            onClick={async () => {
              if (
                !confirm(
                  name +
                    (site.dashboardVisible
                      ? "을(를) 회사 전체에서 숨기고 알림을 중단할까요?"
                      : "을(를) 회사 전체에 표시할까요?"),
                )
              )
                return;
              setChanging(true);
              setVisibilityError("");
              try {
                await visibility(siteId, !site.dashboardVisible);
              } catch {
                setVisibilityError("회사 표시 설정을 저장하지 못했습니다.");
              } finally {
                setChanging(false);
              }
            }}
          >
            {site.dashboardVisible
              ? "회사 전체에서 숨기기"
              : "회사 전체에 표시하기"}
          </button>
        )}
        {visibilityError && <p role="alert">{visibilityError}</p>}
      </details>
      <div className="hours-foot">
        {changes.length > 0 && (
          <div
            className="hours-note hours-preview"
            aria-live="polite"
          >
            {changes.map((text) => (
              <div key={text}>{text}</div>
            ))}
          </div>
        )}

        {error && <p role="alert">{error}</p>}
        {saved && !dirty && <p role="status">감시 시간을 저장했습니다.</p>}
        {canEdit && (
          <div className="flex justify-end gap-2">
            <button
              type="button"
              className="work-secondary"
              disabled={saving}
              onClick={() => {
                setDraft(entry?.settings || base);
                setBase(entry?.settings || base);
                setError("");
                setDate("");
                setSaved(false);
                setSplit(false);
                onClose?.();
              }}
            >
              취소
            </button>
            <button
              type="submit"
              form="hours-form"
              disabled={saving || !dirty}
              className="action-save disabled:opacity-50"
            >
              {saving ? (
                <CircleLoader
                  size="xs"
                  inline
                />
              ) : (
                "변경사항 저장"
              )}
            </button>
          </div>
        )}
      </div>
    </section>
  );
}
