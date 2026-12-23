"use client";
import { hospitalNameMatcher } from "@/lib/hospital-search";
import { useSearchTerm } from "@/hooks/use-search-term";
import { relativeDayLabel, weekdayLabel, withWeekday } from "@/lib/relative-day";

import AutoTextarea from "@/components/common/auto-textarea";
import Pagination from "@/components/common/pagination";
import { scheduleMemoTitle, newScheduleForm, scheduleEditForm, scheduleTimes, substantialScheduleChange, normalizeScheduleForm } from "./schedule-form";
import CircleLoader from "@/components/icons/circle-loader";
import PageLoader from "@/components/common/page-loader";

import Link from "@/components/common/app-link";
import { useSearchParams } from "./overlay-navigation";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { apiFetch } from "@/lib/api";
import { orderHospitalDirectory } from "@/lib/hospital-directory-order";
import { useWorkDraft } from "./use-work-draft";
import { HospitalRegistration } from "./hospital-profile";
import HospitalPicker from "./hospital-picker";
import AuthoringHeader from "./authoring-header";
import { nextDue } from "./work-planning";
import { ChoiceGroup } from "./choice-group";
import { useAuth } from "@/components/provider/auth-provider";
import {
  useWorkspace,
  usePlanning,
  dayString,
  dateLabel,
  dateTime,
  errorText,
  serviceLabels,
  statusLabels,
  scheduleTimeLabel,
  scheduleCategory,
  personalScheduleLabels,
  isLeaveSchedule,
  type WorkRecord,
  type WorkSchedule,
} from "./workspace-data";
export function PageHeading({
  title,
  description,
  action,
}: {
  title: string;
  description: string;
  action?: React.ReactNode;
}) {
  return (
    <div className="work-heading">
      <div>
        <h1>{title}</h1>
        <p>{description}</p>
      </div>
      {action}
    </div>
  );
}
export function ErrorState({
  error,
  retry,
}: {
  error: unknown;
  retry: () => void;
}) {
  return (
    <div
      role="alert"
      className="work-error"
    >
      {errorText(error)} <button onClick={retry}>다시 시도</button>
    </div>
  );
}
export function Empty({ children }: { children: React.ReactNode }) {
  return <p className="work-empty">{children}</p>;
}
export function RecordList({ rows, showRelativeDate = false }: { rows: WorkRecord[]; showRelativeDate?: boolean }) {
  return (
    <div className="work-panel">
      {rows.length ? (
        rows.map((r) => (
          <Link
            className="work-record"
            href={`/work/${r.id}`}
            key={r.id}
          >
            <div className="work-record-heading">
              <strong>{r.title}</strong>
              <span
                className={`work-badge service-${r.serviceType?.toLowerCase() || "general"}`}
              >
                {r.kind === "GENERAL"
                  ? "일반 업무"
                  : serviceLabels[r.serviceType || ""] || "현장 서비스"}
              </span>
              <span
                className={`work-status ${r.status === "COMPLETED" ? "done" : ""}`}
              >
                {statusLabels[r.status]}
              </span>
            </div>
            <div className="work-record-meta">
              {r.siteName && <span className="work-record-hospital">{r.siteName}</span>}
              <time dateTime={r.workDate}>{showRelativeDate ? r.workDate : withWeekday(r.workDate)}{showRelativeDate && <> <span className="hospital-history-age">{relativeDayLabel(r.workDate)}</span></>}</time>
              <span>{r.engineerName ? `담당 ${r.engineerName}` : `작성자 ${r.authorName}`}</span>
            </div>
          </Link>
        ))
      ) : (
        <Empty>아직 작성한 업무가 없습니다.</Empty>
      )}
    </div>
  );
}
function ScheduleRows({ rows }: { rows: WorkSchedule[] }) {
  return (
    <div className="work-panel">
      {rows.length ? (
        rows.map((s) => (
          <Link
            href="/schedule"
            className="work-task"
            key={s.id}
          >
            <span className="work-time">
              {scheduleTimeLabel(s.startAt, s.endAt)}
            </span>
            <div>
              <span className="work-badge">{scheduleCategory(s)}</span>
              <strong>{s.title}</strong>
              <p>
                {s.siteName ? `${s.siteName} · ` : ""}
                {s.authorName}
              </p>
            </div>
            <span className="work-chevron">›</span>
          </Link>
        ))
      ) : (
        <Empty>등록된 일정이 없습니다.</Empty>
      )}
    </div>
  );
}
export function TodayPage() {
  const { session } = useAuth();
  const { records, schedules } = useWorkspace();
  const today = dayString();
  const rows = (schedules.data || []).filter(
    (s) => s.startAt.slice(0, 10) <= today && s.endAt.slice(0, 10) >= today,
  );
  const next = rows.find(
    (s) => new Date(dateTime(s.endAt) + "+09:00").getTime() >= Date.now(),
  );
  if (records.isPending || schedules.isPending) {
    return <PageLoader as="main" />;
  }
  return (
    <main className="work-page">
      <div className="work-date">{dateLabel(today)}</div>
      <PageHeading
        title={`${session?.name || ""}님, 오늘의 업무입니다`}
        description="오늘의 일정과 팀의 업무를 확인하세요."
        action={
          <Link
            className="work-secondary hospital-register desktop-work-action"
            href="/work/new"
          >
            ＋ 업무기록
          </Link>
        }
      />
      <div className="work-overview">
        <section className="work-next">
          <span>다음 일정</span>
          <h2>
            {next?.siteName || next?.title || "등록된 다음 일정이 없습니다"}
          </h2>
          <p>
            {next
              ? `${dateTime(next.startAt).slice(11, 16)} · ${next.title}`
              : "방문·점검 일정을 추가하고 팀과 공유하세요."}
          </p>
          <div>
            {next?.siteId ? (
              <Link href={`/sites/${Number(next.siteId) || next.siteId}`}>
                병원 확인 →
              </Link>
            ) : (
              <Link href="/schedule">일정 확인 →</Link>
            )}
            <Link
              href={
                next?.siteId ? `/work/new?site=${next.siteId}` : "/work/new"
              }
            >
              업무기록 시작
            </Link>
          </div>
        </section>
        <section className="work-notice">
          <strong>병원 상태를 확인하세요</strong>
          <p>모니터링에서 최신 측정값과 확인할 알림을 조회합니다.</p>
          <Link href="/">모니터링 열기 →</Link>
        </section>
      </div>
      <div className="work-two-columns">
        <section>
          <div className="work-section">
            <h2>
              오늘의 일정 <span>{rows.length}</span>
            </h2>
            <Link href="/schedule">전체 보기 →</Link>
          </div>
          {schedules.error ? (
            <ErrorState
              error={schedules.error}
              retry={() => void schedules.refetch()}
            />
          ) : schedules.isPending ? (
            <p><CircleLoader size="xs" /></p>
          ) : (
            <ScheduleRows rows={rows} />
          )}
        </section>
        <section>
          <div className="work-section">
            <h2>팀의 최근 업무</h2>
            <Link href="/work">전체 보기 →</Link>
          </div>
          {records.error ? (
            <ErrorState
              error={records.error}
              retry={() => void records.refetch()}
            />
          ) : records.isPending ? (
            <p><CircleLoader size="xs" /></p>
          ) : (
            <RecordList rows={(records.data || []).slice(0, 3)} />
          )}
        </section>
      </div>
      <Link
        href="/work/new"
        className="work-secondary hospital-register work-floating"
      >
        ＋ 업무기록
      </Link>
    </main>
  );
}
export function HospitalsPage() {
  const { session } = useAuth();
  const sites = useQuery({
    queryKey: ["workspace-hospital-directory", session?.id],
    queryFn: () =>
      apiFetch<
        {
          siteDb: string;
          name: string | null;
          address: string;
          equipment: string[];
          monitoringVisible: boolean;
          hospitalId: number | null;
        }[]
      >("/workspace/hospitals"),
    enabled: !!session,
  });
  const monitoringIds = new Set((sites.data ?? []).filter(s => s.monitoringVisible).map(s => s.siteDb));
  const search = useSearchTerm();
  const [group, setGroup] = useState("전체");
  const [sort, setSort] = useState("모니터링 우선 · 이름순");
  const term = search.term.toLowerCase();
  const matchesName = hospitalNameMatcher(term);
  const matches = (text: string) => text.toLowerCase().includes(term);
  const results = (sites.data ?? []).filter(s =>
    matchesName(s.name || s.siteDb) || matches([s.name || s.siteDb, s.address, ...s.equipment].join(" ")));
  const monitored = results.filter(s => monitoringIds.has(s.siteDb)).length;
  const counts = { 전체: results.length, 모니터링: monitored, "서비스 관리": results.length - monitored };
  const rows = orderHospitalDirectory(
    results.filter(s => group === "전체" || monitoringIds.has(s.siteDb) === (group === "모니터링")),
    monitoringIds, sort,
  );
  return (
    <main className="work-page hospital-index">
      <div className="directory-top">
        <h1>병원 · 장비</h1>
        <label className="directory-search">
          <DirectoryIcon name="search" />
          <input type="search" placeholder="병원명 · 장비 · 주소 검색" aria-label="병원명 · 장비 · 주소 검색"
            value={search.input} onChange={e => search.change(e.target.value)}
            onKeyDown={e => { if (e.key === "Enter" && !e.nativeEvent.isComposing) search.submit(); }} />
        </label>
        <HospitalRegistration />
      </div>
      <div className="directory-tools">
        <div role="group" aria-label="관리 구분">
          {Object.entries(counts).map(([name, count]) => (
            <button type="button" key={name} aria-pressed={group === name} onClick={() => setGroup(name)}>
              {name} <span>{count}</span>
            </button>
          ))}
        </div>
        <label className="directory-sort">
          <DirectoryIcon name="sort" />
          <span className="hidden min-[661px]:inline">{sort}</span>
          <span className="min-[661px]:hidden">정렬</span>
          <select aria-label="병원 정렬" value={sort} onChange={e => setSort(e.target.value)}>
            <option>모니터링 우선 · 이름순</option>
            <option>이름순</option>
            <option>이름 역순</option>
          </select>
        </label>
      </div>
      {sites.error ? (
        <ErrorState error={sites.error} retry={() => void sites.refetch()} />
      ) : sites.isPending ? (
        <PageLoader />
      ) : !rows.length ? (
        <Empty>{!sites.data?.length ? "접근 가능한 병원이 없습니다." : "조건에 맞는 병원이 없습니다."}</Empty>
      ) : (
        <div className="directory-list">
          {rows.map(s => {
            const connected = monitoringIds.has(s.siteDb);
            const equipment = s.equipment.find(matches) || s.equipment[0];
            return (
              <Link className="directory-row" key={s.siteDb} href={`/sites/${Number(s.siteDb) || s.siteDb}`}>
                <strong>{s.name || s.siteDb}</strong>
                <span className={connected ? "directory-badge monitored" : "directory-badge"}>
                  {connected ? "모니터링" : "서비스 관리"}
                </span>
                <span className="directory-device" title={s.equipment.join(" / ")}>
                  <DirectoryIcon name="scan" />
                  {equipment || "장비 정보 미등록"}
                  {s.equipment.length > 1 && <small>+{s.equipment.length - 1}</small>}
                </span>
                <span className="directory-address"><DirectoryIcon name="pin" />{s.address || "주소 미등록"}</span>
              </Link>
            );
          })}
        </div>
      )}
    </main>
  );
}

const directoryPaths = {
  search: "M17 10a7 7 0 1 1-14 0 7 7 0 1 1 14 0m-2 5 6 6",
  sort: "M7 20V4L3 8m4-4 4 4m6-4v16l-4-4m4 4 4-4",
  pin: "M19 10c0 5-7 12-7 12S5 15 5 10a7 7 0 1 1 14 0 M15 10a3 3 0 1 1-6 0 3 3 0 1 1 6 0",
  scan: "M3 8V4h4m10 0h4v4m0 8v4h-4M7 20H3v-4M17 12a5 5 0 1 1-10 0 5 5 0 1 1 10 0",
};
function DirectoryIcon({ name }: { name: keyof typeof directoryPaths }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8"
      strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d={directoryPaths[name]} />
    </svg>
  );
}

export function WorkPage({ onlyOpen = false }: { onlyOpen?: boolean }) {
  const { session } = useAuth();
  const [kind, setKind] = useState("ALL"),
    [search, setSearch] = useState("");
  const [openOnly, setOpenOnly] = useState(onlyOpen),
    [page, setPage] = useState(1);
  const [query, setQuery] = useState("");
  useEffect(() => {
    if (search === query) return;
    const t = setTimeout(() => { setPage(1); setQuery(search); }, 250);
    return () => clearTimeout(t);
  }, [search, query]);
  const params = new URLSearchParams({
    page: String(page),
    size: "20",
    summary: "true",
    query,
    kind,
    openOnly: String(openOnly),
  });
  const records = useQuery({
    queryKey: ["workspace-records", "search", session?.id, params.toString()],
    queryFn: () =>
      apiFetch<{ records: WorkRecord[]; total: number }>(
        `/workspace/records/search?${params}`,
      ),
    enabled: !!session,
  });
  const rows = records.data?.records || [];
  return (
    <main className="work-page">
      <div className="work-list-toolbar">
      <div className="work-pills">
        {[
          ["ALL", "전체"],
          ["FIELD", "현장 서비스"],
          ["GENERAL", "일반 업무"],
        ].map(([id, label]) => (
          <button
            key={id}
            className={kind === id ? "selected" : ""}
            aria-pressed={kind === id}
            onClick={() => { setPage(1); setKind(id); }}
          >
            {label}
          </button>
        ))}
      </div>
      <Link href="/work/new" className="work-secondary hospital-register">＋ 작성</Link>
      <label className="work-check">
        <input
          type="checkbox"
          checked={openOnly}
          onChange={(e) => { setPage(1); setOpenOnly(e.target.checked); }}
        />
        미완료 작업만 보기
      </label>
      </div>
      <input
        className="work-input work-search"
        value={search}
        onChange={(e) => setSearch(e.target.value)}
        placeholder="병원 · 제목 · 내용 검색"
        aria-label="업무 검색"
      />
      {records.error ? (
        <ErrorState
          error={records.error}
          retry={() => void records.refetch()}
        />
      ) : records.isPending ? (
        <PageLoader />
      ) : (
        <>
          <RecordList rows={rows} />
          <Pagination page={page} total={records.data?.total || 0} onPageChange={setPage} label="업무기록 페이지" />
        </>
      )}
    </main>
  );
}
export function SchedulePage({ onSaved, inline = false, hideHeading = false }: { onSaved?: () => void; inline?: boolean; hideHeading?: boolean } = {}) {
  const search = useSearchParams();
  const requestedEdit = search.get("edit");
  const openedEdit = useRef<string | null>(null);
  const initialDate = /^\d{4}-\d{2}-\d{2}$/.test(search.get("date") || "")
    ? search.get("date")!
    : dayString();
  const { session } = useAuth();
  const qc = useQueryClient();
  const [selected, setSelected] = useState(initialDate),
    [open, setOpen] = useState(search.get("new") === "1"),
    [saving, setSaving] = useState(false),
    [error, setError] = useState("");
  const { sites, schedules } = useWorkspace({
    records: false,
    scheduleFrom: selected,
    scheduleTo: selected,
  });
  const [editingSchedule, setEditingSchedule] = useState<WorkSchedule | null>(
    null,
  );
  const [form, setForm] = useState(() => newScheduleForm(initialDate));
  const planning = usePlanning();
  const isPm = form.targetKind==="HOSPITAL" && form.serviceType==="PM" && !!form.siteId;
  const plan=planning.data?.plans.find(p=>p.siteId===form.siteId);
  const due=isPm && plan ? nextDue(plan.lastPmDate??undefined,plan.pmOverride,plan.pmIntervalMonths) : null;
  const linkKey=[form.siteId,due,editingSchedule?.id??"new"].join("/");
  const [choice,setChoice]=useState({key:"",value:""});
  const linkChoice=choice.key===linkKey?choice.value:
    editingSchedule?.siteId===form.siteId && editingSchedule?.pmDue===due?"link":editingSchedule?"separate":"";
  const draft = useWorkDraft({
    storageKey: `mreyes-schedule-draft:${session?.id}`,
    value: { form, editingSchedule },
    shouldKeep: value => substantialScheduleChange(normalizeScheduleForm(value.form, initialDate), value.editingSchedule),
    warnOnLeave: substantialScheduleChange(form, editingSchedule),
    enabled: !!session && open,
    onRestore: (d) => {
      openedEdit.current = requestedEdit;
      setForm(normalizeScheduleForm(d.form, initialDate));
      setEditingSchedule(d.editingSchedule);
      setOpen(true);
    },
    restoreNotice: "일정 내용을 이 기기의 임시저장에서 복구했습니다.",
  });
  useEffect(() => {
    if (!requestedEdit || !/^\d+$/.test(requestedEdit) || openedEdit.current === requestedEdit || schedules.isPending || schedules.error || !session || draft.pending) return;
    const schedule = schedules.data?.find(s => String(s.id) === requestedEdit);
    if (!schedule) {
      openedEdit.current = requestedEdit;
      setError("이 날짜에서 수정할 일정을 찾을 수 없습니다.");
      return;
    }

    openedEdit.current = requestedEdit;
    if (!draft.confirmLeave()) return;
    draft.resume();
    setEditingSchedule(schedule);
    setForm(scheduleEditForm(schedule));
    setOpen(true);
  }, [requestedEdit, schedules.isPending, schedules.error, schedules.data, session, draft]);
  const rows = (schedules.data || [])
    .filter(
      (s) =>
        s.startAt.slice(0, 10) <= selected && s.endAt.slice(0, 10) >= selected,
    )
    .sort((a, b) => a.startAt.localeCompare(b.startAt) || a.id - b.id);
  useEffect(() => {
    const hash = window.location.hash;
    if (/^#schedule-\d+$/.test(hash))
      document
        .getElementById(hash.slice(1))
        ?.scrollIntoView({ block: "center" });
  }, [schedules.data]);
  async function save(e: FormEvent) {
    e.preventDefault();
    setSaving(true);
    setError("");
    try {
      if (!form.body.trim()) throw new Error("메모를 입력해주세요.");
      if(isPm && (planning.isPending || planning.error)) throw new Error("점검 기준을 불러온 뒤 다시 저장해주세요.");
      if(due && !linkChoice) throw new Error("기존 예정과 연결할지 선택해주세요.");
      const times = scheduleTimes(form);
      if (times.endAt < times.startAt) throw new Error("종료 날짜·시간은 시작 이후로 설정해주세요.");
      await apiFetch(
        editingSchedule
          ? `/workspace/schedules/${editingSchedule.id}`
          : "/workspace/schedules",
        {
          method: editingSchedule ? "PUT" : "POST",
          body: JSON.stringify({
            ...form,
            title: scheduleMemoTitle(form.body, form.targetKind === "HOSPITAL" ? form.serviceType : ""),
            ...scheduleTimes(form),
            revision: editingSchedule?.revision,
            updatePmLink:true,
            pmDue:due && linkChoice==="link"?due:null,
            personalKind:
              form.targetKind === "GENERAL" ? form.personalKind : null,
            serviceType:
              form.targetKind === "HOSPITAL" ? (form.serviceType.startsWith("ACR_") ? "ACR" : form.serviceType) : null,
          }),
        },
      );
      await Promise.all([
        qc.invalidateQueries({ queryKey: ["workspace-schedules"] }),
        qc.invalidateQueries({ queryKey: ["workspace-records"] }),
      ]);
      draft.clear();
      setSelected(form.date);
      setOpen(false);
      setEditingSchedule(null);
      setChoice({key:"",value:""});
      setForm({ ...form, title: "", body: "" });
      onSaved?.();
    } catch (e) {
      setError(errorText(e));
    } finally {
      setSaving(false);
    }
  }
  async function remove(id: number) {
    if (!window.confirm("이 일정을 삭제할까요?")) return;
    try {
      await apiFetch(`/workspace/schedules/${id}`, { method: "DELETE" });
      await qc.invalidateQueries({ queryKey: ["workspace-schedules"] });
    } catch (e) {
      setError(errorText(e));
    }
  }
  return (
    <main className={`work-page schedule-page${open ? " schedule-editing" : ""}`}>
      {!hideHeading && (open ? <AuthoringHeader title={editingSchedule ? "일정 수정" : "일정 등록"} /> : <>
      <PageHeading
        title="일정"
        description="방문·점검과 팀의 일정을 함께 확인하세요."
      />
      </>)}
      {open && !editingSchedule && !inline && <div className="work-authoring-kind">
        <a className="work-secondary" href={`/work/create?${new URLSearchParams({ date: form.date })}`} aria-disabled={saving} onClick={event => { if (saving) event.preventDefault(); }}>업무기록 작성</a>
      </div>}
      {!open && <label className="work-date-picker">
        일정 날짜 {weekdayLabel(selected)}
        <input
          className="work-input"
          type="date"
          value={selected}
          onChange={(e) => setSelected(e.target.value)}
        />
      </label>}
      {error && (
        <p
          role="alert"
          className="work-error"
        >
          {error}
        </p>
      )}
      {draft.pending && (
        <div
          className="work-panel work-draft-notice"
          role="status"
        >
          <p>이 기기에 저장하지 않은 일정이 있습니다.</p>
          <div className="work-form-actions">
            <button
              type="button"
              onClick={draft.discard}
            >
              버리기
            </button>
            <button
              type="button"
              className="work-primary"
              onClick={draft.restore}
            >
              복구
            </button>
          </div>
        </div>
      )}
      {open && draft.notice && (
        <p
          className="work-hint"
          role="status"
        >
          {draft.notice}
        </p>
      )}
      {open && (
        <form
          className="work-form work-panel"
          aria-label={editingSchedule ? "일정 수정" : "일정 작성"}
          onSubmit={save}
        >
          <ChoiceGroup
            legend="대상"
            value={form.targetKind}
            options={[
              ["HOSPITAL", "병원"],
              ["GENERAL", "병원 외 일정"],
            ]}
            onChange={(targetKind) =>
              setForm({ ...form, targetKind, siteId: "", endDate: form.date })
            }
          />
          {form.targetKind === "GENERAL" ? (
            <ChoiceGroup
              legend="분류"
              value={form.personalKind}
              options={Object.entries(personalScheduleLabels)}
              onChange={(personalKind) => setForm({ ...form, personalKind, endDate: form.date })}
            />
          ) : (
            <>
              <ChoiceGroup
                legend="서비스 유형"
                value={form.serviceType}
                options={Object.entries(serviceLabels).flatMap(([key, label]) => key === "CALL" ? [] : key === "ACR" ? [["ACR_DOC", "ACR 서류"], ["ACR_FULL", "ACR 정밀"]] : [[key, label]])}
                onChange={(serviceType) => setForm({ ...form, serviceType, title: !form.title.trim() || Object.values(serviceLabels).includes(form.title) || ["ACR 서류", "ACR 정밀"].includes(form.title) ? (serviceType === "ACR_DOC" ? "ACR 서류" : serviceType === "ACR_FULL" ? "ACR 정밀" : serviceLabels[serviceType]) : form.title })}
              />
              <div className="work-picker-field">
                병원 *
                <HospitalPicker
                  sites={sites.data || []}
                  value={form.siteId}
                  onChange={(siteId) => setForm({ ...form, siteId })}
                />
              </div>
            </>
          )}
          {due && <>
            <ChoiceGroup legend={`기존 정기점검 예정 · ${withWeekday(due)}`}
              options={[["link","기존 예정과 연결"],["separate","별도 일정으로 등록"]]}
              value={linkChoice} onChange={value=>setChoice({key:linkKey,value})} />
            <p className="work-hint">연결하면 방문 일정만 표시됩니다. 일정을 삭제하면 기존 예정이 다시 표시됩니다.</p>
          </>}
          {isPm && planning.error && <button type="button" className="work-secondary" onClick={()=>void planning.refetch()}>점검 기준 다시 불러오기</button>}
          <div className="schedule-date-fields">
            <label>일정 날짜 {weekdayLabel(form.date)}<input className="work-input" required type="date" value={form.date} onChange={event => {
              const date = event.target.value;
              setForm({...form,date,endDate:form.endDate === form.date || form.endDate < date ? date : form.endDate});
            }} /></label>

          </div>
          {form.targetKind === "GENERAL" && form.personalKind === "leave" && (
            <label>종료 날짜 {weekdayLabel(form.endDate)}<input className="work-input" required type="date" min={form.date} value={form.endDate} onChange={event=>setForm({...form,endDate:event.target.value})} /></label>
          )}
          <label>
            메모
            <AutoTextarea
              required
              className="work-input"
              maxLength={10000}
              value={form.body}
              onChange={(e) => setForm({ ...form, body: e.target.value })}
            />
          </label>
          <div className="work-form-actions">
            <button className="action-cancel"
              type="button"
              onClick={() => {
                if (draft.confirmLeave()) {
                  draft.pause();
                  setOpen(false);
                }
              }}
            >
              취소
            </button>
            <button
              disabled={saving || !!draft.pending}
              className="action-save work-primary"
            >
              {saving ? <CircleLoader size="xs" inline /> : "일정 저장"}
            </button>
          </div>
        </form>
      )}
      {!open && <div className="work-section">
        <h2>{dateLabel(selected)}</h2>
        <span>{rows.length}건</span>
      </div>}
      {!open && (schedules.error ? (
        <ErrorState
          error={schedules.error}
          retry={() => void schedules.refetch()}
        />
      ) : (
        <div className="schedule-list">
          {rows.map((s) => (
            <article
              className="schedule-card"
              id={`schedule-${s.id}`}
              key={s.id}
            >
              <div className="schedule-card-heading">
                <div className="schedule-card-title">
                  <span className="schedule-time">
                    {scheduleTimeLabel(s.startAt, s.endAt)}
                  </span>
                  <span
                    className={`schedule-category category-${s.personalKind || s.serviceType?.toLowerCase() || "unknown"}`}
                  >
                    {scheduleCategory(s)}
                  </span>
                </div>

              </div>
              <div className="work-section">
                {(s.linkedRecords || []).map((r) => (
                  <Link
                    className="work-back"
                    key={r.id}
                    href={`/work/${r.id}`}
                  >
                    {withWeekday(r.workDate)} · {r.title} →
                  </Link>
                ))}
              </div>
              <dl className="schedule-card-meta">
                <div>
                  <dt>대상</dt>
                  <dd>
                    {s.targetKind === "GENERAL" || s.personalKind
                      ? "병원 외 일정"
                      : s.targetKind === "HOSPITAL" || s.siteId
                        ? "병원"
                        : "미등록"}
                  </dd>
                </div>
                {s.siteName && (
                  <div>
                    <dt>병원</dt>
                    <dd>
                      {s.siteId ? (
                        <Link
                          className="work-back"
                          href={`/sites/${Number(s.siteId) || s.siteId}`}
                        >
                          {s.siteName} →
                        </Link>
                      ) : (
                        s.siteName
                      )}
                    </dd>
                  </div>
                )}
                <div>
                  <dt>등록자</dt>
                  <dd>{s.authorName || "정보 없음"}</dd>
                </div>
              </dl>
              {(s.body?.trim() || s.title) && (
                <div className="schedule-card-note">
                  <span>메모</span>
                  <p className="work-prewrap">{s.body || s.title}</p>
                </div>
              )}
              <div className="work-form-actions detail-bottom-actions">
                {!isLeaveSchedule(s) && <Link className="work-secondary" href={`/work/new?schedule=${s.id}`}>업무기록 작성</Link>}
                {!!session && <>
                  <button type="button" className="work-primary" onClick={() => {
                    if (draft.pending || !draft.confirmLeave()) return;
                    draft.resume(); setEditingSchedule(s); setForm(scheduleEditForm(s)); setOpen(true);
                  }}>수정</button>
                  <button type="button" className="action-danger" onClick={() => void remove(s.id)}>삭제</button>
                </>}
              </div>
            </article>
          ))}
          {!rows.length && (
            schedules.isPending ? <PageLoader /> : <Empty>등록된 일정이 없습니다.</Empty>
          )}
        </div>
      ))}
    </main>
  );
}
