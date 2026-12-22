"use client";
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
    window.confirm("저장하지 않은 감시 시간 변경을 취소할까요?")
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
function Personal({ sites }: { sites: SiteAlertSettings[] }) {
  const { session } = useAuth(),
    client = useQueryClient();
  const queryKey = ["dashboard-hidden-sites", session?.id];
  const hidden = useQuery({
    queryKey,
    queryFn: () => apiFetch<string[]>("/dashboard/hidden-sites"),
    enabled: !!session,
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
  if (hidden.isPending) return <CircleLoader size="xs" />;
  if (hidden.isError)
    return (
      <button onClick={() => hidden.refetch()}>표시 설정 다시 불러오기</button>
    );
  return (
    <>
      <p className="hours-note">
        숨긴 병원은 내 모니터링 목록에서 사라지고 내 알림 수신도 중지됩니다.
        다른 담당자에게는 영향을 주지 않습니다.
      </p>
      {update.isError && <p role="alert">표시 설정을 저장하지 못했습니다.</p>}
      {sites.map((s) => {
        const off = hidden.data.includes(s.siteid);
        return (
          <div
            key={s.siteid}
            className="hours-line"
          >
            <b>{s.name || s.siteid}</b>
            {s.dashboardVisible ? (
              <button
                role="switch"
                aria-label={s.name || s.siteid}
                aria-checked={!off}
                className="hours-link"
                disabled={update.isPending}
                onClick={() => update.mutate({ id: s.siteid, hide: !off })}
              >
                {off ? "숨김" : "표시 중"} <i />
              </button>
            ) : (
              <small>회사에서 숨김</small>
            )}
          </div>
        );
      })}
    </>
  );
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
  const [search, setSearch] = useState(""),
    [filter, setFilter] = useState("전체");
  const visible = entries.filter((s) => {
    const h = hours.data?.[s.siteid]?.settings;
    return (
      ((s.name || "") + s.siteid)
        .toLowerCase()
        .includes(search.trim().toLowerCase()) &&
      (filter === "전체" ||
        (filter === "알림 꺼짐"
          ? !s.alertsEnabled || !s.dashboardVisible
          : h?.enabled === (filter === "시간 지정")))
    );
  });
  const current =
    visible.find((s) => s.siteid === selected) ??
    (!mobile ? visible[0] : undefined);
  function choose(id: string | null) {
    select(id);
    const url = new URL(location.href);
    if (id) url.searchParams.set("site", id);
    else url.searchParams.delete("site");
    window.history.replaceState(window.history.state, "", url);
  }
  const editor = current && (
    <HospitalSettingsPage
      key={current.siteid}
      siteId={current.siteid}
      site={current}
      visibility={visibility}
      onClose={mobile ? () => choose(null) : undefined}
    />
  );
  if (failed) return <p role="alert">병원 목록을 불러오지 못했습니다.</p>;
  if (!personal && hours.isError)
    return (
      <button onClick={() => hours.refetch()}>운영 시간 다시 불러오기</button>
    );
  if (!personal && hours.isPending) return <CircleLoader size="xs" />;
  return (
    <div className={personal ? "" : "hours-layout"}>
      <section className="hours-card">
        <div className="hours-tools">
          <div className="hours-between">
            <h2>
              {personal
                ? "내 병원 표시"
                : mobile
                  ? "병원별 감시 설정"
                  : "병원 목록"}
            </h2>
            <small>{visible.length}개 병원</small>
          </div>
          <label className="hours-search">
            <Search />
            <input
              type="search"
              placeholder="병원명 검색"
              aria-label="병원명 검색"
              value={search}
              onChange={(e) => {
                if (!leaveHours()) return;
                setSearch(e.target.value);
                if (selected) choose(null);
              }}
            />
          </label>
          {!personal && (
            <div className="hours-filters">
              {["전체", "24시간", "시간 지정", "알림 꺼짐"].map((v) => (
                <button
                  key={v}
                  aria-pressed={filter === v}
                  onClick={() => {
                    if (!leaveHours()) return;
                    setFilter(v);
                    if (selected) choose(null);
                  }}
                >
                  {v}
                </button>
              ))}
            </div>
          )}
        </div>
        {personal ? (
          <Personal sites={visible} />
        ) : (
          <div className="hours-rows">
            {visible.map((s) => {
              const enabled = s.alertsEnabled && s.dashboardVisible;
              return (
                <button
                  key={s.siteid}
                  className="hours-row"
                  aria-pressed={current === s}
                  onClick={() => {
                    if (current === s || leaveHours()) choose(s.siteid);
                  }}
                >
                  <span className="hours-between">
                    <b>{s.name || s.siteid}</b>
                    {(mobile || !enabled) && (
                      <span className={"hours-tag " + (enabled ? "on" : "")}>
                        {!s.dashboardVisible
                          ? "회사 숨김"
                          : enabled
                            ? "알림 켜짐"
                            : "알림 꺼짐"}
                      </span>
                    )}
                    {!mobile && <Chevron />}
                  </span>
                  <span className="hours-summary">
                    {summary(hours.data?.[s.siteid]?.settings)}
                  </span>
                  {mobile && (
                    <span className="hours-between">
                      <small>
                        {s.collectionIntervalMinutes}분 주기
                        {enabled &&
                          " · 수집 중단 " + s.noDataMinutes + "분 후 카톡"}
                      </small>
                      <span className="hours-link">
                        설정 <Chevron />
                      </span>
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        )}
        {!visible.length && <p className="p-5">해당 병원이 없습니다.</p>}
      </section>
      {!personal &&
        current &&
        (mobile ? (
          <WorkspaceDrawer
            title={current.name || current.siteid}
            className="hours-sheet"
            onClose={() => {
              if (leaveHours()) choose(null);
            }}
          >
            {editor}
          </WorkspaceDrawer>
        ) : (
          editor
        ))}
    </div>
  );
}
