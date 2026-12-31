"use client";
import CircleLoader from "@/components/icons/circle-loader";
import { useSearchTerm } from "@/hooks/use-search-term";
import { hospitalNameMatcher } from "@/lib/hospital-search";
import { useEffect, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { apiFetch, type SiteAlertSettings } from "@/lib/api";
import {
  useOperatingHours,
  nextMonitoringLabel,
} from "@/lib/site-operating-hours";
import { useMobileWorkspace } from "@/hooks/use-mobile-workspace";
import Chevron from "../icons/chevron-right-icon";
import WorkspaceDrawer from "../workspace/workspace-drawer";
import CompanyAlertSettings, {
  companyAlertPolicyQuery,
} from "./company-alert-settings";
import {
  usePreferences,
  PreferenceEditor,
  type NotificationPreferences,
  type PreferenceView,
} from "./notification-preferences";
import "./alert-hub.css";

type Options = {
  kakao: boolean;
  daily: boolean;
  excluded: string[];
  phoneReady: boolean;
};
const optionsPath = "/alerts/delivery-options";
const paths = {
  collection: "M2 8q10-9 20 0M6 12q6-6 12 0M10 16q2-2 4 0M12 20h.1",
  pressure: "M4 17a9 9 0 1 1 16 0M12 13l4-5M8 18h8",
  missing: "M3 13h4l3-9 4 16 3-7h4",
  gradient: "M9 14V5a3 3 0 0 1 6 0v9a5 5 0 1 1-6 0M12 9v8",
  chiller: "M12 3v18M4 7l16 10M4 17L20 7M9 5l3 3 3-3M9 19l3-3 3 3",
  average: "M3 4h18v13H3zM8 21h8m-4-4v4M6 11h3l2-4 3 7 2-3h2",
  kakao: "M3 5h18v14H3zM3 6l9 7 9-7",
  hours: "M12 2a10 10 0 1 0 .01 0M12 6v6l4 2",
  dates: "M3 5h18v16H3zM7 3v4m10-4v4M3 10h18",
  sites: "M5 21V3h14v18M2 21h20M9 8h6m-3-3v6m-3 10v-6h6v6",
  daily: "M4 17h16l-2-4V9a6 6 0 0 0-12 0v4zM10 20q2 3 4 0",
};
type Item = keyof typeof paths;
const personal = {
  kakao: "카카오톡 알림",
  hours: "수신 시간",
  sites: "수신 병원",
  dates: "쉬는 날짜",
  daily: "미해결 알림",
};
const empty: NotificationPreferences = {
  repeatMinutes: 0,
  quietStart: null,
  quietEnd: null,
  suppressWeekends: false,
  holidayDates: [],
};
function Icon({ id }: { id: Item }) {
  return (
    <span className="hub-icon">
      <svg
        aria-hidden
        width="19"
        height="19"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.8"
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        <path d={paths[id]} />
      </svg>
    </span>
  );
}
function schedule(p: NotificationPreferences) {
  return p.quietEnd && p.quietStart
    ? (p.suppressWeekends ? "평일 " : "매일 ") +
        p.quietEnd.slice(0, 5) +
        "–" +
        p.quietStart.slice(0, 5)
    : p.suppressWeekends
      ? "평일만"
      : "항상 받기";
}
function Check({
  entries,
  options,
  p,
}: {
  entries: SiteAlertSettings[];
  options: Options;
  p: NotificationPreferences;
}) {
  const hours = useOperatingHours();
  const [id, setId] = useState("");
  const [now, tick] = useState(Date.now);
  useEffect(() => {
    const timer = setInterval(() => tick(Date.now()), 30000);
    return () => clearInterval(timer);
  }, []);
  const site = entries.find((s) => s.siteid === id) ?? entries[0];
  if (!site) return null;
  const clock = new Date(now + 9 * 3600000),
    date = clock.toISOString().slice(0, 10),
    time = clock.toISOString().slice(11, 16);
  const start = p.quietStart?.slice(0, 5),
    end = p.quietEnd?.slice(0, 5);
  const quiet =
    start &&
    end &&
    (start < end ? time >= start && time < end : time >= start || time < end);
  const status = hours.data?.[site.siteid]?.status;
  const reason = !site.dashboardVisible
    ? "회사에서 숨긴 병원"
    : !site.alertsEnabled
      ? "회사 알림 꺼짐"
      : !options.kakao
        ? "카카오톡 꺼짐"
        : !options.phoneReady
          ? "내 계정 휴대폰 번호 확인 필요"
          : options.excluded.includes(site.siteid)
            ? "수신 병원에서 제외됨"
            : !status || hours.isError
              ? hours.isPending
                ? <CircleLoader size="s" inline label="감시 시간 확인 중" />
                : "감시 시간 확인 불가"
              : !status.monitoring
                ? status.label || "감시 시간 외"
                : p.holidayDates.includes(date)
                  ? "오늘은 쉬는 날짜"
                  : p.suppressWeekends && [0, 6].includes(clock.getUTCDay())
                    ? "주말 수신 꺼짐"
                    : quiet
                      ? "내 수신 시간 외"
                      : "";
  return (
    <section className="hub-card hub-check">
      <h2>병원별 수신 확인</h2>
      <div>
        <select
          aria-label="수신 확인 병원"
          value={site.siteid}
          onChange={(e) => setId(e.target.value)}
        >
          {entries.map((s) => (
            <option
              key={s.siteid}
              value={s.siteid}
            >
              {s.name || s.siteid}
            </option>
          ))}
        </select>
        <strong className={reason ? "hub-stop" : "hub-good"}>
          {reason || "수신 시간 내"}
        </strong>
      </div>
      <p>
        {status && !status.monitoring && status.nextMonitoringAt
          ? "다음 감시 시작 " +
            nextMonitoringLabel(status.nextMonitoringAt) +
            " · "
          : ""}
        한국 시간 기준 · 항목별 일시 중지와 안정화 기간은 별도 적용됩니다.
      </p>
    </section>
  );
}
export default function AlertHub({
  entries,
  failed,
  mine,
  sites,
}: {
  entries: SiteAlertSettings[];
  failed: boolean;
  mine: boolean;
  sites: () => void;
}) {
  const mobile = useMobileWorkspace(),
    client = useQueryClient();
  const company = useQuery({ ...companyAlertPolicyQuery, enabled: !mine });
  const prefs = usePreferences();
  const opts = useQuery({
    queryKey: [optionsPath],
    queryFn: () => apiFetch<Options>(optionsPath),
  });
  const [item, setItem] = useState<Item | null>(null);
  const {input:search,change:find,term:keywordTerm} = useSearchTerm();
  const matchName = hospitalNameMatcher(keywordTerm);
  const [draft, set] = useState(empty);
  const [date, choose] = useState("");
  const [error, report] = useState("");
  const save = useMutation({
    mutationFn: async (change: object | null) => {
      if (change) {
        const data = await apiFetch<Options>(optionsPath, {
          method: "PATCH",
          body: JSON.stringify(change),
        });
        client.setQueryData([optionsPath], data);
      } else {
        const data = await apiFetch<PreferenceView>(
          "/alerts/notification-preferences",
          { method: "PATCH", body: JSON.stringify(draft) },
        );
        client.setQueryData(["notification-preferences"], data);
        void client.invalidateQueries({ queryKey: ["alert-thresholds"] });
      }
    },
    onMutate: () => report(""),
    onSuccess: () => {
      if (item !== "sites") setItem(null);
    },
    onError: (e) => report(e.message),
  });
  if (failed || (!mine && company.isError) || prefs.isError || opts.isError)
    return (
      <p role="alert">
        알림 설정을 불러오지 못했습니다.{" "}
        <button
          className="work-secondary"
          onClick={() => location.reload()}
        >
          다시 시도
        </button>
      </p>
    );
  if ((!mine && !company.data) || !prefs.data || !opts.data)
    return <CircleLoader size="lg" label="설정을 불러오는 중" />;
  const o = opts.data,
    p = prefs.data.preferences ?? empty;
  const active = entries.filter((s) => s.dashboardVisible && s.alertsEnabled);
  const count = active.filter((s) => !o.excluded.includes(s.siteid)).length;
  const when = prefs.data.needsSelection ? "기존 설정 선택 필요" : schedule(p);
  const receiving = o.kakao && o.phoneReady && count > 0;
  const label = !o.kakao
    ? "꺼짐"
    : !o.phoneReady
      ? "번호 확인 필요"
      : !count
        ? "수신 병원 없음"
        : "수신 켜짐";
  function open(id: Item) {
    setItem(id);
    report("");
    find("");
    choose("");
    set(p);
  }
  function row(
    id: Item,
    name: string,
    value: string,
    click = () => open(id),
    stack = false,
  ) {
    return (
      <button
        type="button"
        className={"hub-row" + (stack ? " stacked" : "")}
        onClick={click}
      >
        <Icon id={id} />
        <span>{name}</span>
        <small>{value}</small>
        <Chevron />
      </button>
    );
  }
  const policy = company.data?.policy;
  const criteria = policy && (
    <section className="hub-card">
      <h2>
        {mobile ? "감시 항목" : "회사 알림 기준"}
        <small>회사 공통</small>
      </h2>
      {row(
        "collection",
        "데이터 수집 중단",
        "수집 주기의 " + policy.collectionCritical + "배 지연",
      )}
      {row(
        "pressure",
        "헬륨 압력 초과",
        policy.pressureCritical + " psi 초과 · 2회 연속",
      )}
      {row("missing", "헬륨 압력 누락", policy.missingCritical + "회 연속")}
      {row(
        "gradient",
        "그래디언트 칠러",
        policy.gradientCritical + "°C 초과 · 2회 연속",
      )}
      {row(
        "chiller",
        "워터칠러 온도 차",
        policy.coldChillerEnabled ? "0.1°C 이하" : "알림 꺼짐",
      )}
      {row(
        "average",
        "화면 주의 기준",
        "평균 편차 " + policy.tolerancePercent + "%",
      )}
    </section>
  );
  const timeRow = row("hours", personal.hours, when),
    dateRow = row(
      "dates",
      personal.dates,
      p.holidayDates.length ? p.holidayDates.length + "일" : "없음",
    );
  const siteRow = row(
      "sites",
      personal.sites,
      (count === active.length ? "전체 " : "") + count + "곳",
    ),
    dailyRow = row(
      "daily",
      personal.daily,
      o.daily ? "24시간마다" : "최초 1회",
    );
  const start = draft.quietEnd?.slice(0, 5),
    end = draft.quietStart?.slice(0, 5);
  const mode =
    start !== undefined
      ? "직접 설정"
      : draft.suppressWeekends
        ? "평일만"
        : "항상 받기";
  const close = () => {
    if (!save.isPending) setItem(null);
  };
  const mismatch = prefs.data.needsSelection;
  const choices = entries.filter(
    (s) =>
      s.dashboardVisible &&
      (matchName(s.name || "") || ((s.name || "") + s.siteid)
        .toLowerCase()
        .includes(keywordTerm.toLowerCase())),
  );
  return (
    <div className="hub">
      {mine ? (
        <>
          <section className="hub-summary">
            <Icon id="daily" />
            <div>
              <h2>카카오톡 {label}</h2>
              <p>
                병원 {count}곳 · {when}
              </p>
            </div>
            <button
              className="work-secondary"
              onClick={() => open("kakao")}
            >
              변경
            </button>
          </section>
          <div className="hub-grid">
            <section className="hub-card">
              <h2>언제 받을까요?</h2>
              {timeRow}
              {dateRow}
            </section>
            <section className="hub-card">
              <h2>어떤 알림을 받을까요?</h2>
              {siteRow}
              {dailyRow}
            </section>
          </div>
          {!mismatch && (
            <Check
              entries={entries}
              options={o}
              p={p}
            />
          )}
        </>
      ) : (
        <div className="hub-grid overview">
          {criteria}
          {!mobile && (
            <div className="hub-stack">
              <section className="hub-card">
                <h2>
                  내 알림
                  <small className={receiving ? "hub-good" : ""}>{label}</small>
                </h2>
                {row("kakao", personal.kakao, o.kakao ? "켜짐" : "꺼짐")}
                {timeRow}
                {siteRow}
                {dateRow}
                {dailyRow}
              </section>
              <section className="hub-card">
                {row(
                  "sites",
                  "병원별 감시",
                  "감시 중 " +
                    active.length +
                    "곳 · 꺼짐 " +
                    (entries.filter((s) => s.dashboardVisible).length -
                      active.length) +
                    "곳",
                  sites,
                  true,
                )}
              </section>
            </div>
          )}
        </div>
      )}
      {item && (
        <WorkspaceDrawer
          title={
            item in personal
              ? personal[item as keyof typeof personal]
              : "회사 알림 기준"
          }
          onClose={close}
          className="hub-sheet"
        >
          {!(item in personal) ? (
            <CompanyAlertSettings
              section={item}
              criteriaOnly
              onDone={close}
            />
          ) : mismatch && (item === "hours" || item === "dates") ? (
            <PreferenceEditor view={prefs.data} />
          ) : (
            <fieldset
              className="hub-editor"
              disabled={save.isPending}
            >
              {item === "sites" ? (
                <>
                  <p>
                    모니터링 화면 표시와 별개로 설정합니다. 변경 즉시
                    반영됩니다.
                  </p>
                  <input
                    type="search"
                    value={search}
                    onChange={(e) => find(e.target.value)}
                    aria-label="수신 병원 검색"
                    placeholder="병원명 검색"
                  />
                  {choices.map((s) => (
                    <label
                      className="hub-option"
                      key={s.siteid}
                    >
                      <input
                        type="checkbox"
                        checked={!o.excluded.includes(s.siteid)}
                        onChange={(e) =>
                          save.mutate({
                            siteId: s.siteid,
                            excluded: !e.target.checked,
                          })
                        }
                      />
                      {s.name || s.siteid}
                      {!s.alertsEnabled && <small>회사 알림 꺼짐</small>}
                    </label>
                  ))}
                  {!choices.length && <p>해당 병원이 없습니다.</p>}
                </>
              ) : item === "hours" ? (
                <>
                  <p>
                    카카오톡을 받을 시간을 선택하세요. 한국 시간 기준입니다.
                  </p>
                  <div className="hub-picker">
                    {["항상 받기", "평일만", "직접 설정"].map((x) => (
                      <button
                        key={x}
                        aria-pressed={mode === x}
                        onClick={() =>
                          set({
                            ...draft,
                            quietEnd:
                              x === "직접 설정" ? (start ?? "09:00") : null,
                            quietStart:
                              x === "직접 설정" ? (end ?? "18:00") : null,
                            suppressWeekends:
                              x === "평일만" ||
                              (x === "직접 설정" && draft.suppressWeekends),
                          })
                        }
                      >
                        {x}
                      </button>
                    ))}
                  </div>
                  {mode === "직접 설정" && (
                    <>
                      <div className="hub-times">
                        <label>
                          수신 시작
                          <input
                            type="time"
                            value={start}
                            onChange={(e) =>
                              set({ ...draft, quietEnd: e.target.value })
                            }
                          />
                        </label>
                        <label>
                          수신 종료
                          <input
                            type="time"
                            value={end}
                            onChange={(e) =>
                              set({ ...draft, quietStart: e.target.value })
                            }
                          />
                        </label>
                      </div>
                      <label className="hub-option">
                        <input
                          type="checkbox"
                          checked={draft.suppressWeekends}
                          onChange={(e) =>
                            set({
                              ...draft,
                              suppressWeekends: e.target.checked,
                            })
                          }
                        />
                        주말 제외
                      </label>
                    </>
                  )}
                  <p className="hub-note">
                    {schedule(draft)} · 병원 감시 시간 내에만 수신합니다. 쉬는
                    날짜는 제외됩니다.
                  </p>
                  <button
                    className="action-save"
                    disabled={
                      mode === "직접 설정" && (!start || !end || start === end)
                    }
                    onClick={() => save.mutate(null)}
                  >
                    적용
                  </button>
                </>
              ) : item === "dates" ? (
                <>
                  <p>선택한 날짜에는 하루 동안 카카오톡을 받지 않습니다.</p>
                  <div className="hub-times">
                    <input
                      type="date"
                      aria-label="쉬는 날짜"
                      value={date}
                      onChange={(e) => choose(e.target.value)}
                    />
                    <button
                      className="work-secondary"
                      disabled={
                        !date ||
                        draft.holidayDates.includes(date) ||
                        draft.holidayDates.length >= 100
                      }
                      onClick={() => {
                        set({
                          ...draft,
                          holidayDates: [...draft.holidayDates, date].sort(),
                        });
                        choose("");
                      }}
                    >
                      추가
                    </button>
                  </div>
                  {date && (
                    <p>
                      {draft.holidayDates.includes(date)
                        ? "이미 추가한 날짜입니다. 날짜를 지우고 적용하세요."
                        : draft.holidayDates.length >= 100
                          ? "최대 100일까지 지정할 수 있습니다."
                          : "날짜를 추가한 후 적용하세요."}
                    </p>
                  )}
                  {draft.holidayDates.map((d) => (
                    <div
                      key={d}
                      className="hub-option"
                    >
                      {d}
                      <button
                        className="work-secondary ml-auto"
                        onClick={() =>
                          set({
                            ...draft,
                            holidayDates: draft.holidayDates.filter(
                              (x) => x !== d,
                            ),
                          })
                        }
                      >
                        삭제
                      </button>
                    </div>
                  ))}
                  <button
                    className="action-save"
                    disabled={!!date}
                    onClick={() => save.mutate(null)}
                  >
                    적용
                  </button>
                </>
              ) : (
                <>
                  <p>
                    {item === "kakao"
                      ? "카카오톡 수신을 꺼도 알림 목록에 이력이 남습니다."
                      : "미확인 상태로 문제가 계속될 때만 다시 알립니다. 확인하거나 정상화되면 재안내가 끝납니다."}
                  </p>
                  {(item === "kakao"
                    ? ["카카오톡 끄기", "카카오톡 켜기"]
                    : ["최초 1회만", "24시간마다 재안내"]
                  ).map((x, i) => (
                    <button
                      key={x}
                      className="hub-choice"
                      aria-pressed={
                        o[item === "kakao" ? "kakao" : "daily"] === !!i
                      }
                      onClick={() => save.mutate({ [item]: !!i })}
                    >
                      {x}
                      {o[item === "kakao" ? "kakao" : "daily"] === !!i
                        ? " ✓"
                        : ""}
                    </button>
                  ))}
                </>
              )}
              {error && <p role="alert">{error}</p>}
            </fieldset>
          )}
        </WorkspaceDrawer>
      )}
    </div>
  );
}
