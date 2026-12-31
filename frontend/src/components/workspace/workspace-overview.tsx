"use client";
import { withWeekday } from "@/lib/relative-day";
import {hospitalVisits, linkedPmDates} from "./pm-planning";
import {nextVisits} from "./visit-preparations";
import {VisitChecklist,VisitMark} from "./visit-checklist";
import AnimatedDetails from "@/components/common/animated-details";

import InspectionMemo from "./inspection-memo";
import PreparationActions from "./preparation-actions";
import PreparationComposer from "./preparation-composer";
import OverviewHelp from "./overview-help";
import DayComposer from "./day-composer";
import ChevronRightIcon from "@/components/icons/chevron-right-icon";

import CircleLoader from "@/components/icons/circle-loader";

import Link from "@/components/common/app-link";
import InspectionDueDate from "./inspection-due-date";
import InspectionSourceRecord, { RecordDocumentIcon } from "./inspection-source-record";
import PmDateEditor from "./pm-date-editor";
import WorkspaceSearch from "./workspace-search";
import { groupRecentWorkByWeek, recentWorkWindow } from "./recent-work-weeks";
import WorkspaceDrawer from "./workspace-drawer";
import OverviewDetail from "./overview-detail";
import { useMobileWorkspace } from "@/hooks/use-mobile-workspace";
import { openWorkspaceOverlay, useRouter } from "./overlay-navigation";
import { useEffect, useMemo, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useAuth } from "@/components/provider/auth-provider";
import type { WorkRecord,WorkSchedule } from "./workspace-data";
import { apiFetch } from "@/lib/api";
import { showToast } from "@/lib/toast";
import type { ImportedMaintenance } from "@/hooks/use-imported-hospital-assets-query";
import {
  useWorkspace,
  usePlanning,
  dayString,
  dateLabel,
  errorText,
  serviceLabels,
  statusLabels,
  scheduleTimeLabel,
  scheduleCategory,
} from "./workspace-data";

import {
  calendarDays,

  addCalendarMonths,
  daysBetween,
  nextDue,
} from "./work-planning";
import { PageHeading, Empty, ErrorState } from "./workspace-pages";
type Summary = {
  key: string;
  siteId: string | null;
  siteName: string;
  title: string;
  date: string;
  type: string;
  status: string;
  href: string;
  recordId?: number;
  assetChange?: boolean;
  acrKind?: string;
  countsAsPm?: boolean;
};
type Due = {
  siteId: string;
  siteName: string;
  type: string;
  date: string;
  days: number;
  scheduled?: WorkSchedule;
  lastPmDate?: string;
  lastVisitDate?: string | null;
  automaticDate?: string | null;
};
function calendarColor(type: string) {
  if (type === "PM") return "gcal-pm";
  if (type.startsWith("ACR")) return "gcal-acr";
  if (["leave", "annual"].includes(type)) return "gcal-leave";
  if (["REPAIR", "COLDHEAD", "INSTALL"].includes(type)) return "gcal-repair";
  if (type === "CALL") return "gcal-call";
  if (type === "office") return "gcal-office";
  if (type === "edu") return "gcal-edu";
  return "gcal-other";
}
// Share the current month's records with the recent-weeks panel.
function monthQueries(month: string, today: string, user?: number) {
  const days = calendarDays(month);
  const from = days[0], to = days[days.length - 1];
  const recent = recentWorkWindow(today);
  const current = month === today.slice(0,7);
  const start = current && recent.from < from ? recent.from : from;
  const end = current && recent.to > to ? recent.to : to;
  return {
    records: {
      queryKey:["workspace-records","calendar",user,start,end],
      queryFn:()=>apiFetch<WorkRecord[]>(`/workspace/records/calendar?from=${start}&to=${end}`),
      staleTime:60_000,
    },
    legacy: {
      queryKey:["workspace-legacy-history",user,from,to],
      queryFn:()=>apiFetch<{items:{key:string;siteId:string;siteName:string;date:string;maintenance:ImportedMaintenance}[];failedSites:string[]}>(`/workspace/legacy-history?from=${from}&to=${to}`),
      staleTime:300_000,
    },
    schedules: {
      queryKey:["workspace-schedules",user,from,to,true],
      queryFn:()=>apiFetch<WorkSchedule[]>(`/workspace/schedules?overview=true&from=${from}&to=${to}`),
      staleTime:30_000,
    },
  };
}

export default function OverviewPage() {
  const [clock,setClock]=useState(()=>new Date());
  useEffect(()=>{
    const tick=()=>setClock(new Date());
    const timer=window.setInterval(tick,30000);
    window.addEventListener("focus",tick);
    return ()=>{window.clearInterval(timer);window.removeEventListener("focus",tick);};
  },[]);
  const today = dayString(clock);
  const now=today+"T"+clock.toLocaleTimeString("en-GB",{timeZone:"Asia/Seoul",hour:"2-digit",minute:"2-digit",hourCycle:"h23"});
  const [checking,setChecking]=useState<number|null>(null);
  const mobile = useMobileWorkspace();
  const [searchOpen, setSearchOpen] = useState(false);
  const [detailHref, setDetailHref] = useState<string | null>(null);
  const calendarGesture = useRef<{ id: number; x: number; y: number } | null>(null);
  const calendarAxis = useRef<"horizontal" | "vertical" | null>(null);
  useEffect(() => {
    const lockHorizontalScroll = (event: TouchEvent) => {
      const start = calendarGesture.current;
      if (!start || event.touches.length !== 1 || !(event.target instanceof Element) || !event.target.closest(".overview-calendar-inner")) return;
      const dx = Math.abs(event.touches[0].clientX - start.x);
      const dy = Math.abs(event.touches[0].clientY - start.y);
      if (!calendarAxis.current && Math.max(dx, dy) >= 5) {
        calendarAxis.current = dx > dy * 1.2 ? "horizontal" : "vertical";
      }
      if (calendarAxis.current === "horizontal" && event.cancelable) event.preventDefault();
    };
    document.addEventListener("touchmove", lockHorizontalScroll, { passive: false, capture: true });
    return () => document.removeEventListener("touchmove", lockHorizontalScroll, true);
  }, []);
  const suppressCalendarClick = useRef(false);
  const calendarTransitioning = useRef(false);
  const [month, setMonthValue] = useState(today.slice(0, 7)),
    [selected, setSelected] = useState(today),
    [dayOpen, setDayOpen] = useState(false),
    [error, setError] = useState("");
  const [openChecklist,setOpenChecklist]=useState<number>();
  const [monthDirection,setMonthDirection] = useState(1);
  const setMonth = (value:string|((current:string)=>string)) => { const next=typeof value === "function" ? value(month) : value; setMonthDirection(next < month ? -1 : 1); setMonthValue(next); };
  const { session } = useAuth();
  const router = useRouter();
  const [deletingSchedule, setDeletingSchedule] = useState<number | null>(null);
  const [scheduleError, setScheduleError] = useState("");
  const recentRange = recentWorkWindow(today);
  const days = calendarDays(month);
  const scope = session?.id;
  const queries = monthQueries(month,today,scope);
  const records = useQuery({...queries.records, enabled:!!session});
  const recent = useQuery({...monthQueries(today.slice(0,7),today,scope).records, enabled:!!session});
  const legacy = useQuery({...queries.legacy, enabled:!!session});
  const { sites, schedules } = useWorkspace({
    records:false, scheduleFrom:days[0], scheduleTo:days[days.length-1], overview:true,
  });
  const planning = usePlanning(), qc = useQueryClient();
  const ready = records.isSuccess && schedules.isSuccess && legacy.isSuccess;
  useEffect(()=>{
    if (!ready || !scope) return;
    const timer = setTimeout(()=>{
      for(const offset of [-1,1]) {
        const neighbor = addCalendarMonths(month+"-01",offset).slice(0,7);
        const next = monthQueries(neighbor,today,scope);
        void qc.prefetchQuery(next.records);
        void qc.prefetchQuery(next.legacy);
        void qc.prefetchQuery(next.schedules);
      }
    },250);
    return ()=>clearTimeout(timer);
  },[ready,scope,month,today,qc]);
  const summaries: Summary[] = useMemo(
    () =>
      [
        ...(records.data || []).map((r) => {

          return {
            key: "new-" + r.id,
            recordId: r.id,
            assetChange: !!r.assetChange,
            siteId: r.siteId,
            siteName: r.siteName || "일반 업무",
            title: r.title,
            date: r.workDate,
            type: r.kind === "FIELD" ? r.serviceType || "ETC" : "GENERAL",
            status: r.status,
            href: `/work/${r.id}`,
            acrKind: r.acrKind ?? undefined,
            countsAsPm:
              !!r.countsAsPm,
          };
        }),
        ...(legacy.data?.items || []).map((item) => ({
          key: item.key,
          siteId: item.siteId,
          siteName: item.siteName,
          title:
            item.maintenance.serviceTitle || item.maintenance.equipmentName,
          date: item.date,
          type: item.maintenance.serviceType || "ETC",
          status: item.maintenance.status,
          href: `/sites/${Number(item.siteId) || item.siteId}`,
        })),
      ].sort((a, b) => b.date.localeCompare(a.date)),
    [records.data, legacy.data],
  );
  const activeVisits = hospitalVisits(schedules.data??[],now);
  const linked = linkedPmDates(activeVisits);
  const plans=new Map(planning.data?.plans.map(p=>[p.siteId,p]));
  const due: Due[] = [];
  for (const site of sites.data || []) {
    const plan = plans.get(site.siteDb);
    const pm=plan?.lastPmDate??undefined, full=plan?.lastAcrFullDate??undefined, doc=plan?.lastAcrDocDate??undefined;
    for (const [type, date] of [
      ["PM", nextDue(pm, plan?.pmOverride, plan?.pmIntervalMonths ?? 2)],
      ["ACR 정밀", nextDue(full, plan?.acrFullOverride, 36)],
      ["ACR 서류", nextDue(doc, plan?.acrDocOverride, 12)],
    ] as [string, string | null][]) {
      if (date && !(type==="PM" && linked.has(site.siteDb+":"+date)))
        due.push({
          siteId: site.siteDb,
          siteName: site.name || site.siteDb,
          type,
          date,
          days: daysBetween(date, today),

          lastPmDate: pm,
          lastVisitDate: plan?.lastVisitDate,
          automaticDate: type === "PM" ? nextDue(pm, null, plan?.pmIntervalMonths ?? 2) : type === "ACR 정밀" ? nextDue(full, null, 36) : nextDue(doc, null, 12),
        });
    }
  }
  const upcomingDue:Due[] = due.filter(d=>d.days<=45);
  for(const scheduled of activeVisits) {
    const siteId=scheduled.siteId!;
    const date=scheduled.startAt.slice(0,10);
    const days=daysBetween(date,today);
    if(days<=45) upcomingDue.push({siteId,siteName:scheduled.siteName||siteId,
      type:scheduled.serviceType||"ETC",date,days,scheduled,lastPmDate:plans.get(siteId)?.lastPmDate??undefined});
  }
  upcomingDue.sort((a,b)=>a.days-b.days || (a.scheduled?.startAt??"9999").localeCompare(b.scheduled?.startAt??"9999"));
  const preparations = planning.data?.preparations || [];
  // Negative IDs distinguish calculated visits from persisted schedule IDs.
  const autoPm = due.filter(d=>d.type==="PM" && !d.scheduled);
  const autoIds = new Map(autoPm.map((d,index)=>[d.siteId,-index-1]));
  const {visits,dates}=nextVisits(schedules.isPlaceholderData?[]:[
    ...activeVisits,
    ...autoPm.map(d=>({id:autoIds.get(d.siteId)!,siteId:d.siteId,startAt:d.date+"T00:00",endAt:d.date+"T23:59"})),
  ], preparations, now);
  const preparationGroups = Array.from(
    preparations.reduce((groups, item) => {
      const key = item.siteId || "general";
      const group = groups.get(key) || { siteId: item.siteId, siteName: item.siteName || "일반 업무", items: [] as typeof preparations };
      group.items.push(item);
      groups.set(key, group);
      return groups;
    }, new Map<string, { siteId: string | null; siteName: string; items: typeof preparations }>()),
    ([key, group]) => ({ key, ...group }),
  ).sort((a, b) => a.siteName.localeCompare(b.siteName, "ko"));
  const recentRecords = (recent.data || []).filter(r=>r.workDate>=recentRange.from && r.workDate<=recentRange.to);
  const recentWeeks = groupRecentWorkByWeek(recentRecords);
  const visibleSchedules=(schedules.data??[]).filter(s=>s.startAt.slice(0,10)<=days[days.length-1] && s.endAt.slice(0,10)>=days[0]);
  const dayRecords = summaries.filter((r) => r.date === selected);
  const daySchedules = (schedules.data || []).filter(
    (s) =>
      s.startAt.slice(0, 10) <= selected && s.endAt.slice(0, 10) >= selected,
  );
  const dayDue = due.filter((d) => !d.scheduled && d.date === selected);
  const recordsLoading =
    sites.isPending || records.isPending || legacy.isPending;
  const recordsFailed =
    !!(sites.error || records.error || legacy.error) ||
    !!legacy.data?.failedSites.length;
  const planningLoading = recordsLoading || planning.isPending || schedules.isPending;
  const planningFailed = recordsFailed || !!planning.error || !!schedules.error;
  function retryRecords() {
    void sites.refetch();
    void records.refetch();
    void legacy.refetch();
  }
  function retryPlanning() {
    retryRecords();
    void schedules.refetch();
    void planning.refetch();
  }
  async function check(id: number, done: boolean) {
    if(checking!==null)return;
    setChecking(id);
    setError("");
    try {
      await apiFetch(`/workspace/preparations/${id}`, {
        method: "PATCH",
        body: JSON.stringify({ done }),
      });
      qc.setQueryData<typeof planning.data>(["workspace-planning",session?.id],data=>data&&({
        ...data,preparations:data.preparations.map(item=>item.id===id?{...item,done}:item)
      }));
      if (done) showToast("완료했습니다. 24시간 뒤 목록에서 사라집니다.");
      await qc.invalidateQueries({ queryKey: ["workspace-planning"] });
    } catch (e) {
      setError(errorText(e));
    } finally { setChecking(null); }
  }
  const [deletingRecord, setDeletingRecord] = useState<number | null>(null);
  const [recordError, setRecordError] = useState("");
  async function removeRecord(id: number) {
    if (deletingRecord !== null || !window.confirm("이 업무기록을 삭제할까요?")) return;
    setDeletingRecord(id); setRecordError("");
    try {
      await apiFetch(`/workspace/records/${id}`, { method: "DELETE" });
      await Promise.all(["workspace-records", "workspace-schedules", "workspace-planning"].map(key => qc.invalidateQueries({ queryKey: [key] })));
    } catch (error) { setRecordError(errorText(error)); }
    finally { setDeletingRecord(null); }
  }
  async function removeSchedule(id: number) {
    if (deletingSchedule !== null || !window.confirm("이 일정을 삭제할까요?")) return;
    setDeletingSchedule(id);
    setScheduleError("");
    try {
      await apiFetch(`/workspace/schedules/${id}`, { method: "DELETE" });
      await qc.invalidateQueries({ queryKey: ["workspace-schedules"] });
    } catch (e) {
      setScheduleError(errorText(e));
    } finally {
      setDeletingSchedule(null);
    }
  }
  return (
    <main className="work-page work-overview" aria-label="업무 현황">
      <PageHeading
        title="업무 현황"
        description="점검 예정일, 일정과 방문 전 확인사항을 한눈에 확인하세요."
        action={
          <div className="overview-heading-actions">
            <Link className="work-secondary" href="/work">
              <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden="true">
                <path d="M8 6h13M8 12h13M8 18h13M3 6h.5M3 12h.5M3 18h.5" />
              </svg>
              업무기록 목록
            </Link>
            <Link className="work-secondary hospital-register" href={`/schedule?date=${selected}&new=1`}>
              <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden="true">
                <path d="M12 5v14M5 12h14" />
              </svg>
              작성
            </Link>
          </div>
        }
      />
      <section aria-label="일정 달력" className="work-panel work-calendar" aria-busy={records.isFetching || schedules.isFetching || legacy.isFetching}>
        <div className="work-calendar-toolbar">
          <div className="calendar-month-navigation">
          <button
            type="button"
            aria-label="이전 달"
            onClick={() =>
              setMonth(addCalendarMonths(month + "-01", -1).slice(0, 7))
            }
          >
            <ChevronRightIcon className="rotate-180" />
          </button>
          <label className="overview-month-picker">
            <strong aria-hidden="true">{Number(month.slice(0, 4))}년 {Number(month.slice(5))}월</strong>
            <span className="sr-only">조회 연월</span>
            <input
              type="month"
              value={month}
              onChange={(e) => {
                if (e.target.value) setMonth(e.target.value);
              }}
            />
          </label>
          <button
            type="button"
            aria-label="다음 달"
            onClick={() =>
              setMonth(addCalendarMonths(month + "-01", 1).slice(0, 7))
            }
          >
            <ChevronRightIcon />
          </button>
          </div>
          <button type="button" className="overview-search-trigger calendar-toolbar-action" aria-label="업무기록·일정 검색" aria-haspopup="dialog" onClick={() => setSearchOpen(true)}>
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><circle cx="10" cy="10" r="7" /><path d="m15 15 6 6" /></svg><span>검색</span>
          </button>
          <Link className="calendar-toolbar-action calendar-records-link" href="/work">업무기록</Link>
          {<button type="button" className="work-calendar-today calendar-toolbar-action" onClick={() => { setMonth(today.slice(0, 7)); setSelected(today); }}><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><rect x="3.5" y="5" width="17" height="16" rx="3" /><path d="M8 3v4m8-4v4M4 11h16" /><circle cx="12" cy="16" r="1" fill="currentColor" stroke="none" /></svg><span>오늘</span></button>}
        </div>
        {planningFailed && (
          <CalendarLoadState
            label="달력"
            failed={planningFailed}
            pending={false}
            retry={retryPlanning}
          />
        )}
        <div key={month} className={`relative overview-calendar-inner calendar-month-enter${monthDirection < 0 ? " calendar-month-back" : ""}`}
          onTouchStart={(event) => {
            if (calendarTransitioning.current) return;
            calendarAxis.current = null;
            suppressCalendarClick.current = false;
            if (event.touches.length !== 1) { calendarGesture.current = null; return; }
            const touch = event.touches[0];
            calendarGesture.current = { id: touch.identifier, x: touch.clientX, y: touch.clientY };
          }}
          onTouchMove={(event) => {
            const start = calendarGesture.current;
            if (!start || event.touches.length !== 1) return;
            const dx = event.touches[0].clientX - start.x;
            if (calendarAxis.current === "vertical") {
              calendarGesture.current = null;
              event.currentTarget.style.transform = "";
              event.currentTarget.style.opacity = "";
              return;
            }
            if (calendarAxis.current !== "horizontal") return;
            suppressCalendarClick.current = true;
            if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
            event.currentTarget.style.transform = `translateX(${dx * 0.55}px)`;
            event.currentTarget.style.opacity = String(Math.max(0.35, 1 - Math.abs(dx * 0.55) / event.currentTarget.clientWidth));
          }}
          onTouchEnd={async (event) => {
            const start = calendarGesture.current;
            calendarGesture.current = null;
            if (!start) return;
            const touch = Array.from(event.changedTouches).find(touch => touch.identifier === start.id);
            if (!touch) return;
            const dx = touch.clientX - start.x;
            const node = event.currentTarget;
            const commit = calendarAxis.current === "horizontal" && Math.abs(dx) > 45;
            const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
            if (!commit) {
              if (!reduce) node.animate([{ transform: node.style.transform || "translateX(0)", opacity: node.style.opacity || "1" }, { transform: "translateX(0)", opacity: 1 }], { duration: 150, easing: "ease-out" });
              node.style.transform = "";
              node.style.opacity = "";
              return;
            }
            suppressCalendarClick.current = true;
            calendarTransitioning.current = true;
            if (!reduce) {
              const exit = node.animate([
                { transform: node.style.transform || "translateX(0)", opacity: node.style.opacity || "1" },
                { transform: `translateX(${node.clientWidth * (dx < 0 ? -0.5 : 0.5)}px)`, opacity: 0 },
              ], { duration: 135, easing: "ease-out", fill: "forwards" });
              try { await exit.finished; } catch { calendarTransitioning.current = false; return; }
            }
            setMonth(current => addCalendarMonths(current + "-01", dx < 0 ? 1 : -1).slice(0, 7));
            calendarTransitioning.current = false;
          }}
          onTouchCancel={event => {
            calendarGesture.current = null;
            event.currentTarget.style.transform = "";
            event.currentTarget.style.opacity = "";
          }}
          onPointerDown={(event) => {
            if (event.pointerType === "touch") return;
            if (!event.isPrimary || event.button !== 0) return;
            suppressCalendarClick.current = false;
            calendarGesture.current = { id: event.pointerId, x: event.clientX, y: event.clientY };
          }}
          onPointerMove={(event) => {
            if (event.pointerType === "touch") return;
            const start = calendarGesture.current;
            if (!start || start.id !== event.pointerId) return;
            const dx = event.clientX - start.x;
            const dy = event.clientY - start.y;
            if (Math.abs(dy) > 20 && Math.abs(dy) > Math.abs(dx)) {
              calendarGesture.current = null;
              return;
            }
            if (Math.abs(dx) > 12 && Math.abs(dx) > Math.abs(dy) * 1.4) {
              suppressCalendarClick.current = true;
              event.currentTarget.setPointerCapture(event.pointerId);
            }
          }}
          onPointerUp={(event) => {
            if (event.pointerType === "touch") return;
            const start = calendarGesture.current;
            calendarGesture.current = null;
            if (!start || start.id !== event.pointerId) return;
            const dx = event.clientX - start.x;
            const dy = event.clientY - start.y;
            if (Math.abs(dx) >= 50 && Math.abs(dx) > Math.abs(dy) * 1.4) {
              suppressCalendarClick.current = true;
              setMonth((current) => addCalendarMonths(current + "-01", dx < 0 ? 1 : -1).slice(0, 7));
            }
          }}
          onPointerCancel={event => { if (event.pointerType !== "touch") calendarGesture.current = null; }}
          onClickCapture={(event) => {
            if (suppressCalendarClick.current) {
              event.preventDefault();
              event.stopPropagation();
              suppressCalendarClick.current = false;
            }
          }}
        >
        {planningLoading && !planningFailed && !dayOpen && (
          <div className="pointer-events-none absolute inset-0 z-10 grid place-items-center">
            <CircleLoader size="lg" inline label="달력 불러오는 중" className="rounded-full bg-white/95 p-2 shadow-sm dark:bg-background-dark-card" />
          </div>
        )}
        <div className="work-calendar-grid weekdays">
          {["일", "월", "화", "수", "목", "금", "토"].map((w) => (
            <span key={w}>{w}</span>
          ))}
        </div>
        <div className="work-calendar-grid">
          {days.map((day) => {
            const logs = summaries.filter((r) => r.date === day),
              events = visibleSchedules.filter(
                (s) =>
                  s.startAt.slice(0, 10) <= day && s.endAt.slice(0, 10) >= day,
              ),
              dueItems = due.filter((d) => !d.scheduled && d.date === day);
            const tags = [
              ...events.map((s) => ({
                title: `${s.siteName ? `${s.siteName} · ` : ""}${s.body?.trim() || s.title} · ${s.serviceType === "PM" ? "PM" : scheduleCategory(s)}`,
                type: calendarColor(
                  s.siteId ? s.serviceType || "ETC" : s.personalKind || "etc",
                ),
              })),
              ...logs.map((r) => ({
                title: `${r.siteName} · ${r.type === "PM" ? "PM" : serviceLabels[r.type] || r.title}`,
                type: calendarColor(r.type),
              })),
              ...dueItems.map((d) => ({
                title: `${d.siteName} · ${d.type}`,
                type: calendarColor(d.type),
              })),
            ];
            const isActive = dayOpen && selected === day;
            return (
              <button
                key={day}
                type="button"
                aria-label={`${dateLabel(day)}, 기록 ${logs.length}건, 일정 ${events.length}건, 점검 예정 ${dueItems.length}건${dates.has(day)?", 준비물 있음":""}`}
                aria-haspopup="dialog"
                aria-current={today === day ? "date" : undefined}
                aria-expanded={isActive}
                className={`work-calendar-day ${day.slice(0, 7) !== month ? "outside" : ""} ${isActive ? "selected" : ""} ${today === day ? "today" : ""}`}
                onClick={() => {
                  setOpenChecklist(undefined);
                  setSelected(day);
                  setScheduleError("");
                  setDayOpen(true);
                }}
              >
                <span>{Number(day.slice(8))}</span>
                {dates.has(day)&&<VisitMark/>}
                <div className="work-calendar-tags">
                  {tags.map((t, i) => (
                    <span
                      className={t.type}
                      title={t.title}
                      key={i}
                    >
                      {t.title}
                    </span>
                  ))}

                </div>
              </button>
            );
          })}
        </div>
        </div>
        <div className="work-calendar-legend">
          <span className="gcal-pm">● PM</span>
          <span className="gcal-acr">● ACR</span>
          <span className="gcal-leave">● 휴가</span>
          <span className="gcal-repair">● 교체·설치</span>
          <span className="gcal-call">● 콜</span>
          <span className="gcal-office">● 사무실</span>
          <span className="gcal-edu">● 교육·세미나</span>
          <span className="gcal-other">● 기타</span>
          {!!dates.size&&<VisitMark legend/>}
        </div>
      </section>
      {searchOpen && <WorkspaceSearch onClose={() => setSearchOpen(false)} onOpenDetail={mobile ? setDetailHref : undefined} />}
      {dayOpen && (
        <WorkspaceDrawer
          onClose={() => setDayOpen(false)}
          title={dateLabel(selected)}
          onOpenDetail={mobile ? setDetailHref : undefined}
        >
          <section
            className="day-agenda-section agenda-panel"
          >
            <div className="day-section-toolbar">
              <h3>
                작성된 업무기록
                {!recordsLoading && !recordsFailed
                  ? ` (${dayRecords.length})`
                  : ""}
              </h3>
              <a className="work-secondary calendar-work-create" href={`/work/create?date=${selected}`}>업무기록 작성</a>


            </div>
            <CalendarLoadState
              label="업무기록"
              failed={recordsFailed}
              pending={recordsLoading}
              retry={retryRecords}
            />
            {recordError && <p className="work-error" role="alert">{recordError}</p>}
            {dayRecords.length ? (
              <div className="agenda-list">
                {dayRecords.map((r) => (
                  <article className="agenda-item" key={r.key}>
                  <DayEntry
                    href={r.href}
                    completed={r.status === "COMPLETED"}
                    type={
                      r.type === "PM" ? "정기점검(PM)" : serviceLabels[r.type] || "기타"
                    }
                    title={r.siteName}
                    description={r.title !== r.siteName ? r.title : undefined}
                    meta={statusLabels[r.status] || r.status}
                  />
                  {r.recordId && <div className="agenda-actions">
                    <Link className="work-secondary" href={`/work/${r.recordId}?edit=1`}>수정</Link>
                    {!r.assetChange && <button type="button" className="action-danger" disabled={deletingRecord !== null} onClick={() => void removeRecord(r.recordId!)}>삭제</button>}
                  </div>}
                  </article>
                ))}
              </div>
            ) : !recordsLoading && !recordsFailed ? (
              <div className="day-empty-card"><p className="day-empty">작성된 업무기록이 없습니다.</p></div>
            ) : null}
          </section>
          <section
            className="day-agenda-section agenda-panel"
          >
            <div className="day-section-toolbar">
              <h3>
                등록한 일정{" "}
                {!schedules.isPending && !schedules.error
                  ? `(${daySchedules.length})`
                  : ""}
              </h3>


            </div>
            <CalendarLoadState
              label="일정"
              failed={!!schedules.error}
              pending={schedules.isPending}
              retry={() => {
                void schedules.refetch();
              }}
            />
            {scheduleError && <p role="alert" className="work-error">{scheduleError}</p>}
            {error && <p role="alert" className="work-error">{error}</p>}
            {daySchedules.length ? (
              <div className="agenda-list">
                {daySchedules.map((s) => {
                  const visit=visits.get(s.id);
                  return (
                  <div className="agenda-item" key={s.id}>
                  <DayEntry
                    href={`/schedule?date=${selected}#schedule-${s.id}`}
                    schedule
                    type={s.serviceType === "PM" ? "정기점검(PM)" : scheduleCategory(s)}
                    title={s.siteName || s.body?.trim() || s.title}
                    description={s.siteName ? s.body?.trim() || s.title : undefined}
                    meta={scheduleTimeLabel(s.startAt, s.endAt)}
                  />
                  {s.serviceType==="PM" && s.siteId && <div className="pm-agenda-history">
                    <InspectionSourceRecord previous siteId={s.siteId} type="PM" before={s.startAt.slice(0,10)} lastPmDate={planning.data?.plans.find(plan=>plan.siteId===s.siteId)?.lastPmDate??undefined} onOpen={openWorkspaceOverlay}/>
                  </div>}
                  {visit?.date===selected && <VisitChecklist key={visit.date+today} items={visit.items} today={selected===today||openChecklist===s.id} busy={checking} check={check}/>}
                  <div className="agenda-actions">
                    {s.serviceType === "PM" && s.siteId && <PmDateEditor compact siteId={s.siteId} date={s.startAt.slice(0,10)} schedule={s} />}
                    {!!session && <>
                      <Link className="work-secondary" href={`/schedule?date=${selected}&edit=${s.id}`}>수정</Link>
                      <button type="button" className="action-danger" disabled={deletingSchedule !== null} onClick={() => void removeSchedule(s.id)}>삭제</button>
                    </>}
                  </div>
                  </div>
                );})}
              </div>
            ) : !schedules.isPending && !schedules.error ? (
              <div className="day-empty-card"><p className="day-empty">등록된 일정이 없습니다.</p></div>
            ) : null}
          </section>
          <CalendarLoadState
            label="점검 기한"
            failed={planningFailed}
            pending={planningLoading}
            retry={retryPlanning}
          />
          {!!dayDue.length && (
            <section className="day-agenda-section day-due-section">
              <h3 className="inspection-due-heading">자동 계산된 예정 (PM·ACR)</h3>
              <div className="inspection-due-list">{dayDue.map(d => {
                const visit = d.type==="PM" ? visits.get(autoIds.get(d.siteId)!) : undefined;
                const plan = planning.data?.plans.find(p => p.siteId === d.siteId);
                const type = d.type === "PM" ? "PM" : d.type.includes("정밀") ? "ACR_FULL" : "ACR_DOC";
                const override = type === "PM" ? plan?.pmOverride : type === "ACR_FULL" ? plan?.acrFullOverride : plan?.acrDocOverride;
                return <article key={`${d.siteId}-${type}`} className="inspection-due-row">
                  <div className="inspection-due-name">
                    <strong>{d.siteName}</strong>
                    <span className="inspection-due-badge">{type === "PM" ? "정기점검(PM)" : d.type}</span>
                  </div>
                  <div className="day-due-history">
                    <InspectionSourceRecord previous lastPmDate={d.lastPmDate} siteId={d.siteId} type={d.type} onOpen={openWorkspaceOverlay} />
                    <InspectionMemo siteId={d.siteId} type={type} preview />
                  </div>
                  <InspectionDueDate siteId={d.siteId} type={type} date={d.date} overridden={!!override} automaticDate={d.automaticDate || null}>
                    <InspectionMemo siteId={d.siteId} type={type} />
                    <Link href={`/sites/${d.siteId}#inspection-plan`}>병원 보기</Link>
                    <Link className="write-log" href={`/work/new?site=${encodeURIComponent(d.siteId)}&date=${d.date}&type=${type === "PM" ? "PM" : "ACR"}&pmDue=${type==="PM"?d.date:""}&acrKind=${type === "ACR_FULL" ? "full" : "doc"}`}>일지 작성 →</Link>
                  </InspectionDueDate>
                  {visit && <VisitChecklist key={visit.date+today} items={visit.items} today={selected===today||openChecklist===autoIds.get(d.siteId)} busy={checking} check={check}/>}
                </article>;
              })}</div>
            </section>
          )}
          <DayComposer key={selected} date={selected} />
        </WorkspaceDrawer>
      )}
      <div className="overview-folds">
        <AnimatedDetails
          id="work-due"
          className="overview-fold"
        >
          <summary>
            <ChevronRightIcon className="overview-fold-chevron" />
            <span className="overview-fold-title">다가오는 일정</span><OverviewHelp title="다가오는 일정 안내" body="45일 이내의 병원 방문과 PM·ACR 예정, 기한이 지난 점검을 표시합니다. 연결된 PM은 방문 일정만 표시합니다. 준비물은 병원별 가장 가까운 방문에 표시하며 같은 날에는 등록 일정을 우선합니다." />
            <small>
              45일 이내
              {!planningLoading && !planningFailed
                ? ` · ${upcomingDue.length}건`
                : ""}
            </small>
          </summary>
          <div className="overview-fold-body">
            <div className="work-panel">
              <CalendarLoadState
                label="점검 기한"
                failed={planningFailed}
                pending={planningLoading}
                retry={retryPlanning}
              />
              {upcomingDue.map((d) => {
                const visitId=d.scheduled?.id??(d.type==="PM"?autoIds.get(d.siteId):undefined);
                const visit=visitId===undefined?undefined:visits.get(visitId);
                const openDay=()=>{setOpenChecklist(visitId);setSelected(visit?.date??d.date);setScheduleError("");setDayOpen(true);};
                return <div className="work-due-row" key={d.scheduled?"s"+d.scheduled.id:d.siteId+d.type}>
                  <div className="overview-due-content">
                    <Link href={`/sites/${d.siteId}`}><strong>{d.siteName}</strong></Link>
                    <span className="overview-due-type">{d.scheduled?scheduleCategory(d.scheduled):d.type==="PM"?"정기점검(PM)":d.type}</span>
                    {visit && <button type="button" className="due-prep" onClick={openDay}><VisitMark legend/>{visit.items.filter(i=>!i.done).length}건</button>}
                  </div>
                  <div className="due-history">
                    {d.scheduled && <button type="button" className="visit-subject" onClick={openDay}>{d.scheduled.body?.trim()||d.scheduled.title}</button>}
                    {(!d.scheduled||d.type==="PM") && <InspectionSourceRecord previous lastPmDate={d.lastPmDate} siteId={d.siteId} type={d.type} onOpen={openWorkspaceOverlay} />}
                  </div>
                  {d.type !== "PM" ? (
                    d.scheduled ? (
                      <button type="button" className="due-readonly" onClick={openDay}>
                        방문일 {withWeekday(d.date)}
                      </button>
                    ) : (
                      <div className="inspection-due-date">
                        <label htmlFor={`due-${d.siteId}-${encodeURIComponent(d.type)}`}>예정일</label>
                        <input
                          id={`due-${d.siteId}-${encodeURIComponent(d.type)}`}
                          aria-label={`${d.type} 예정일`}
                          readOnly
                          type="text"
                          value={d.date.replaceAll("-", ". ") + "."}
                        />
                      </div>
                    )
                  ) :
                    d.scheduled ? <PmDateEditor siteId={d.siteId} schedule={d.scheduled} date={d.date}/> : <InspectionDueDate siteId={d.siteId} type="PM" date={d.date} overridden={!!plans.get(d.siteId)?.pmOverride} automaticDate={d.automaticDate||null} />}
                  <span className={`work-badge overview-due-count ${d.days < 0 && !d.scheduled ? "overdue" : d.days <= 14 ? "soon" : ""}`}>{d.days < 0 ? d.scheduled?"진행 중":`${-d.days}일 지남` : `D-${d.days}`}</span>
                </div>;
              })}
              {!upcomingDue.length && !planningLoading && !planningFailed && (
                <Empty>45일 이내 예정된 일정이 없습니다.</Empty>
              )}
            </div>
          </div>
        </AnimatedDetails>
        <AnimatedDetails
          id="work-preparation"
          className="overview-fold"
        >
          <summary>
            <ChevronRightIcon className="overview-fold-chevron" />
            <span className="overview-fold-title">방문 전 확인사항</span><OverviewHelp title="방문 전 확인사항 안내" body="직접 작성하거나 업무기록에 작성한 방문 전 확인사항을 병원별로 표시합니다. 완료한 항목은 체크해주세요." />
            <small className="overview-preparation-actions"><PreparationComposer sites={sites.data || []} /><span>{preparations.filter((p) => !p.done).length}건 남음</span></small>
          </summary>
          <div className="overview-fold-body">
            {error && (
              <p
                className="work-error"
                role="alert"
              >
                {error}
              </p>
            )}
            {planning.error ? (
              <ErrorState
                error={planning.error}
                retry={() => void planning.refetch()}
              />
            ) : (
              <div className="work-panel">
                {preparationGroups.map((group) => {
                  const remaining = group.items.filter((item) => !item.done).length;
                  return (
                    <section className="overview-preparation-group" key={group.key}>
                      <h3>
                        {group.siteId ? <button type="button" onClick={() => mobile ? setDetailHref(`/sites/${group.siteId}`) : router.push(`/sites/${group.siteId}`)}>{group.siteName} <span aria-hidden="true">›</span></button> : group.siteName}
                        <small className={remaining === 0 ? "all-done" : undefined}>
                          {mobile && remaining === 0 ? "모두 완료" : `${remaining}건 남음`}
                        </small>
                      </h3>
                      {group.items.map((p) => (
                        <div key={p.id} className="preparation-row">
                        <label className={`work-preparation ${p.done ? "done" : ""}`}>
                          <input type="checkbox" checked={p.done} disabled={checking!==null} onChange={(e) => void check(p.id, e.target.checked)} />
                          <strong>{p.content}</strong>
                        </label>
                        <PreparationActions item={p}/>
                        </div>
                      ))}
                    </section>
                  );
                })}
                {!preparations.length && (
                  <Empty>
                    등록된 확인사항이 없습니다.
                  </Empty>
                )}
              </div>
            )}
          </div>
        </AnimatedDetails>
        <AnimatedDetails className="overview-fold">
          <summary>
            <ChevronRightIcon className="overview-fold-chevron" />
            <span className="overview-fold-title">최근 업무기록</span><OverviewHelp title="최근 업무기록 안내" body="이번 주와 이전 4주의 업무기록을 표시합니다." />
            <small>
              {recent.isPending
                ? <CircleLoader size="xs" inline />
                : recent.isError
                  ? "조회 실패"
                  : `${recentRecords.length}건`}
            </small>
          </summary>
          <div className="overview-fold-body">


            {recent.isError ? (
              <ErrorState
                error={recent.error}
                retry={() => void recent.refetch()}
              />
            ) : (
              <div className="work-panel">
                {recentWeeks.map((week) => (
                  <section className="recent-work-week" key={week.key} aria-label={`${week.year}년 ${week.label}`}>
                    <h3 className="recent-work-week-heading"><span>{week.label}</span><small>{week.records.length}건</small></h3>
                    {week.records.map((r) => (
                  <Link
                    href={`/work/${r.id}`}
                    className="work-overview-record recent-work-record"
                    key={r.id}
                  >
                    <div className="recent-record-site">
                      {r.siteName && <strong>{r.siteName}</strong>}
                      <span className="overview-due-type">
                        {r.kind === "GENERAL" ? "일반 업무" : serviceLabels[r.serviceType || ""] || "현장 서비스"}
                      </span>
                    </div>
                    <div className="recent-record-details">
                      <div className="recent-record-byline">
                        <time dateTime={r.workDate}>{withWeekday(r.workDate, r.workDate.replaceAll("-", ". "))}</time>
                        <span>{r.authorName}</span>
                      </div>
                      <strong className="recent-record-title"><RecordDocumentIcon />{r.title || "제목 없는 업무기록"}</strong>
                    </div>
                    <span className={`work-status ${r.status === "COMPLETED" ? "done" : ""}`}>
                      {statusLabels[r.status] || "상태 미등록"}
                    </span>
                  </Link>
                ))}
                  </section>
                ))}
                {!recentRecords.length && (
                  <Empty>
                    {recent.isPending
                      ? <CircleLoader size="xs" />
                      : "아직 작성된 업무기록이 없습니다."}
                  </Empty>
                )}
              </div>
            )}
          </div>
        </AnimatedDetails>
      </div>
      {detailHref && <OverviewDetail href={detailHref} onClose={() => setDetailHref(null)} />}
      <Link className="work-secondary hospital-register overview-write-mobile" href={`/schedule?date=${selected}&new=1`} aria-label="일정 등록">＋ 작성</Link>
    </main>
  );
}

function DayEntry({
  href, type, title, description, meta, completed, schedule,
}: {
  href: string;
  type: string;
  title: string;
  description?: string;
  meta: string;
  completed?: boolean;
  schedule?: boolean;
}) {
  return (
    <Link href={href} className="agenda-link">
      <div className="agenda-site">
        <strong>{title}</strong>
        <span className="inspection-due-badge">{type}</span>
      </div>
      {description && (
        <div className="agenda-description">
          {schedule ? (
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <rect x="3" y="5" width="18" height="16" rx="3" />
              <path d="M8 3v5m8-5v5M3 11h18" />
            </svg>
          ) : <RecordDocumentIcon />}
          {description}
        </div>
      )}
      {meta && <span className={`agenda-meta${completed ? " done" : ""}${schedule ? " range" : ""}`}>{meta}</span>}
    </Link>
  );
}

function CalendarLoadState({
  label,
  failed,
  pending,
  retry,
}: {
  label: string;
  failed: boolean;
  pending: boolean;
  retry: () => void;
}) {
  if (failed)
    return (
      <div
        className="work-error calendar-load-state"
        role="alert"
      >
        {label} 조회에 실패했습니다. 일부 항목이 표시되지 않을 수 있습니다.{" "}
        <button
          type="button"
          onClick={retry}
        >
          다시 시도
        </button>
      </div>
    );
  if (pending)
    return (
      <p
        className="work-hint calendar-load-state"
        role="status"
      ><CircleLoader size="xs" /></p>
    );
  return null;
}
