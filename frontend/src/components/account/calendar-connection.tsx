"use client";
import { useDismissPanel } from "@/components/common/use-dismiss-panel";

import XIcon from "@/components/icons/x-icon";

import styles from "./calendar-connection.module.css";
import CircleLoader from "@/components/icons/circle-loader";

import { useEffect, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import Link from "@/components/common/app-link";
import { apiFetch } from "@/lib/api";

export default function CalendarConnection({ userId }: { userId: number }) {
  const confirmDialog = useRef<HTMLDialogElement>(null);
  const cache = useQueryClient();
  const section = useRef<HTMLElement>(null);
  const [showSyncHelp, setShowSyncHelp] = useState(false);
  const syncHelpButton = useRef<HTMLButtonElement>(null);
  const syncHelpPanel = useRef<HTMLDivElement>(null);
  useDismissPanel(syncHelpPanel, syncHelpButton, () => setShowSyncHelp(false));
  const [showNotice, setShowNotice] = useState(false);
  const [understood, setUnderstood] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const key = ["google-calendar-connection", userId];
  const query = useQuery({ queryKey: key, refetchInterval: q => {
    const state=q.state.data;
    if (!state?.connected || !state.syncEnabled) return false;
    return state.syncing || (!state.syncError && (!state.lastSyncedAt || (state.twoWay && !state.ready))) ? 5000 : 30000;
  }, queryFn: () => apiFetch<{ syncing:boolean; syncEnabled: boolean; twoWay: boolean; ready: boolean; configured: boolean; connected: boolean; status: string; errorCode: string; syncError: string; lastSyncedAt: string; syncedEventCount: number }>("/integrations/google-calendar") });
  useEffect(() => {
    const url = new URL(window.location.href);
    const result = url.searchParams.get("googleCalendar");
    if (!result) return;
    setMessage(result === "connected" ? "" : result === "cancelled" ? "연결을 취소했습니다." : calendarErrorMessage(url.searchParams.get("calendarError") || ""));
    section.current?.scrollIntoView({ block: "start" });
  }, []);
  function clearCallbackResult() {
    const url = new URL(window.location.href);
    url.searchParams.delete("googleCalendar");
    url.searchParams.delete("calendarError");
    url.hash = "google-calendar";
    window.history.replaceState(window.history.state, "", url.toString());
  }
  async function connect() {
    clearCallbackResult();
    setBusy(true); setMessage("");
    try {
      const result = await apiFetch<{ url: string }>("/integrations/google-calendar/connect", { method: "POST", body: JSON.stringify({ understood, noticeVersion: "2026-10-21-v1" }) });
      window.location.assign(result.url);
    } catch (e) { setMessage(e instanceof Error ? e.message : "연결하지 못했습니다."); setBusy(false); }
  }
  async function disconnect() {
    if (!window.confirm("구글캘린더 연결을 해제할까요? 구글에 있는 캘린더와 일정은 그대로 남습니다.")) return;
    clearCallbackResult();
    setBusy(true); setMessage("");
    try { await apiFetch("/integrations/google-calendar", { method: "DELETE" }); await cache.invalidateQueries({ queryKey: key }); setMessage("연동을 해제했습니다."); }
    catch (e) { setMessage(e instanceof Error ? e.message : "연결을 해제하지 못했습니다."); }
    finally { setBusy(false); }
  }
  async function direction(enabled: boolean) {
    setBusy(true); setMessage("");
    try {
      await apiFetch("/integrations/google-calendar/direction", {method: "POST", body: JSON.stringify({ enabled })});
      await cache.invalidateQueries({ queryKey: key });
    } catch (e) { setMessage(e instanceof Error ? e.message : "연동 방향을 변경하지 못했습니다."); }
    finally { setBusy(false); }
  }
  const state=query.data;
  const canRetry=!!(state?.connected && state.syncEnabled && !state.syncing && state.syncError && !query.isError && !busy);
  const pending=state?.syncing || busy;
  const status=query.isError ? "상태 확인 실패" : !state?.connected ? (state?.status==="RECONNECT_REQUIRED"?"재연동 필요":"연동 안 됨")
    : !state.syncEnabled ? "동기화 꺼짐" : pending ? "동기화 중" : state.syncError ? "동기화 실패"
    : !state.lastSyncedAt || (state.twoWay && !state.ready) ? "초기 동기화 대기" : "동기화 완료";
  async function syncNow() {
    if(!canRetry)return;
    setBusy(true);setMessage("");
    try { await apiFetch("/integrations/google-calendar/sync", { method: "POST" }); await cache.invalidateQueries(); setMessage("캘린더 동기화를 완료했습니다."); }
    catch(e) { setMessage(e instanceof Error ? e.message : "일정을 전송하지 못했습니다."); await cache.invalidateQueries({ queryKey: key }); }
    finally { setBusy(false); }
  }
  const storedError = !message && query.data?.errorCode ? calendarErrorMessage(query.data.errorCode) : "";
  return <section ref={section} id="google-calendar" className="work-panel settings-section calendar-connection-section">
    {(message || storedError) && <div className="calendar-connection-result" role="status" aria-live="polite"><strong>{message || storedError}</strong></div>}
    <h2>캘린더 연동</h2>
    <dialog ref={confirmDialog} aria-labelledby="sync-title" className="pref-confirm">
      <button className="pref-close" aria-label="닫기" onClick={()=>confirmDialog.current?.close()}><XIcon className="size-5" /></button>
      <span className="pref-symbol">⇄</span>
      <h3 id="sync-title">양방향 연동을 켤까요?</h3>
      <div className="sync-path">MReyes　⇄　Google 캘린더</div>
      <ul className="list-disc pl-5 space-y-2 text-sm">
        <li>전용 캘린더에 새로 만든 일정은 회사에 공개됩니다.</li>
        <li>다른 편집자의 수정과 삭제도 내 계정으로 회사에 반영됩니다.</li>
      </ul>
      <div className="mt-6 grid grid-cols-2 gap-3">
        <button className="work-secondary" onClick={()=>confirmDialog.current?.close()}>취소</button>
        <button className="work-primary" disabled={busy} onClick={()=>{confirmDialog.current?.close();void direction(true);}}>연동 켜기</button>
      </div>
    </dialog>
    <div className="calendar-settings-row">
      <span>
        <strong>구글 캘린더</strong>
        <small role="status" className={styles.status} data-ok={status==="동기화 완료"} data-error={query.isError || !!state?.syncError && !pending || state?.status==="RECONNECT_REQUIRED"}>
          {query.isPending ? <CircleLoader size="xs" inline /> : <><span aria-hidden="true">{status==="동기화 완료"?(
            <svg width="13" height="13" viewBox="0 0 16 16" fill="none" aria-hidden="true">
              <path d="M2.5 8 6.5 12 13.5 4" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
          ):pending?"↻":"•"}</span>{status}</>}
        </small>
      </span>
      <div className="calendar-settings-actions">
        {query.isError ? <button type="button" onClick={() => query.refetch()}>다시 확인</button> : query.data && (
          query.data.connected
            ? <><button type="button" disabled={!canRetry} onClick={syncNow}>{canRetry ? "다시 동기화" : "지금 동기화"}</button><button type="button" disabled={!!pending} onClick={disconnect}>해제</button></>
            : <button type="button" disabled={busy || !query.data.configured} onClick={() => { setUnderstood(false); setShowNotice(true); }}>{busy ? <CircleLoader size="xs" inline /> : query.data.status === "RECONNECT_REQUIRED" ? "다시 연동" : "연동하기"}</button>
        )}
      </div>
    </div>
    <p className="calendar-settings-note">{query.data && !query.data.configured ? "연동 기능을 준비 중입니다." : query.data?.connected ? !query.data.syncEnabled ? "서버 동기화가 꺼져 있습니다." : query.data.syncError && !pending ? "동기화에 실패했습니다. 다시 반영하거나 재연동해주세요." : query.data.lastSyncedAt ? `${query.data.syncedEventCount}개 일정 반영 · ${query.data.lastSyncedAt.slice(0, 16)} · 10분마다 동기화` : <CircleLoader size="xs" inline /> : "업무기록·일정·점검 예정을 내 구글캘린더에 자동 반영합니다."}</p>
    {query.data?.connected && <>
      <div className="settings-switch relative !m-0">
        <div className="min-w-0">
          <div className="flex items-center">
            <strong>양방향 연동</strong>
            <button
              type="button"
              aria-label="연동 전 Google 일정 처리 안내"
              ref={syncHelpButton}
              aria-expanded={showSyncHelp}
              aria-controls="calendar-sync-help"
              className="relative z-10 -my-2 grid size-10 shrink-0 place-items-center text-[var(--work-focus)]"
              onClick={() => setShowSyncHelp(open => !open)}
            >
              <span aria-hidden="true" className="grid size-5 place-items-center rounded-full border border-current text-xs font-bold">?</span>
            </button>
          </div>
          <span id="calendar-direction" role="status" className="mt-1 block text-[0.8125rem] text-[var(--work-muted)]">
            {!query.data.syncEnabled ? "서버 동기화 꺼짐" : !query.data.twoWay ? "MReyes → Google 캘린더" :
              query.data.syncError && !pending ? "양방향 동기화 실패" : !query.data.ready ? "초기 동기화 중…" : "MReyes ↔ Google 캘린더"}
          </span>
        </div>
        <button
          type="button"
          role="switch"
          aria-label="양방향 연동"
          aria-describedby="calendar-direction"
          aria-checked={query.data.twoWay}
          className="shrink-0 after:absolute after:inset-0 disabled:opacity-60"
          disabled={pending || query.isError || (!query.data.syncEnabled && !query.data.twoWay)}
          onClick={() => query.data?.twoWay ? void direction(false) : confirmDialog.current?.showModal()}
        >
          <span aria-hidden="true" className="reference-switch-track"><span /></span>
        </button>
      </div>
      <div ref={syncHelpPanel} id="calendar-sync-help" hidden={!showSyncHelp} className="!mt-0 space-y-2 rounded-xl bg-[var(--work-soft)] p-3 text-[0.8125rem] leading-relaxed break-keep">
        <strong>연동 전에 Google에서 바꾼 일정은 어떻게 되나요?</strong>
        <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-2 [&_dt]:font-semibold">
          <dt>수정</dt><dd>날짜·제목·내용 변경은 Google에만 남습니다.</dd>
          <dt>삭제</dt><dd>웹앱에 남아 있는 일정은 Google에 다시 생성됩니다.</dd>
          <dt>새로 등록</dt><dd>기존 Google 일정은 웹앱으로 가져오지 않습니다.</dd>
        </dl>
        <p className="text-[var(--work-muted)]">초기 동기화가 끝난 뒤부터 새 변경 사항이 양쪽에 반영됩니다.</p>
      </div>
      <div className="!mt-0 text-[0.8125rem] leading-relaxed break-keep text-[var(--work-muted)]">
        {query.data.twoWay && <p>양방향 연동을 켜면 <strong className="text-[var(--work-ink)]">‘MReyes 업무 일정’</strong>의 변경·삭제가 회사에 반영됩니다. 개인 일정은 다른 캘린더에 저장하세요.</p>}
        <details className={styles.guide}>
          <summary className="flex min-h-11 cursor-pointer list-none items-center gap-1 font-semibold text-[var(--work-ink)] [&::-webkit-details-marker]:hidden">
            연동 범위와 복구 방법
            <svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className="group-open:rotate-180"><path d="m6 9 6 6 6-6" /></svg>
          </summary>
          <dl className={styles.grid}>
            <div><dt>일정</dt><dd>초기 동기화 후 Google에서 참석자와 반복 설정 없이 만든 일정은 회사 공용 일정으로 등록됩니다.</dd></div>
            <div><dt>업무기록</dt><dd>제목·내용·날짜 수정과 삭제가 반영됩니다. 장비·부품 변경 기록은 웹앱에서만 정정할 수 있습니다.</dd></div>
            <div><dt>점검기한</dt><dd>날짜만 바꿀 수 있습니다. 삭제하면 지정일이 해제되고 완료 이력이 있으면 기한을 다시 계산합니다.</dd></div>
            <div><dt>변경 이력과 복구</dt><dd>동시에 수정하면 웹앱 내용이 우선합니다. 최고관리자는 변경 이력에서 복구할 수 있습니다.</dd></div>
          </dl>
        </details>
      </div>
    </>}
    {showNotice && <div className="mt-4 rounded-xl border border-slate-300 p-4 dark:border-slate-600">
      <h3 className="font-bold">Google로 보낼 정보를 확인해주세요</h3>
      <p className="mt-2 text-sm leading-6">접근 가능한 업무기록·일정·점검 기한의 제목, 날짜, 내용, 병원명과 관련 링크가 전용 캘린더에 반영됩니다. 내용에 적힌 다른 직원의 이름도 포함될 수 있으므로 회사에서 공유할 수 있는 정보인지 확인해주세요.</p>
      <p className="mt-2 text-sm leading-6">Google LLC가 해외 서버에서 처리할 수 있으며 계정별 저장 국가는 지정되지 않습니다. 연결하지 않아도 다른 기능은 이용할 수 있습니다. 해제하면 추가 전송은 중단되지만 이미 보낸 일정은 Google Calendar에서 직접 삭제해야 합니다.</p>
      <Link href="/privacy" className="mt-2 inline-flex min-h-11 items-center text-sm font-bold underline">개인정보 처리방침 보기</Link>
      <label className="mt-2 flex min-h-11 items-start gap-2 text-sm leading-6"><input type="checkbox" checked={understood} onChange={e => setUnderstood(e.target.checked)} className="mt-1 h-4 w-4 shrink-0" />전송 범위와 연결 해제 방법을 확인했습니다.</label>
      <div className="mt-3 flex flex-wrap gap-2"><button type="button" disabled={!understood || busy} onClick={connect} className="work-primary min-h-11 rounded-lg bg-sky-700 px-4 text-sm font-bold text-white disabled:opacity-40">Google에서 연결 계속</button><button type="button" disabled={busy} onClick={() => setShowNotice(false)} className="action-cancel min-h-11 rounded-lg border px-4 text-sm">취소</button></div>
    </div>}
  </section>;
}

function calendarErrorMessage(code: string) {
  if (code === "accessNotConfigured") return "연결하지 못했습니다. Google Cloud의 MReyes 프로젝트에서 Google Calendar API를 사용 설정한 뒤 다시 연결해주세요.";
  if (code === "insufficientPermissions" || code === "forbidden" || code === "calendar_http_403") return "캘린더 접근 권한이 부족합니다. 다시 연결하여 캘린더 권한을 허용해주세요.";
  if (code === "invalid_state") return "인증 요청이 만료되었거나 인증 쿠키를 확인하지 못했습니다. 연결을 시작한 동일한 브라우저에서 다시 시도해주세요.";
  if (code.startsWith("token_") || code === "missing_token") return "구글 인증 정보를 받지 못했습니다. 다시 연결해주세요. 반복되면 관리자에게 문의해주세요.";
  return "구글캘린더 연결에 실패했습니다. 다시 시도해주세요. 반복되면 관리자에게 문의해주세요.";
}
