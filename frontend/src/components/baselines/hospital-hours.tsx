"use client";
import { useSearchTerm } from "@/hooks/use-search-term";
import { hospitalNameMatcher } from "@/lib/hospital-search";
import { useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { useAuth } from "../provider/auth-provider";
import { useMobileWorkspace } from "@/hooks/use-mobile-workspace";
import { apiFetch, type SiteAlertSettings } from "@/lib/api";
import {
  useOperatingHours,
  WEEKDAYS,
  type OperatingHours,
} from "@/lib/site-operating-hours";
import WorkspaceDrawer from "../workspace/workspace-drawer";
import Chevron from "../icons/chevron-right-icon";
import Search from "../icons/search-icon";
import CircleLoader from "../icons/circle-loader";
import HospitalSettingsPage from "./hospital-settings-page";
import "./hours.css";

import { windowLabel } from "./hours-label";
export function leaveHours() {
  const form = document.getElementById("hours-form");
  if (form?.dataset.saving === "true") return false;
  return (
    form?.dataset.dirty !== "true" ||
    window.confirm("저장하지 않은 설정 변경을 취소할까요?")
  );
}
function summary(h: OperatingHours | undefined) {
  if (!h) return "시간 정보 없음";
  if (!h.enabled) return "매일 24시간";
  const groups: { from: string; to: string; value: string }[] = [];
  for (const [key, label] of WEEKDAYS) {
    const value = windowLabel(h.days[key]),
      last = groups.at(-1);
    if (last?.value === value) last.to = label[0];
    else groups.push({ from: label[0], to: label[0], value });
  }
  return groups
    .map(
      (g) => (g.from === g.to ? g.from : g.from + "~" + g.to) + " " + g.value,
    )
    .join(" · ");
}
function usePersonalVisibility(personal: boolean) {
  const { session } = useAuth(),
    client = useQueryClient();
  const queryKey = ["dashboard-hidden-sites", session?.id];
  const hidden = useQuery({
    queryKey,
    queryFn: () => apiFetch<string[]>("/dashboard/hidden-sites"),
    enabled: personal && !!session,
  });
  const update = useMutation({
    mutationFn: ({ id, hide }: { id: string; hide: boolean }) =>
      apiFetch<string[]>("/dashboard/hidden-sites/" + encodeURIComponent(id), {
        method: "PUT",
        body: JSON.stringify({ hidden: hide }),
      }),
    onSuccess: async (data) => {
      await client.cancelQueries({ queryKey });
      client.setQueryData(queryKey, data);
      await Promise.all([
        client.invalidateQueries({
          queryKey: ["workspace-hospital-directory", session?.id],
        }),
        client.invalidateQueries({ queryKey: ["dashboard"] }),
      ]);
    },
  });
  return { hidden, update };
}
export default function HospitalHours({
  entries,
  failed,
  personal,
  visibility,
}: {
  entries: SiteAlertSettings[];
  failed: boolean;
  personal: boolean;
  visibility?: (id: string, visible: boolean) => Promise<void>;
}) {
  const mobile = useMobileWorkspace(),
    hours = useOperatingHours();
  const [selected, select] = useState<string | null>(() =>
    new URLSearchParams(
      typeof window === "undefined" ? "" : location.search,
    ).get("site"),
  );
  const {input:search,change:setSearch,term:keywordTerm} = useSearchTerm();
  const matchName = hospitalNameMatcher(keywordTerm);
  const [filter, setFilter] = useState("전체");
  const { hidden, update } = usePersonalVisibility(personal);
  const current = personal
    ? undefined
    : entries.find((s) => s.siteid === selected);
  function choose(id: string | null) {
    select(id);
    const url = new URL(location.href);
    if (id) url.searchParams.set("site", id);
    else url.searchParams.delete("site");
    window.history.replaceState(window.history.state, "", url);
  }
  if (failed) return <p role="alert">병원 목록을 불러오지 못했습니다.</p>;
  if (personal && hidden.isError)
    return (
      <button onClick={() => hidden.refetch()}>표시 설정 다시 불러오기</button>
    );
  if (!personal && hours.isError)
    return (
      <button onClick={() => hours.refetch()}>운영 시간 다시 불러오기</button>
    );
  if ((personal && hidden.isPending) || (!personal && hours.isPending))
    return <CircleLoader size="xs" />;
  const off = new Set(hidden.data);
  const groups = personal
    ? ["내가 숨긴 병원", "표시 중", "회사에서 숨김"]
    : ["시간 지정", "알림 꺼짐", "24시간 감시"];
  const keyword = keywordTerm.toLowerCase();
  const matches = entries.filter((s) =>
    matchName(s.name || "") || ((s.name || "") + s.siteid).toLowerCase().includes(keyword),
  );
  function group(s: SiteAlertSettings) {
    if (personal)
      return !s.dashboardVisible
        ? groups[2]
        : off.has(s.siteid)
          ? groups[0]
          : groups[1];
    return !s.dashboardVisible || !s.alertsEnabled
      ? groups[1]
      : hours.data?.[s.siteid]?.settings.enabled
        ? groups[0]
        : groups[2];
  }
  const active = mobile && personal ? "전체" : filter;
  const results =
    active === "전체" ? matches : matches.filter((s) => group(s) === active);
  function row(s: SiteAlertSettings) {
    const name = s.name || s.siteid;
    const enabled = s.dashboardVisible && s.alertsEnabled;
    const visible = s.dashboardVisible && !off.has(s.siteid);
    const times = summary(hours.data?.[s.siteid]?.settings);
    const status = !s.dashboardVisible
      ? "회사에서 숨김"
      : personal && !visible
        ? "내 화면에서 숨김"
        : !enabled
          ? personal
            ? "회사 알림 꺼짐"
            : "알림 꺼짐"
          : personal
            ? "표시 중"
            : "알림 켜짐";
    const badge = (
      <span
        className={
          "hours-status " + (enabled && (!personal || visible) ? "on" : "")
        }
      >
        {status}
      </span>
    );
    const schedule = (
      <span className="hours-summary">
        {!mobile && (
          <svg
            width="16"
            height="16"
            aria-hidden="true"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.8"
          >
            <circle
              cx="12"
              cy="12"
              r="9"
            />
            <path d="M12 7v5l3 2" />
          </svg>
        )}
        {times}
      </span>
    );
    if (mobile && !personal) {
      const category = group(s);
      return <button key={s.siteid} className="hours-row hub-hospital" aria-haspopup="dialog" onClick={()=>choose(s.siteid)}>
        <span><b>{name}</b><small>{category===groups[0]?times:"수집 간격 "+s.collectionIntervalMinutes+"분"}</small></span>
        <span className={"hub-flag type-"+groups.indexOf(category)}>{!s.dashboardVisible?"회사 숨김":category===groups[2]?"24시간":category}</span>
        <Chevron />
      </button>;
    }
    if (personal)
      return (
        <div
          className="hours-line"
          key={s.siteid}
        >
          <div className="hours-between">
            <b>{name}</b>
            {s.dashboardVisible && (
              <button
                role="switch"
                aria-label={name + " 내 화면 표시"}
                aria-checked={visible}
                className="hours-link"
                disabled={update.isPending}
                onClick={() => update.mutate({ id: s.siteid, hide: visible })}
              >
                <i />
              </button>
            )}
          </div>
          {!mobile && schedule}
          <div className="hours-meta">
            {badge}
            {!mobile && s.dashboardVisible && (
              <small>{visible ? "표시 중" : "숨김"}</small>
            )}
          </div>
        </div>
      );
    return (
      <button
        key={s.siteid}
        className="hours-row"
        aria-haspopup="dialog"
        onClick={() => choose(s.siteid)}
      >
        <span className="hours-between">
          <b>{name}</b>
          {mobile ? <Chevron /> : badge}
        </span>
        {schedule}
        {!mobile && (
          <span className="hours-meta">
            <small>
              수집 {s.collectionIntervalMinutes}분
              {enabled ? " · " + s.noDataMinutes + "분 미수신 시 카톡" : ""}
            </small>
            <span className="hours-link">
              변경 <Chevron />
            </span>
          </span>
        )}
      </button>
    );
  }
  return (
    <section className="hours-directory">
      <p className="hours-guide">
        {personal
          ? "병원 표시는 내 모니터링 화면에만 적용됩니다."
          : "감시 시간을 변경하면 모든 담당자에게 적용됩니다."}
      </p>
      <div className="hours-tools">
        {(!mobile || !personal) && (
          <div className="hours-filters">
            {(mobile ? ["전체",groups[0],groups[2],groups[1]] : ["전체", ...groups]).map((v) => {
              const count =
                v === "전체"
                  ? matches.length
                  : matches.filter((s) => group(s) === v).length;
              if (v === "회사에서 숨김" && !count && active !== v) return null;
              return (
                <button
                  key={v}
                  aria-pressed={active === v}
                  onClick={() => setFilter(v)}
                >
                  {mobile && v==="24시간 감시" ? "24시간" : v === "내가 숨긴 병원" ? "숨김" : v} <span>{count}</span>
                </button>
              );
            })}
          </div>
        )}
        <label className="hours-search">
          <Search />
          <input
            type="search"
            placeholder="병원명 검색"
            aria-label="병원명 검색"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </label>
      </div>
      {update.isError && <p role="alert">표시 설정을 저장하지 못했습니다.</p>}
      {update.isSuccess && (
        <span
          role="status"
          className="sr-only"
        >
          {entries.find((s) => s.siteid === update.variables.id)?.name}{" "}
          {update.variables.hide ? "숨김 · 내 화면에서 숨김" : "표시 중"}
        </span>
      )}
      {!results.length ? (
        <p className="hours-card p-6">해당 병원이 없습니다.</p>
      ) : (
        <div className="hours-rows">
          {mobile && personal
            ? groups.map((title) => {
                const items = results.filter((s) => group(s) === title);
                return items.length ? (
                  <section key={title}>
                    <h2 className="hours-between">
                      {title}
                      <small>{items.length}개 병원</small>
                    </h2>
                    {items.map(row)}
                  </section>
                ) : null;
              })
            : results.map(row)}
        </div>
      )}
      {current && (
        <WorkspaceDrawer
          title={current.name || current.siteid}
          className="hours-sheet"
          onClose={() => {
            if (leaveHours()) choose(null);
          }}
        >
          <HospitalSettingsPage
            key={current.siteid}
            siteId={current.siteid}
            site={current}
            visibility={visibility}
            onClose={() => choose(null)}
          />
        </WorkspaceDrawer>
      )}
    </section>
  );
}
