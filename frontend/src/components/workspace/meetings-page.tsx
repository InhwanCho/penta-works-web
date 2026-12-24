"use client";
import { useSearchTerm } from "@/hooks/use-search-term";
import { useMobileWorkspace } from "@/hooks/use-mobile-workspace";
import { withWeekday } from "@/lib/relative-day";
import ChevronDownIcon from "@/components/icons/chevron-down-icon";
import XIcon from "@/components/icons/x-icon";
import ChevronRightIcon from "@/components/icons/chevron-right-icon";
import SearchIcon from "@/components/icons/search-icon";
import AutoTextarea from "@/components/common/auto-textarea";
import { useLayoutEffect, useRef, useMemo, useState, type FormEvent } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import Link from "@/components/common/app-link";
import PageLoader from "@/components/common/page-loader";
import { useAuth } from "@/components/provider/auth-provider";
import { apiFetch } from "@/lib/api";
import { meetingHeadings, meetingHtml, meetingText, splitMeeting, joinMeeting, meetingReportPeriod, type MeetingSections } from "@/lib/meeting-content";
import { errorText, dayString } from "./workspace-data";
import { useMeetingAccess, type Meeting } from "./meetings-data";
import WorkspaceDrawer from "./workspace-drawer";
import { PhotoAttachments, PhotoGallery } from "./work-photos";

const monthLabel = (key: string) => key.slice(0,4) + "년 " + Number(key.slice(5)) + "월";
function reportLabel(value:string) {
  return meetingReportPeriod(value).split(" ~ ").map(day =>
    withWeekday(day.replaceAll(".", "-"), day.slice(5))
  ).join(" ~ ");
}

export default function MeetingsPage() {
  const { session,isLoading,isAdmin }=useAuth();
  const access=useMeetingAccess();
  const qc=useQueryClient();
  const {input,change:setSearch,term:search}=useSearchTerm();
  const [selected,setSelected]=useState<number|null>(null), [editing,setEditing]=useState<Meeting|"new"|null>(null), [error,setError]=useState("");
  // Only full-text searches need the full collection.
  const searching=!!search.trim();
  const query=useQuery({queryKey:["workspace-meetings",session?.id,searching],queryFn:()=>apiFetch<Meeting[]>(searching?"/workspace/meetings":"/workspace/meetings/summaries"),enabled:!!access.data?.allowed,staleTime:30_000});
  const full=useQuery({queryKey:["workspace-meetings",session?.id,"detail",selected],queryFn:()=>apiFetch<Meeting>(`/workspace/meetings/${selected}`),enabled:!!access.data?.allowed && selected!==null && !searching});
  const rows = useMemo(() => (query.data ?? []).map(row => {
    const sections = splitMeeting(row.contentMarkdown.replace(/^<h2>지난주 진행 내용<\/h2>\s*/, ""));
    return {
      ...row,
      preview: (meetingText(sections[0]) || meetingText(sections[1]) || meetingText(sections[2])).slice(0,160),
      searchText: [row.title, row.authorName, meetingText(row.contentMarkdown)].join(" ").toLowerCase(),
    };
  }), [query.data]);
  const term = search.trim().toLowerCase();
  const mobile = useMobileWorkspace();
  const [mine,setMine] = useState(false);
  const [period,setPeriod] = useState("");
  const [collapsed,setCollapsed] = useState(false);
  const list = useRef<HTMLDivElement>(null);
  const previousSelection = useRef<number|null>(null);
  const months = Array.from(new Set(rows.map(row => row.meetingAt.slice(0,7))));
  const matches = rows.filter(row => row.searchText.includes(term) && row.meetingAt.startsWith(period));
  const owned = matches.filter(row => row.authorId === session?.id);
  const filtered = mine ? owned : matches;
  const groups = new Map<string, typeof rows>();
  for (const row of filtered) {
    const key = row.meetingAt.slice(0,7);
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key)!.push(row);
  }
  function select(id:number|null) {
    setError("");
    setSelected(id);
  }
  const current=searching ? rows.find(row=>row.id===selected) : full.data;
  const split = !!current && !mobile;
  useLayoutEffect(() => {
    const previous = previousSelection.current;
    previousSelection.current = selected;
    if (mobile || !list.current) return;
    if (split) {
      if (list.current.getBoundingClientRect().top < 64) {
        list.current.scrollIntoView({block:"start"});
      }
      list.current.querySelector('[aria-current="true"]')?.scrollIntoView({block:"nearest"});
    } else if (previous && document.activeElement === document.body) {
      list.current.querySelector<HTMLButtonElement>(`[data-meeting-id="${previous}"]`)?.focus();
    }
  }, [selected,split,mobile]);
  if(isLoading||session&&access.isPending)return <PageLoader as="main" />;
  if(!session)return <main className="work-page"><Link href="/login?next=/meetings">로그인 후 회의록을 이용하세요.</Link></main>;
  if(access.error)return <main className="work-page"><p className="work-error">{errorText(access.error)}</p><button className="work-secondary" onClick={()=>void access.refetch()}>다시 시도</button></main>;
  if(!access.data?.allowed)return <main className="work-page"><h1>사내 회의록</h1><p className="work-hint">펜타웍스 소속 계정만 이용할 수 있습니다.</p></main>;
  async function remove(row:Meeting) {
    if(!window.confirm(`‘${row.title}’ 회의록을 삭제할까요?`))return;
    try {await apiFetch(`/workspace/meetings/${row.id}?revision=${row.revision}`,{method:"DELETE"});setSelected(null);await qc.invalidateQueries({queryKey:["workspace-meetings"]});}
    catch(e){setError(errorText(e));}
  }
  const detail = current && (
      <div className="meeting-detail" key={current.id}>
        {error&&<p role="alert" className="work-error">{error}</p>}
        <div className="meeting-detail-toolbar">
          <div>
            <h3 className="meeting-detail-title">{current.title}</h3>
            <p><time dateTime={current.meetingAt}>{withWeekday(current.meetingAt.slice(0,10), current.meetingAt.slice(0,10).replaceAll("-","."))} {current.meetingAt.slice(11,16)}</time> · 작성 {current.authorName}</p>
          </div>
          <div className="meeting-detail-actions">
            <button type="button" className="work-secondary" onClick={() => setEditing(current)}>수정</button>
            {(isAdmin || current.authorId === session.id) && <button type="button" className="work-secondary action-danger" onClick={() => void remove(current)}>삭제</button>}
            {split && <button type="button" aria-label="상세 닫기" className="meeting-close" onClick={()=>select(null)}><XIcon width="18" height="18" /></button>}
          </div>
        </div>
        <p className="meeting-period">지난주 보고　{reportLabel(current.meetingAt)}</p>
        <article className="meeting-content" dangerouslySetInnerHTML={{__html:meetingHtml(current.contentMarkdown)}} />
        <PhotoGallery meetingId={current.id} />
        <p className="work-hint meeting-updated">최근 수정 {current.updatedByName} · {current.updatedAt}</p>
      </div>
  );
  return <main className="work-page meetings-page hospital-index">
    {selected!==null && !searching && full.isPending && <PageLoader />}
    {selected!==null && !searching && full.error && <button className="work-secondary" onClick={()=>void full.refetch()}>회의록 상세 다시 시도</button>}
    <header className="directory-top">
      <h1>회의록</h1>
      <label className="directory-search">
        <SearchIcon />
        <input type="search" aria-label="회의록 검색" placeholder="제목 · 내용 · 작성자 검색" value={input} onChange={event=>{setSearch(event.target.value);select(null);setCollapsed(false);}} />
      </label>
      <button type="button" className="work-secondary hospital-register" aria-label="회의록 작성" onClick={()=>setEditing("new")}>작성</button>
    </header>
    <div className="directory-tools">
      <div role="group" aria-label="작성자 필터">
        {[false,true].map(own => <button key={String(own)} type="button" aria-pressed={mine===own}
          onClick={()=>{setMine(own);select(null);setCollapsed(false);}}>
          {own?"내가 작성":"전체"} <span>{own?owned.length:matches.length}</span>
        </button>)}
      </div>
      <label className="directory-sort">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" aria-hidden="true"><path d="M3 5h18v16H3zM7 3v4m10-4v4M3 10h18"/></svg>
        {period?monthLabel(period):"전체 기간"}<ChevronDownIcon/>
        <select aria-label="회의 기간" value={period} onChange={event=>{setPeriod(event.target.value);select(null);setCollapsed(false);}}>
          <option value="">전체 기간</option>
          {months.map(key=><option key={key} value={key}>{monthLabel(key)}</option>)}
        </select>
      </label>
    </div>
    {error && !current && <p role="alert" className="work-error">{error}</p>}
    {query.isPending ? <PageLoader /> : query.error ? (
      <div className="work-panel work-empty">
        <p className="work-error">{errorText(query.error)}</p>
        <button className="work-secondary" onClick={() => void query.refetch()}>다시 시도</button>
      </div>
    ) : filtered.length ? (
      <div className={split?"meeting-browser is-split":"meeting-browser"} ref={list}>
        <div className="meeting-list">
          {!split && <button type="button" className="meeting-toggle" aria-expanded={!collapsed} onClick={()=>setCollapsed(!collapsed)}>
            회의록 목록 <span>{filtered.length}건</span><ChevronDownIcon/>
          </button>}
          {!collapsed && <div className="meeting-groups">
            {Array.from(groups, ([key,items])=><section key={key}>
              <h2>{monthLabel(key)}<span>{items.length}건</span></h2>
              {items.map(row => (
                <button type="button" className="meeting-card" data-meeting-id={row.id} key={row.id} onClick={()=>select(row.id)}
                  aria-current={selected===row.id} aria-haspopup={mobile?"dialog":undefined}>
                  <time dateTime={row.meetingAt.slice(0,10)}>{withWeekday(row.meetingAt.slice(0,10),row.meetingAt.slice(5,10).replace("-","."))}</time>
                  <span className="meeting-card-main">
                    <strong>
                      <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M14 2H5v20h14V7z M14 2v6h5M9 12h6m-6 4h6"/></svg>
                      <span>{row.title}</span>
                      {row.photoCount>0 && <small aria-label={`첨부 사진 ${row.photoCount}장`}><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M20 11 11 20a5 5 0 0 1-7-7L14 3a3.5 3.5 0 0 1 5 5l-10 10a2 2 0 0 1-3-3l9-9"/></svg>{row.photoCount}</small>}
                    </strong>
                    {!split && row.preview && <span className="meeting-preview">{row.preview}</span>}
                  </span>
                  <span className="meeting-card-author">{row.authorName}</span>
                  <ChevronRightIcon />
                </button>
              ))}
            </section>)}
          </div>}
        </div>
        {split && detail}
      </div>
    ) : (
      <div className="work-panel work-empty" role="status">
        {rows.length ? "검색에 맞는 회의록이 없습니다." : "첫 회의록을 작성해주세요."}
      </div>
    )}
    {mobile && current && !editing && <WorkspaceDrawer title="회의록 상세" onClose={()=>select(null)} className="meeting-detail-drawer">
      {detail}
    </WorkspaceDrawer>}
    {editing&&<WorkspaceDrawer title={editing==="new"?"회의록 작성":"회의록 수정"} onClose={()=>setEditing(null)} className="meeting-detail-drawer">
      <MeetingForm key={editing==="new"?"new":`${editing.id}-${editing.revision}`} row={editing==="new"?undefined:editing} onCancel={()=>setEditing(null)} onSaved={async id=>{await Promise.all([qc.invalidateQueries({queryKey:["workspace-meetings"]}),qc.invalidateQueries({queryKey:["workspace-meeting-photos",id]})]);setSearch("");setMine(false);setPeriod("");setCollapsed(false);select(id);setEditing(null);}} />
    </WorkspaceDrawer>}
  </main>;
}

function MeetingForm({row,onSaved,onCancel}:{row?:Meeting;onSaved:(id:number)=>Promise<void>;onCancel:()=>void}) {
  const originals=useMemo(()=>splitMeeting(row?.contentMarkdown||""),[row?.contentMarkdown]);
  const [title,setTitle]=useState(row?.title||""),[date,setDate]=useState(row?.meetingAt||`${dayString()}T10:00`);
  const [sections,setSections]=useState<MeetingSections>(()=>originals.map(meetingText) as MeetingSections);
  const [busy,setBusy]=useState(false),[error,setError]=useState("");
  const [photoIds, setPhotoIds] = useState<number[]>([]);
  const [photoBusy, setPhotoBusy] = useState(!!row);
  const meaningful=sections.some(value=>meetingText(value).trim());
  async function submit(event:FormEvent) {
    event.preventDefault();if(busy||photoBusy||!meaningful)return;setBusy(true);setError("");
    try {
      const resolvedTitle=title.trim()||`${Number(date.slice(5,7))}월 ${Number(date.slice(8,10))}일 주간 회의록`;
      const input={title:resolvedTitle,meetingAt:date,participantNames:row?.participantNames||"",contentMarkdown:joinMeeting(sections,originals),revision:row?.revision,photoIds};
      const result=await apiFetch<{id:number}|undefined>(`/workspace/meetings${row?`/${row.id}`:""}`,{method:row?"PUT":"POST",body:JSON.stringify(input)});
      await onSaved(row?.id||result!.id);
    } catch(e){setError(errorText(e));}finally{setBusy(false);}
  }
  return <form className="work-form meeting-form" onSubmit={submit}>
    <div className="meeting-form-fields">
      <label>제목<input className="work-input" maxLength={200} value={title} placeholder="비우면 회의 날짜로 자동 입력" disabled={busy} onChange={event=>setTitle(event.target.value)} /></label>
      <label>회의 일시<input className="work-input" type="datetime-local" required value={date} disabled={busy} onChange={event=>setDate(event.target.value)} /></label>
    </div>
    {date && <p className="meeting-period">지난주 보고 · {meetingReportPeriod(date)}</p>}
    {meetingHeadings.map((heading,i)=><label key={heading}>{heading}<AutoTextarea className="work-input" rows={i===0?7:4} value={sections[i]} disabled={busy} placeholder={["방문·점검·수리 내용과 결과","계속 진행 중인 작업, 병원별 이슈","이번 주 방문·PM·수리 계획"][i]} onChange={event=>setSections(value=>value.map((text,index)=>index===i?event.target.value:text) as MeetingSections)} /></label>)}
    <PhotoAttachments meetingId={row?.id} disabled={busy} onChange={setPhotoIds} onBusy={setPhotoBusy} />
    {error&&<p className="work-error" role="alert">{error}</p>}
    <div className="work-form-actions"><button type="button" className="action-cancel work-secondary" disabled={busy} onClick={onCancel}>취소</button><button type="submit" className="action-save work-primary" disabled={busy||photoBusy||!meaningful}>{busy?"저장 중…":"저장"}</button></div>
  </form>;
}
