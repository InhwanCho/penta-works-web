"use client";
import WorkspaceDrawer from "../workspace/workspace-drawer";
import SearchIcon from "@/components/icons/search-icon";
import Link from "next/link";
import Collapsible from "@/components/common/collapsible";
import AnimatedDetails from "@/components/common/animated-details";

import CompanyAlertSettings, { companyAlertPolicyQuery } from "./company-alert-settings";
import { ArrowBackIconMini } from "@/components/icons/arrow-back-icon";
import Select from "@/components/common/select";
import Pagination from "@/components/common/pagination";
import PageLoader from "@/components/common/page-loader";
import CircleLoader from "@/components/icons/circle-loader";

import AlertSnooze from "./alert-snooze";

import { DEFAULT_ALERT_EVENT_FILTER, needsAcknowledgement, type AlertEventFilter } from "@/lib/alert-event-state";

import { useQuery, useQueryClient } from "@tanstack/react-query";
import { apiFetch } from "@/lib/api";
import { useAuth } from "@/components/provider/auth-provider";
import type { AlertEventSummary, SiteAlertSettings } from "@/lib/api";
import { formatMetricMeasurement, METRICS } from "@/lib/metrics";
import AlertHub from "./alert-hub";
import HospitalHours, {leaveHours} from "./hospital-hours";
import { useEffect, useState } from "react";


function metricName(key: string, label?: string | null) {
  if (key === "hepres" && (!label || label === "He Pressure")) return "헬륨 압력 (He Pressure)";
  if (key === "heleve" && (!label || label === "He Level")) return "헬륨 잔량 (He Level)";
  return label || key;
}


export default function BaselinesClient({
  entries,
  loadFailed = false,
  canEditCompany = false,
  onToggleVisibility,
  onAcknowledge,
  onAcknowledgeMany,
  onRetryDelivery,
}: {
  entries: SiteAlertSettings[];
  loadFailed?: boolean;
  canEditCompany?: boolean;
  onToggleVisibility: (siteId: string, visible: boolean) => Promise<void>;
  onAcknowledge: (eventId: number) => Promise<AlertEventSummary>;
  onAcknowledgeMany: (eventIds: number[]) => Promise<{ ok: boolean; count: number }>;
  onRetryDelivery: (eventId: number) => Promise<{ ok: boolean; eventId: number }>;

}) {
  type View = "personal" | "sites" | "thresholds" | "events" | "settings";
  const [view, setView] = useState<View>("events");
  useEffect(() => {
    const sync = () => {
      const requested = new URLSearchParams(window.location.search).get("view");
      setView(requested === "thresholds" || requested === "personal" || requested === "sites" || requested === "settings" ? requested : "events");
    };
    sync(); window.addEventListener("popstate", sync);
    return () => window.removeEventListener("popstate", sync);
  }, []);
  function navigateView(next: View) {
    if (view === next || (view === "sites" && !leaveHours())) return;
    const url = new URL(window.location.href);
    url.searchParams.set("view", next);
    url.searchParams.delete("site");
    window.history.pushState(null, "", url);
    setView(next);
  }
  if (view !== "events") return <main className="mx-auto w-full max-w-6xl px-3 py-4 sm:px-6">
    <header className="mb-4">
      <button type="button" onClick={() => navigateView("events")} className="alert-settings-back work-back">
        <span aria-hidden="true"><ArrowBackIconMini /></span> 알림 목록
      </button>
      <div className="flex items-center justify-between gap-2">
        <h1 className="alert-settings-page-title">알림 설정</h1>

      </div>
      <nav className="hours-tabs hub-tabs" aria-label="알림 설정 메뉴">
        {([["settings","회사 알림 기준"],["sites","병원별 감시"],["personal","내 알림"]] as const).map(([key,label])=>
          <button key={key} aria-current={(view==="thresholds"?"settings":view)===key?"page":undefined} onClick={()=>navigateView(key)}>{key==="settings"?<><span className="lg:hidden">{label}</span><span className="hidden lg:inline">전체 설정</span></>:label}</button>)}
      </nav>
    </header>
    {view==="sites" ? <HospitalHours key={view} personal={false} entries={entries} failed={loadFailed} visibility={canEditCompany?onToggleVisibility:undefined}/> : <AlertHub key={view} mine={view==="personal"} entries={entries} failed={loadFailed} sites={()=>navigateView("sites")} />}
  </main>;
  return (
    <main className="work-page hospital-index">
      <AlertEventsPanel onSettings={() => navigateView("settings")} availableSites={entries} onAcknowledge={onAcknowledge} onAcknowledgeMany={onAcknowledgeMany} onRetryDelivery={onRetryDelivery} />

    </main>
  );
}

function AlertEventsPanel({ onSettings, onAcknowledge, onAcknowledgeMany, onRetryDelivery, availableSites }: {
  onSettings: () => void;
  availableSites: Pick<SiteAlertSettings, "siteid" | "name">[];
  onAcknowledge: (eventId: number) => Promise<AlertEventSummary>;
  onAcknowledgeMany: (eventIds: number[]) => Promise<{ ok: boolean; count: number }>;
  onRetryDelivery: (eventId: number) => Promise<{ ok: boolean; eventId: number }>;
}) {
  const [expanded, setExpanded] = useState(true);
  const [focusId, setFocusId] = useState<number | null>(null);
  const [tools, setTools] = useState(false);
  const [filter, setFilter] = useState<AlertEventFilter>(DEFAULT_ALERT_EVENT_FILTER);
  const [selecting, setSelecting] = useState(false);
  const [page, setPage] = useState(1);

  const [query, setQuery] = useState("");
  const [siteId, setSiteId] = useState("");
  const [fromDate, setFromDate] = useState("");
  const [toDate, setToDate] = useState("");
  const [kind, setKind] = useState("all");
  useEffect(() => setPage(1), [filter, query, siteId, fromDate, toDate, kind]);
  const [selected, setSelected] = useState<number[]>([]);
  const [acknowledging, setAcknowledging] = useState<number | null>(null);
  const [bulkSaving, setBulkSaving] = useState(false);
  const [retrying, setRetrying] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const sites = availableSites.map(site => [site.siteid, site.name ?? site.siteid]);
  const { session } = useAuth();
  const [searchQuery, setSearchQuery] = useState(query);
  useEffect(() => { const timer = setTimeout(() => setSearchQuery(query), 300); return () => clearTimeout(timer); }, [query]);
  const params = new URLSearchParams({ page: String(page), size: "20", query: searchQuery, siteId, status: filter, kind });
  if (fromDate) params.set("from", new Date(`${fromDate}T00:00:00`).toISOString());
  if (toDate) params.set("to", new Date(`${toDate}T23:59:59.999`).toISOString());
  const history = useQuery({ queryKey: ["alert-events", "search", session?.id, params.toString()], queryFn: () => apiFetch<{events: AlertEventSummary[]; counts: Record<string,number>; total: number}>(`/alerts/events/search?${params}`), enabled: Boolean(session), refetchInterval: 60_000 });
  const filtered = history.data?.events ?? [];
  const total = history.data?.total ?? 0;
  const failed = history.isError;
  const tabs = [["all","전체"], ["unacknowledged","확인 필요"], ["open","진행 중"]] as const;
  const badgeClient = useQueryClient();
  const unfiltered = !searchQuery && !siteId && !fromDate && !toDate && kind==="all";
  useEffect(()=>{
    const unread=history.data?.counts?.unacknowledged;
    if (session && unfiltered && unread!=null)
      badgeClient.setQueryData(["alert-events","unread-badge",session.id],{total:unread});
  },[badgeClient,history.data,history.dataUpdatedAt,session,unfiltered]);
  const active = filtered.find(item => item.id === focusId);
  useEffect(() => { setSelected([]); }, [page, filter, searchQuery, siteId, fromDate, toDate, kind]);
  useEffect(() => {
    if (history.data && focusId !== null && !active) setFocusId(null);
    if (history.data && page > 1 && (page - 1) * 20 >= total) setPage(Math.max(1, Math.ceil(total / 20)));
  }, [active, focusId, history.data, page, total]);
  const days = new Map<string, AlertEventSummary[]>();
  for (const event of filtered) {
    const day = eventDay(event);
    if (!days.has(day)) days.set(day, []);
    days.get(day)!.push(event);
  }
  const selectableIds = filtered.filter(needsAcknowledgement).map(event => event.id);
  const selectedIds = selected.filter(id => selectableIds.includes(id));
  const currentPage = page;
  const busy = bulkSaving || acknowledging !== null || retrying !== null;

  async function acknowledge(eventId: number) {
    if (!window.confirm("이 알림을 확인했나요? 내 알림 목록에 확인으로 표시합니다. 문제 해결 여부는 별도로 표시됩니다.")) return;
    setAcknowledging(eventId); setError(null);
    try { await onAcknowledge(eventId); await history.refetch(); }
    catch (ackError) { setError(ackError instanceof Error ? ackError.message : "알림을 확인 처리하지 못했습니다."); }
    finally { setAcknowledging(null); }
  }

  async function acknowledgeSelected(ids: number[]) {
    if (ids.length === 0) return;
    if (!window.confirm(`${ids.length}건을 확인했나요? 내 알림 목록에 확인으로 표시합니다. 문제 해결 여부는 별도로 표시됩니다.`)) return;
    setBulkSaving(true); setError(null);
    try { await onAcknowledgeMany(ids); await history.refetch(); setSelected((current) => current.filter((id) => !ids.includes(id))); }
    catch (ackError) { setError(ackError instanceof Error ? ackError.message : "알림을 일괄 확인 처리하지 못했습니다."); }
    finally { setBulkSaving(false); }
  }

  async function retry(eventId: number) {
    if (!window.confirm("발송에 실패한 수신처에 다시 전송할까요? 확인완료한 담당자는 제외됩니다.")) return;
    setRetrying(eventId); setError(null);
    try { await onRetryDelivery(eventId); await history.refetch(); }
    catch (retryError) { setError(retryError instanceof Error ? retryError.message : "알림을 재전송하지 못했습니다."); }
    finally { setRetrying(null); }
  }


  const detail = active && (
    <AlertEventDetail key={active.id} event={active} disabled={busy}
      acknowledging={acknowledging === active.id} retrying={retrying === active.id}
      onAcknowledge={() => acknowledge(active.id)} onRetry={() => retry(active.id)}
      settingsAvailable={availableSites.some(site => site.siteid === active.siteId)} />
  );
  const applied = Boolean(siteId || fromDate || toDate || kind !== "all");
  const search = <label className="directory-search"><SearchIcon /><input type="search" aria-label="병원명 · 알림 내용 검색" placeholder="병원명 · 알림 내용 검색" maxLength={200} value={query} onChange={e => setQuery(e.target.value)} /></label>;
  const filters = <button type="button" aria-label="상세 검색" aria-expanded={tools} data-applied={applied} onClick={() => setTools(!tools)}>
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" aria-hidden="true"><path d="M3 7h5m4 0h9M3 17h9m4 0h5M12 7a2 2 0 1 1-4 0 2 2 0 1 1 4 0m4 10a2 2 0 1 1-4 0 2 2 0 1 1 4 0"/></svg>
    필터
  </button>;
  const select = <button type="button" onClick={() => { setExpanded(true); setSelecting(!selecting); setSelected([]); }}>
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" aria-hidden="true"><path d="M4 4h16v16H4z M8 12l3 3 5-6"/></svg>
    {selecting ? "선택 취소" : "선택"}</button>;
  return (
    <section className="event-inbox">
      <header className="directory-top">
        <h1>알림 관리</h1>
        {search}
        <button type="button" className="work-secondary hospital-register" aria-label="알림 설정" onClick={onSettings}>
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" aria-hidden="true"><path d="M15 12a3 3 0 1 1-6 0 3 3 0 1 1 6 0 M10 2h4l.6 2.6 2.4 1.3 2.5-.7 2 3.5-2 1.9v2.8l2 1.9-2 3.5-2.5-.7-2.4 1.3L14 22h-4l-.6-2.6L7 18.1l-2.5.7-2-3.5 2-1.9v-2.8l-2-1.9 2-3.5 2.5.7 2.4-1.3z"/></svg>
          알림 설정
        </button>
      </header>
      <div className="directory-tools">
        <div role="group" aria-label="알림 보기">
          {tabs.map(([status,label]) =>
            <button key={status} type="button" aria-pressed={filter === status}
              onClick={() => { setFilter(status); setExpanded(true); setSelecting(false); setSelected([]); }}>
              {label} <span>{(filter === status ? history.data?.total : history.data?.counts?.[status]) ?? "–"}</span>
            </button>)}
        </div>
        <div className="event-options">{filters}{select}</div>
      </div>
      {tools && <div className="alert-inbox-filter-fields">
          <label>병원<Select value={siteId} onChange={event => setSiteId(event.target.value)}><option value="">모든 병원</option>{sites.map(([id,name]) => <option key={id} value={id}>{name}</option>)}</Select></label>
          <label>문제 유형<Select value={kind} onChange={event => setKind(event.target.value)}><option value="all">모든 유형</option><option value="range">수치 이상</option><option value="site">데이터 수집 중단</option><option value="missing">측정항목 누락</option><option value="chiller">냉각장치 정지 의심</option></Select></label>
          <label>시작일<input type="date" value={fromDate} onChange={event => setFromDate(event.target.value)} /></label>
          <label>종료일<input type="date" value={toDate} onChange={event => setToDate(event.target.value)} /></label>
          <button type="button" className="work-secondary" onClick={() => { setQuery(""); setSiteId(""); setKind("all"); setFromDate(""); setToDate(""); }}>검색 조건 초기화</button>
      </div>}
      {total > 0 && selecting && <div>
        {selecting && <div className="flex w-full flex-wrap items-center justify-between gap-2 rounded-xl bg-slate-100 px-3 dark:bg-white/5">
          <label className="flex min-h-11 cursor-pointer items-center gap-2 text-sm font-bold"><input type="checkbox" checked={selectableIds.length > 0 && selectableIds.every(id => selected.includes(id))} onChange={event => setSelected(event.target.checked ? selectableIds : [])} className="h-5 w-5 accent-sky-700"/>이 페이지 선택</label>
          <button type="button" disabled={busy || selectedIds.length === 0} onClick={() => acknowledgeSelected(selectedIds)} className="min-h-11 rounded-lg px-3 text-sm font-bold text-sky-700 disabled:opacity-40 dark:text-sky-300">{bulkSaving ? <CircleLoader size="xs" inline /> : `${selectedIds.length}건 확인`}</button>
        </div>}
      </div>}
      {history.isPending && <PageLoader />}
      {failed && <p className="mb-3 rounded-xl bg-red-50 p-3 text-sm font-semibold text-red-700 dark:bg-red-950/30 dark:text-red-300">알림 이력을 불러오지 못했습니다. <button type="button" onClick={() => history.refetch()} className="min-h-11 underline">다시 시도</button></p>}
      {error && !active && <p className="mb-3 rounded-xl bg-red-50 p-3 text-sm font-semibold text-red-700 dark:bg-red-950/30 dark:text-red-300">{error}</p>}
      {!history.isPending && !failed && filtered.length === 0 && (
        <p role="status" className="px-1 py-3 text-sm text-text-secondary">
          {query || siteId || fromDate || toDate || kind !== "all"
            ? "조건에 맞는 알림이 없어요."
            : filter === "unacknowledged" ? "확인할 알림이 없어요."
              : filter === "open" ? "지속 중인 문제가 없어요."
                : "알림 기록이 없어요."}
        </p>
      )}
      {!!filtered.length && <div className="event-rows">
        <button className="event-heading" type="button" aria-expanded={expanded} onClick={() => setExpanded(!expanded)}>
          알림 이력 <span>{total.toLocaleString()}건</span>
        </button>
        {expanded && Array.from(days, ([day, events]) => (
          <section className="event-day" key={day}>
            <h3>{day}<small>{events.length}건</small></h3>
            {events.map(event => {
              const info = describeEvent(event);
              const kind = info.isNoData ? "수집 중단" : info.isMetricMissing ? "측정 누락" : info.isColdChiller ? "정지 의심" : "수치 이상";
              return <div key={event.id} className="event-entry">
                {selecting && <input type="checkbox" aria-label={(event.siteName || event.siteId) + " 알림 선택"} disabled={!needsAcknowledgement(event)}
                  checked={selectedIds.includes(event.id)} onChange={e => setSelected(e.target.checked ? [...selected,event.id] : selected.filter(id => id !== event.id))} />}
                <button type="button" className="event-open" onClick={() => { setFocusId(event.id); setError(null); }}>
                  <span className="event-site"><strong>{event.siteName || event.siteId}</strong><span>{kind}</span></span>
                  <span className="event-copy">
                    <small><time>{eventTime(event.occurredAt)}</time>{event.acknowledgedAt ? "확인 완료" : "미확인"}</small>
                    <span><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round" aria-hidden="true">
                      <path d={info.isNoData ? "M3 3l18 18M6 10l-2 2m4 4a6 6 0 0 1 7-1M12 20h.1M9 5a16 16 0 0 1 13 3m-8 2a10 10 0 0 1 5 2" : info.isMetricMissing ? "M3 5h18v14H3z M7 12h10" : "M2 12h5l3-8 4 16 3-8h5"} />
                    </svg>{info.issue}</span>
                  </span>
                  <b>{info.value}</b>
                  <EventBadge recovered={info.recovered} />
                </button>
              </div>;
            })}
          </section>
        ))}
      </div>}
      {active && <WorkspaceDrawer title="알림 상세" className="event-sheet" onClose={() => setFocusId(null)}>
        {error && <p role="alert">{error}</p>}{detail}
      </WorkspaceDrawer>}
      {(total > 20 || currentPage > 1) && <Pagination page={currentPage} total={total} onPageChange={setPage} disabled={history.isFetching} label="알림 이력 페이지" />}
    </section>
  );
}

function eventDay(event: AlertEventSummary) {
  const date = new Date(event.occurredAt);
  const year = (d: Date) => d.toLocaleDateString("ko-KR", {timeZone:"Asia/Seoul", year:"numeric"});
  const today = new Date();
  const key = (d: Date) => d.toLocaleDateString("sv-SE", {timeZone:"Asia/Seoul"});
  const prefix = key(date) === key(today) ? "오늘 · " : key(date) === key(new Date(today.getTime()-86400000)) ? "어제 · " : "";
  return prefix + date.toLocaleDateString("ko-KR", {
    timeZone:"Asia/Seoul", year:year(date) === year(new Date()) ? undefined : "numeric", month:"long", day:"numeric",
  });
}
const eventTime = (date: string) => new Date(date).toLocaleTimeString("ko-KR", {timeZone:"Asia/Seoul", hour:"2-digit", minute:"2-digit", hourCycle:"h23"});

function EventBadge({recovered}: {recovered: boolean}) {
  return <em className="event-badge" data-recovered={recovered}>{recovered ? "복구됨" : "진행 중"}</em>;
}

function AlertEventDetail({ event, disabled, acknowledging, retrying, onAcknowledge, onRetry, settingsAvailable }: {
  event: AlertEventSummary;
  disabled: boolean;
  acknowledging: boolean;
  retrying: boolean;
  onAcknowledge: () => void;
  onRetry: () => void;
  settingsAvailable: boolean;
}) {
  const { isAdmin } = useAuth();
  const [showCriteria, setShowCriteria] = useState(false);

  const criteriaQuery = useQuery({
    ...companyAlertPolicyQuery,
    enabled: showCriteria && settingsAvailable,
  });
  const criteriaExpanded = showCriteria && !criteriaQuery.isPending;
  const queryClient = useQueryClient();
  const [resolving, setResolving] = useState(false);
  const [deliveryMessage, setDeliveryMessage] = useState("");
  async function confirmDelivery(resultId: number, received: boolean) {
    if (
      !window.confirm(
        received
          ? "해당 수신처에 알림이 도착한 것을 확인했나요?"
          : "해당 수신처에 알림이 도착하지 않은 것을 확인했나요? 이후 재시도할 수 있습니다.",
      )
    )
      return;
    setResolving(true);
    setDeliveryMessage("");
    try {
      await apiFetch(`/alerts/events/${event.id}/deliveries/${resultId}`, {
        method: "PATCH",
        body: JSON.stringify({ received }),
      });
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["alert-events"] }),
        queryClient.invalidateQueries({
          queryKey: ["alert-deliveries", event.id],
        }),
      ]);
    } catch (error) {
      setDeliveryMessage(
        error instanceof Error ? error.message : "처리하지 못했습니다.",
      );
    } finally {
      setResolving(false);
    }
  }
  const results = useQuery({
    queryKey: [
      "alert-deliveries",
      event.id,
      event.deliveryStatus,
      event.notificationCount,
    ],
    queryFn: () =>
      apiFetch<
        {
          id: number;
          recipientLabel: string;
          status: AlertEventSummary["deliveryStatus"];
          attemptCount: number;
          errorMessage: string | null;
          startedAt: string | null;
          currentBatch: boolean;
          providerSendStatus: number | null;
          providerResultCode: number | null;
          providerResultMessage: string | null;
          smsSendState: string | null;
          providerCheckedAt: string | null;
        }[]
      >(`/alerts/events/${event.id}/deliveries`),
    refetchInterval: 30000,
  });
  const {recovered, metric, isNoData, isColdChiller, isMetricMissing, issue, value, reference} = describeEvent(event);
  return (
    <article className="received-alert event-detail">
      <div className="event-name">
            <Link
              href={`/sites/${encodeURIComponent(event.siteId)}`}
              className="work-record-hospital-link"
              title={event.siteName ?? event.siteId}
              aria-label={`${event.siteName ?? event.siteId} 병원 상세로 이동`}
            >
              <span>{event.siteName ?? event.siteId}</span>
              <span aria-hidden="true">→</span>
            </Link>
        <EventBadge recovered={recovered} />
      </div>
      <h3>{issue}</h3>
      <div className="event-comparison">
        <span>발생 시 측정값<strong>{value}</strong></span>
        {reference && <span>발생 시 기준<strong>{reference}</strong></span>}
      </div>
      <dl>
        <dt>발생 시각</dt><dd>{eventDay(event)} {eventTime(event.occurredAt)}</dd>
        {event.recoveredAt && <><dt>복구 시각</dt><dd>{new Date(event.recoveredAt).toLocaleString("ko-KR",{timeZone:"Asia/Seoul"})}</dd></>}
        <dt>내 확인 상태</dt><dd>{event.acknowledgedAt ? "확인 완료" : "미확인"}</dd>
        <dt>알림톡 발송</dt><dd>{deliveryLabel(event.deliveryStatus)}</dd>
      </dl>
      <div>
          <button type="button" disabled={!settingsAvailable} aria-expanded={criteriaExpanded} aria-busy={showCriteria && criteriaQuery.isPending} onClick={() => setShowCriteria(!showCriteria)} className="alert-detail-link">
            현재 알림 기준 보기<span aria-hidden="true" />
          </button>
          <Collapsible open={criteriaExpanded} unmountOnClose>
            <CompanyAlertSettings inline siteId={event.siteId}
              metricKey={isNoData ? "__data__" : isColdChiller ? "cc-in" : isMetricMissing ? "missing" : metric?.key} />
          </Collapsible>
          {!recovered && <AlertSnooze event={event} />}
          {isAdmin &&
            !recovered &&
            ["FAILED", "PARTIAL", "SKIPPED"].includes(event.deliveryStatus) && (
              <button
                type="button"
                disabled={disabled}
                onClick={onRetry}
                className="mt-2 min-h-11 rounded-lg border px-3 font-bold"
              >
                {retrying ? <CircleLoader size="xs" inline /> : "전송 재시도"}
              </button>
            )}
          {event.deliveryError && (
            <p className="mt-2 text-sm text-amber-800 dark:text-amber-300">
              {event.deliveryError}
            </p>
          )}
        </div>
        <AnimatedDetails className="received-alert-deliveries">
          <summary>수신처별 발송 내역<span aria-hidden="true" /></summary>
          <AnimatedDetails className="my-2"><summary className="cursor-pointer text-sm text-text-secondary">발송된 알림 원문</summary><p className="mt-2 whitespace-pre-wrap break-words text-sm leading-6">{event.message}</p></AnimatedDetails>
          {results.isLoading ? (
            <p><CircleLoader size="xs" /></p>
          ) : results.isError ? (
            <button
              type="button"
              onClick={() => results.refetch()}
            >
              결과를 불러오지 못했습니다. 다시 시도
            </button>
          ) : !results.data?.length ? (
            <p>
              기록된 수신처별 결과가 없습니다. 이전 발송 또는 미발송 건일 수
              있습니다.
            </p>
          ) : (
            results.data.map((result) => (
              <div
                key={result.id}
                className="space-y-1 border-t border-slate-200 py-3 dark:border-white/10"
              >
                <p className="font-semibold">
                  {result.recipientLabel} · {deliveryLabel(result.status)} ·
                  시도 {result.attemptCount}회
                </p>
                {result.providerCheckedAt && (
                  <p className="text-text-secondary">
                    {result.providerSendStatus === 1
                      ? "알림톡 전송 성공"
                      : result.providerSendStatus === 2
                        ? "알림톡 실패"
                        : result.providerSendStatus === 0
                          ? "알림톡 전송 중"
                          : "바로빌 상태 확인 필요"}
                    {result.smsSendState
                      ? ` · 대체문자: ${result.smsSendState}`
                      : ""}{" "}
                    · 확인{" "}
                    {new Date(result.providerCheckedAt).toLocaleString("ko-KR")}
                  </p>
                )}
                {result.providerResultMessage &&
                  result.providerSendStatus !== 1 && (
                    <p className="text-amber-700 dark:text-amber-300">
                      {result.providerResultMessage}
                    </p>
                  )}
                {result.startedAt && (
                  <p className="text-text-secondary">
                    {new Date(result.startedAt).toLocaleString("ko-KR")}
                  </p>
                )}
                {result.errorMessage && (
                  <p className="text-amber-700 dark:text-amber-300">
                    {result.errorMessage}
                  </p>
                )}
                {isAdmin &&
                  result.currentBatch &&
                  event.deliveryStatus === "UNKNOWN" &&
                  result.status === "UNKNOWN" && (
                    <div className="flex gap-3">
                      <button
                        type="button"
                        disabled={resolving}
                        onClick={() => confirmDelivery(result.id, true)}
                        className="min-h-10 cursor-pointer font-semibold text-sky-700 dark:text-sky-300"
                      >
                        수신 확인
                      </button>
                      <button
                        type="button"
                        disabled={resolving}
                        onClick={() => confirmDelivery(result.id, false)}
                        className="min-h-10 cursor-pointer font-semibold text-rose-600"
                      >
                        미수신 확인
                      </button>
                    </div>
                  )}
              </div>
            ))
          )}
          {deliveryMessage && <p role="alert">{deliveryMessage}</p>}
        </AnimatedDetails>
      {!recovered && !event.acknowledgedAt && <button type="button" disabled={disabled} onClick={onAcknowledge} className="work-primary event-confirm">
        {acknowledging ? <CircleLoader size="xs" inline /> : "✓ 알림 확인"}
      </button>}
    </article>
  );
}

function formatValue(value: number | null, unit?: string | null) { return value == null ? "-" : `${Number(value.toFixed(2))}${unit ? ` ${unit}` : ""}`; }
function deliveryLabel(status: AlertEventSummary["deliveryStatus"]) { return ({ PENDING: "대기", SENDING: "전송 중", SENT: "접수 완료", PARTIAL: "일부 접수 실패", FAILED: "접수 실패", SKIPPED: "미발송", UNKNOWN: "결과 확인 필요" } as const)[status] ?? status; }


function describeEvent(event: AlertEventSummary) {
  const recovered = event.eventType === "RECOVERY" || !!event.recoveredAt;
  const metric = METRICS.find((item) => item.key === event.metricKey);
  const isNoData = event.metricKey === "__data__";
  const isMetricMissing = event.eventType === "METRIC_MISSING";
  const isColdChiller = event.metricKey === "__cold_chiller__";
  const simpleMetricName = metricName(event.metricKey, metric?.label).replace(/\s*\([^)]*\)/g, "");
  const issue = event.eventType === "RECOVERY"
    ? `${simpleMetricName} 정상 복구`
    : isNoData
    ? "데이터 수집 중단"
    : isColdChiller
      ? "냉각장치 정지 의심"
      : isMetricMissing
        ? `${simpleMetricName} 측정 누락`
        : `${simpleMetricName} ${event.eventType === "LOW" ? "기준 미만" : "기준 초과"}`;
  const value = isNoData
    ? event.measuredValue == null
      ? "수집 기록 없음"
      : `${formatValue(event.measuredValue)}분 경과`
    : isMetricMissing
      ? event.measuredValue == null ? "횟수 미기록" : `${formatValue(event.measuredValue)}회 연속`
      : formatMetricMeasurement(event.measuredValue, metric?.unit);
  const reference = (isNoData || isMetricMissing) && event.max == null
    ? null
    : isNoData
    ? `${formatValue(event.max)}분부터 알림`
    : isMetricMissing
      ? `${formatValue(event.max)}회부터 알림`
      : isColdChiller
        ? "IN·OUT 온도 차이 0.1°C 이하"
        : event.min == null && event.max == null ? null
          : event.min == null ? `상한 ${formatValue(event.max, metric?.unit)}`
            : event.max == null ? `하한 ${formatValue(event.min, metric?.unit)}`
              : `기준 ${formatValue(event.min, metric?.unit)} ~ ${formatValue(event.max, metric?.unit)}`;
  return {recovered, metric, isNoData, isColdChiller, isMetricMissing, issue, value, reference};
}
