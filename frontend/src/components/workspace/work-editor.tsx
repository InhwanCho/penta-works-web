"use client";
import { withWeekday, koreanTimestamp, weekdayLabel } from "@/lib/relative-day";
import AnimatedDetails from "@/components/common/animated-details";

import AutoTextarea from "@/components/common/auto-textarea";
import Select from "@/components/common/select";
import CircleLoader from "@/components/icons/circle-loader";
import PageLoader from "@/components/common/page-loader";

import { useEffect, useState, useRef, useContext, type FormEvent } from "react";
import { OverlayNavigation, useRouter, useSearchParams } from "./overlay-navigation";
import Link from "@/components/common/app-link";
import WorkspaceDrawer from "./workspace-drawer";
import { hasMeaningfulWorkDraft } from "./meaningful-work-draft";
import AuthoringHeader from "./authoring-header";
import AuthoringKind from "./authoring-kind";
import { useWorkDraft } from "./use-work-draft";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { apiFetch } from "@/lib/api";
import { useAuth } from "@/components/provider/auth-provider";
import {
  useWorkspace,
  isLeaveSchedule,
  dayString,
  errorText,
  statusLabels,
  serviceLabels,
  type WorkRecord,
} from "./workspace-data";
import { Empty, ErrorState, PageHeading } from "./workspace-pages";
import HospitalPicker from "./hospital-picker";
import { ChoiceGroup } from "./choice-group";
import ServiceFields from "./service-fields";
import {
  initialDetails,
  parseDetails,
  computedDetails,
  magneticFieldFromModel,
  type WorkDetails,
} from "./service-form-model";
import {
  PhotoAttachments,
  PhotoGallery,
  type PhotoAttachmentApi,
} from "./work-photos";
import { AssetSelection, AssetRecordSummary, HospitalEquipmentSelection } from "./hospital-assets";
const generalTypes: [string, string][] = [
  ["repair", "고장수리"],
  ["etc", "기타"],
];
export default function WorkEditor({ id }: { id?: string }) {
  const overlay = useContext(OverlayNavigation);
  const attachmentApi = useRef<PhotoAttachmentApi>(null);
  const router = useRouter(),
    search = useSearchParams(),
    qc = useQueryClient();
  const { session } = useAuth();
  const [schedulePickerOpen,setSchedulePickerOpen]=useState(false);
  const { sites, schedules } = useWorkspace({ records: false, schedules: !!id || !!search.get("schedule") || schedulePickerOpen });
  const records = useQuery({
    queryKey: ["workspace-records", "detail", session?.id, id],
    queryFn: () => apiFetch<WorkRecord>(`/workspace/records/${id}`),
    enabled: !!session && !!id,
  });
  const [form, setForm] = useState({
    kind: "FIELD",
    siteId: search.get("site") || "",
    serviceType: ["PM", "ACR"].includes(search.get("type") || "") ? search.get("type")! : "PM",
    title: "",
    body: "",
    workDate: search.get("date") || dayString(),
    status: "COMPLETED",
  });
  const [details, setDetails] = useState<WorkDetails>(() => ({
      ...initialDetails(),
      ...(["full", "doc"].includes(search.get("acrKind") || "") ? { acrKind: search.get("acrKind")! } : {}),
      assetIds:
        search.get("asset") && /^\d+$/.test(search.get("asset")!)
          ? [Number(search.get("asset"))]
          : [],
    })),
    [photoIds, setPhotoIds] = useState<number[] | null>(null),
    [photoBusy, setPhotoBusy] = useState(false);
  const [loadedId, setLoadedId] = useState<string | undefined>(),
    [editing, setEditing] = useState(!id || search.get("edit") === "1"),
    [saving, setSaving] = useState(false),
    [error, setError] = useState("");
  const record = records.data;
  const [revision, setRevision] = useState<number | null>(null);
  const [restoredPhotos, setRestoredPhotos] = useState<number[] | undefined>();
  const [historyOpen, setHistoryOpen] = useState(false);
  const history = useQuery({
    queryKey: ["workspace-record-history", session?.id, id],
    queryFn: () =>
      apiFetch<
        {
          id: number;
          revision: number;
          action: string;
          actorName: string;
          createdAt: string;
          snapshotJson: string;
        }[]
      >(`/workspace/records/${id}/history`),
    enabled: !!session && !!id && historyOpen,
  });
  const draft = useWorkDraft({
    storageKey: `mreyes-work-draft:${session?.id}:${id || "new"}`,
    value: { form, details, photoIds, revision },
    shouldKeep: hasMeaningfulWorkDraft,
    enabled:
      !!session && editing && (!id || (loadedId === id && photoIds !== null)),
    onRestore: (d) => {
      setForm(d.form);
      setDetails(d.details);
      setPhotoIds(d.photoIds);
      setRestoredPhotos(d.photoIds ?? undefined);
      setRevision(d.revision);
      linkedFromQuery.current = true;
    },
  });
  useEffect(() => {
    if (record && loadedId !== id) {
      setForm({
        kind: record.kind,
        siteId: record.siteId || "",
        serviceType: record.serviceType || "PM",
        title: record.title,
        body: record.body,
        workDate: record.workDate,
        status: record.status,
      });
      setDetails({
        ...parseDetails(record.detailsJson),
        scheduleId: record.scheduleId || null,
        engineer:
          record.engineerName ?? parseDetails(record.detailsJson).engineer,
      });
      setPhotoIds(null);
      setRevision(record.revision);
      setLoadedId(id);
    }
  }, [record, loadedId, id]);
  const linkedFromQuery = useRef(false);
  useEffect(() => {
    if (
      id ||
      linkedFromQuery.current ||
      !search.get("schedule") ||
      !schedules.data
    )
      return;
    const schedule = schedules.data.find(
      (s) => String(s.id) === search.get("schedule"),
    );
    linkedFromQuery.current = true;
    if (!schedule || isLeaveSchedule(schedule)) {
      setError("연결할 일정을 찾을 수 없습니다. 일정을 다시 선택해주세요.");
      return;
    }
    setForm((f) => ({
      ...f,
      kind: schedule.siteId ? "FIELD" : "GENERAL",
      siteId: schedule.siteId || "",
      serviceType: schedule.serviceType || "ETC",
      workDate: schedule.startAt.slice(0, 10),
    }));
    setDetails((d) => ({
      ...d,
      scheduleId: schedule.id,
      personalKind:
        schedule.personalKind === "edu"
          ? "education"
          : schedule.personalKind || d.personalKind,
    }));
  }, [id, search, schedules.data]);
  async function save(e: FormEvent) {
    e.preventDefault();
    if (photoBusy) return;
    setSaving(true);
    setError("");
    try {
      if (form.kind === "FIELD" && !form.siteId)
        throw Error("병원을 선택해주세요.");
      const computed = computedDetails({
        ...details,
        personalKind: form.kind === "GENERAL" ? (details.personalKind === "repair" ? "repair" : "etc") : details.personalKind,
        engineer: details.engineer || session?.name || "",
        assetIds: form.kind === "FIELD" ? details.assetIds : [],
      });
      const title =
        form.title.trim() ||
        (form.kind === "FIELD"
          ? form.serviceType === "COLDHEAD"
            ? `Cold Head ${details.coldheadPosition}`
            : serviceLabels[form.serviceType]
          : "일반 업무");
      const body =
        form.body.trim() ||
        (["PM", "ACR"].includes(form.serviceType) && form.kind === "FIELD"
          ? `${title} 점검표`
          : form.body);
      const result = await apiFetch<{ id?: number; revision?: number }>(
        id ? `/workspace/records/${id}` : "/workspace/records",
        {
          method: id ? "PUT" : "POST",
          body: JSON.stringify({
            ...form,
            title,
            body,
            details: !id && !computed.scheduleId && form.siteId===search.get("site") && search.get("pmDue")
              ? {...computed,completedPmSite:form.siteId,completedPmDue:search.get("pmDue")} : computed,
            photoIds,
            revision,
          }),
        },
      );
      draft.clear();
      if (result.revision) setRevision(result.revision);
      await Promise.all([
        qc.invalidateQueries({ queryKey: ["workspace-record-history"] }),
        qc.invalidateQueries({ queryKey: ["workspace-records"] }),
        qc.invalidateQueries({ queryKey: ["workspace-schedules"] }),
        qc.invalidateQueries({ queryKey: ["workspace-search"] }),
        qc.invalidateQueries({ queryKey: ["workspace-planning"] }),
        qc.invalidateQueries({ queryKey: ["workspace-photos"] }),
        qc.invalidateQueries({ queryKey: ["workspace-assets"] }),
      ]);
      if (id) setEditing(false);
      else router.replace(`/work/${result.id}`);
    } catch (e) {
      setError(errorText(e));
    } finally {
      setSaving(false);
    }
  }
  async function remove() {
    if (!window.confirm("이 업무기록을 삭제할까요?")) return;
    setSaving(true);
    try {
      await apiFetch(`/workspace/records/${id}`, { method: "DELETE" });
      await Promise.all([
        qc.invalidateQueries({ queryKey: ["workspace-records"] }),
        qc.invalidateQueries({ queryKey: ["workspace-schedules"] }),
        qc.invalidateQueries({ queryKey: ["workspace-planning"] }),
        qc.invalidateQueries({ queryKey: ["workspace-search"] }),
      ]);
      router.replace("/work");
    } catch (e) {
      setError(errorText(e));
    } finally {
      setSaving(false);
    }
  }
  if (id && records.error)
    return (
      <main className="work-page">
        <ErrorState
          error={records.error}
          retry={() => void records.refetch()}
        />
      </main>
    );
  if (id && records.isPending)
    return <PageLoader as="main" />;
  if (id && !record)
    return (
      <main className="work-page">
        <Empty>기록을 찾을 수 없거나 접근 권한이 없습니다.</Empty>
        <Link href="/work">목록으로</Link>
      </main>
    );
  const canEdit = !!session;
  const field = form.kind === "FIELD",
    type = form.serviceType;
  return (
    <main className={`work-page work-editor${editing ? " work-editor-editing" : ""}`}>
      {editing ? <AuthoringHeader title={id ? "업무기록 수정" : "업무기록 등록"} /> : overlay && id ? record && <p className="work-hint work-record-detail-meta overview-record-info"><span>{withWeekday(record.workDate)} · 작성자 {record.authorName}</span><RecordMeta record={record} /></p> : <>
      <PageHeading
        title={id ? (editing ? "업무기록 수정" : "업무기록") : "새 업무기록"}
        description={
          editing
            ? "작업 구분에 맞는 점검·서비스 기록을 작성하세요."
            : `${withWeekday(record?.workDate)} · 작성자 ${record?.authorName}`
        }

      />
      </>}
      {editing && !id && <AuthoringKind date={form.workDate} disabled={saving || photoBusy} />}
      {editing && draft.pending && (
        <div
          className="work-panel work-draft-notice work-draft-toast"
          role="status"
        >
          <div className="work-draft-copy"><strong>작성하다 남긴 내용이 있습니다. 이어서 작성할까요?</strong><time dateTime={new Date(draft.pending.at).toISOString()}>{koreanTimestamp(draft.pending.at)}</time></div>
          <div className="work-form-actions">
            <button
              type="button"
              onClick={draft.discard}
            >
              삭제
            </button>
            <button
              type="button"
              className="work-primary"
              onClick={draft.restore}
            >
              이어쓰기
            </button>
          </div>
        </div>
      )}
      {editing && draft.notice && draft.notice !== "이 기기에 임시저장됨" && (
        <p
          className="text-text-secondary my-2 text-sm"
          role="status"
        >
          {draft.notice}
        </p>
      )}
      {!editing && id && historyOpen && (
        <WorkspaceDrawer title="업무기록 변경 이력" onClose={() => setHistoryOpen(false)}>
        <div className="work-history-body">
          {history.isPending ? (
            <p className="py-2 text-sm"><CircleLoader size="xs" /></p>
          ) : history.error ? (
            <button
              type="button"
              onClick={() => void history.refetch()}
            >
              다시 불러오기
            </button>
          ) : !history.data?.length ? (
            <p className="text-text-secondary py-2 text-sm">
              변경 이력 도입 이후의 수정 내역이 표시됩니다.
            </p>
          ) : (
            history.data.map((h) => (
              <AnimatedDetails
                key={h.id}
                className="border-t border-slate-200 py-2 text-sm dark:border-white/10"
              >
                <summary className="cursor-pointer">
                  {h.actorName || "삭제된 사용자"} ·{" "}
                  {h.action === "BEFORE"
                    ? "수정 전"
                    : h.action === "CREATE"
                      ? "등록"
                      : "수정"}{" "}
                  · 버전 {h.revision} ·{" "}
                  {koreanTimestamp(h.createdAt)}
                </summary>
                <HistorySnapshot json={h.snapshotJson} />
              </AnimatedDetails>
            ))
          )}
        </div>
        </WorkspaceDrawer>
      )}
      {error && (
        <p
          className="work-error"
          role="alert"
        >
          {error}
          {id && (
            <a
              className="ml-2 underline"
              href={`/work/${id}`}
              target="_blank"
              rel="noreferrer"
            >
              최신 내용 새 창에서 보기
            </a>
          )}
        </p>
      )}
      {editing ? (
        <form
          aria-label={id ? "업무기록 수정" : "업무기록 작성"}
          onDragOver={(e) => {
            if (e.dataTransfer.types.includes("Files")) e.preventDefault();
          }}
          onDrop={(e) => {
            if (e.dataTransfer.files.length) {
              e.preventDefault();
              attachmentApi.current?.addFiles(Array.from(e.dataTransfer.files));
            }
          }}
          onPaste={(e) => {
            if (e.clipboardData.files.length) {
              e.preventDefault();
              attachmentApi.current?.addFiles(
                Array.from(e.clipboardData.files),
              );
            }
          }}
          onSubmit={save}
          className="work-panel work-form"
        >
          <ChoiceGroup
            legend="대상"
            value={form.kind}
            onChange={(kind) => setForm({ ...form, kind })}
            options={[
              ["FIELD", "병원 · 현장 서비스"],
              ["GENERAL", "병원 외 · 일반 업무"],
            ]}
          />
          {field ? (
            <>
              <ChoiceGroup
                legend="작업 구분"
                value={type}
                onChange={(serviceType) =>
                  setForm({
                    ...form,
                    serviceType,
                    status: serviceType === "CALL" ? "COMPLETED" : form.status,
                  })
                }
                options={Object.entries(serviceLabels)}
              />
              <div className="work-picker-field">
                병원 <span aria-hidden="true">*</span>
                <HospitalPicker
                  sites={sites.data || []}
                  value={form.siteId}
                  onChange={(siteId) => {
                    setForm({ ...form, siteId });
                    setDetails({ ...details, assetIds: [], model: "" });
                  }}
                />
                {sites.error && (
                  <span role="alert">병원 목록을 불러오지 못했습니다.</span>
                )}
              </div>
            </>
          ) : (
            <ChoiceGroup
              legend="업무 분류"
              value={details.personalKind === "repair" ? "repair" : "etc"}
              onChange={(personalKind) =>
                setDetails({ ...details, personalKind })
              }
              options={generalTypes}
            />
          )}
          <div className="work-form-row">
            <label>
              작업일 * {weekdayLabel(form.workDate)}
              <input
                className="work-input"
                type="date"
                required
                value={form.workDate}
                onChange={(e) => setForm({ ...form, workDate: e.target.value })}
              />
            </label>
            {(!field || type !== "CALL") && (
              <label>
                담당자
                <input
                  className="work-input"
                  maxLength={100}
                  value={details.engineer || session?.name || ""}
                  onChange={(e) =>
                    setDetails({ ...details, engineer: e.target.value })
                  }
                />
              </label>
            )}
          </div>
          {field && type !== "CALL" && (
            <HospitalEquipmentSelection siteId={form.siteId} value={details.assetIds} model={details.model}
              onChange={(assetIds, model) => setDetails({ ...details, assetIds, model, magneticFieldTesla: magneticFieldFromModel(model) || details.magneticFieldTesla })} />
          )}
          {field && (
            <AssetSelection
              siteId={form.siteId}
              value={details.assetIds}
              onChange={(assetIds) => setDetails({ ...details, assetIds })}
            />
          )}
          <AnimatedDetails
            className="work-schedule-link"
            onToggle={event=>setSchedulePickerOpen(event.currentTarget.open)}
            key={details.scheduleId ? "linked" : "unlinked"}
            open={details.scheduleId ? true : undefined}
          >
            <summary>
              {details.scheduleId ? "연결된 일정" : "예정된 일정과 연결 (선택)"}
            </summary>
            <p className="work-hint">
              일정을 연결해 저장하면 일정 목록에서 빠지고 업무기록으로 남습니다.
            </p>
            <label>
              연결할 일정
              <Select
                className="work-input"
                value={details.scheduleId || ""}
                onChange={(e) =>
                  setDetails({
                    ...details,
                    scheduleId: e.target.value ? Number(e.target.value) : null,
                  })
                }
              >
                <option value="">일정 없이 작성</option>
                {(schedules.data || [])
                  .filter(s=>!isLeaveSchedule(s))
                  .filter(
                    (s) =>
                      s.siteId ===
                        (form.kind === "FIELD" ? form.siteId : null) ||
                      s.id === details.scheduleId,
                  )
                  .map((s) => (
                    <option
                      key={s.id}
                      value={s.id}
                    >
                      {withWeekday(s.startAt.slice(0, 10))} · {s.siteName || s.title} ·{" "}
                      {s.title}
                    </option>
                  ))}
                {details.scheduleId &&
                  !schedules.data?.some((s) => s.id === details.scheduleId) && (
                    <option value={details.scheduleId}>
                      업무기록으로 전환된 일정
                    </option>
                  )}
              </Select>
            </label>
          </AnimatedDetails>
          <label>
            제목
            <input
              className="work-input"
              maxLength={200}
              value={form.title}
              onChange={(e) => setForm({ ...form, title: e.target.value })}
              placeholder={
                field
                  ? type === "COLDHEAD"
                    ? `Cold Head ${details.coldheadPosition}`
                    : serviceLabels[type]
                  : "어떤 업무를 진행했나요?"
              }
            />
          </label>
          {field &&
            ["REPAIR", "COLDHEAD", "ACR", "ETC", "INSTALL"].includes(type) && (
              <label className="work-check">
                <input
                  type="checkbox"
                  checked={details.countsAsPm}
                  onChange={(e) =>
                    setDetails({ ...details, countsAsPm: e.target.checked })
                  }
                />
                이 방문을 PM 정기점검 주기에도 포함
              </label>
            )}
          {field && (
            <ServiceFields
              type={type}
              details={details}
              onChange={setDetails}
            />
          )}
          <label>
            {field
              ? type === "CALL"
                ? "콜 내용"
                : type === "PM"
                  ? "점검 내용 / 특이사항"
                  : "조치 내용 / 특이사항"
              : "업무 내용"}
            <AutoTextarea
              className="work-input"
              rows={6}
              required={!field || !["PM", "ACR"].includes(type)}
              maxLength={100000}
              value={form.body}
              onChange={(e) => setForm({ ...form, body: e.target.value })}
              placeholder={
                type === "CALL" && field
                  ? "문의 내용과 안내 사항을 기록하세요."
                  : "작업 내용, 결과와 특이사항을 기록하세요."
              }
            />
          </label>
          {(!field || type !== "CALL") && (
            <ChoiceGroup
              legend="진행 상태"
              value={form.status}
              onChange={(status) => setForm({ ...form, status })}
              options={Object.entries(statusLabels)}
            />
          )}
          {form.status !== "COMPLETED" && (
            <label>
              후속 조치 / 재방문 계획
              <AutoTextarea
                className="work-input"
                value={details.followUp}
                onChange={(e) =>
                  setDetails({ ...details, followUp: e.target.value })
                }
              />
            </label>
          )}
          <PhotoAttachments
            restoredIds={restoredPhotos}
            attachmentApi={attachmentApi}
            key={id || "new"}
            recordId={id ? Number(id) : undefined}
            onChange={setPhotoIds}
            onBusy={setPhotoBusy}
          />
          <label>
            방문 전 확인사항
            <AutoTextarea
              className="work-input"
              maxLength={10000}
              rows={3}
              value={details.prepItems}
              onChange={(e) =>
                setDetails({ ...details, prepItems: e.target.value })
              }
              placeholder="부품 챙기기, 병원에 연락하기 등 방문 전에 확인할 일을 한 줄에 하나씩 입력하세요."
            />
            <small className="work-hint">
              업무 현황의 ‘방문 전 확인사항’에 표시됩니다.
            </small>
          </label>
          <div className="work-form-actions">
            <Link
              className="work-secondary"
              href="/work"
            >
              취소
            </Link>
            <button
              className="action-save work-primary"
              disabled={saving || photoBusy || !!draft.pending}
            >
              {saving
                ? <CircleLoader size="xs" inline />
                : photoBusy
                  ? <CircleLoader size="xs" inline />
                  : id
                    ? "변경 저장"
                    : "업무기록 저장"}
            </button>
          </div>
        </form>
      ) : (
        record && <><ReadRecord record={record} overview={!!overlay && !!id} />
          <div className="work-form-actions detail-bottom-actions">
            <button type="button" className="work-secondary" onClick={() => setHistoryOpen(true)}>변경 이력</button>
            {canEdit && <button type="button" className="work-primary" disabled={saving} onClick={() => { draft.resume(); setEditing(true); }}>수정</button>}
            {canEdit && !record.assetChange && <button type="button" className="action-danger" disabled={saving} onClick={() => void remove()}>삭제</button>}
          </div></>
      )}
    </main>
  );
}
export function RecordMeta({ record: r }: { record: WorkRecord }) {
  return (
        <span className="work-record-detail-heading-meta">
          <span className={`work-badge service-${r.serviceType?.toLowerCase() || "general"}`}>
            {r.kind === "GENERAL" ? "일반 업무" : serviceLabels[r.serviceType || ""]}
          </span>
          <span className={r.status === "COMPLETED" ? "work-status done" : "work-status"}>{statusLabels[r.status]}</span>
        </span>
  );
}

export function ReadRecord({ record: r, overview = false }: { record: WorkRecord; overview?: boolean }) {
  const d = parseDetails(r.detailsJson);
  const hospitalName = r.siteName?.trim() || "병원 상세";
  const normalize = (text: string) => text.replace(/\s+/g, " ").trim();
  const showBody =
    !!r.body.trim() &&
    ![d.symptom, d.parts, d.followUp].some(
      (text) => !!text.trim() && normalize(text) === normalize(r.body),
    );
  return (
    <article className="work-panel work-form">
      <header className="work-record-detail-heading">
        <h2>{r.title}</h2>
        <div className="work-record-detail-heading-meta">
          {!overview && <RecordMeta record={r} />}
          {r.siteId && (
            <Link href={`/sites/${Number(r.siteId) || r.siteId}`} className="work-record-hospital-link" title={hospitalName}>
              <span>{hospitalName}</span>
              <span aria-hidden="true">→</span>
            </Link>
          )}
        </div>

      </header>
      <dl className="work-details">
        {[
          ["장비", d.model],
          ["담당자", d.engineer],
          ["증상 / 요청", d.symptom],
          ["교체 부품", d.parts],
          ["헬륨 레벨", d.heLevel ? d.heLevel + "%" : ""],
          [
            "Cold Head",
            r.serviceType === "COLDHEAD"
              ? `${d.coldheadPosition} · ${d.coldheadSerial} · 입고 ${withWeekday(d.coldheadInDate)}`
              : "",
          ],
          ["후속 조치", d.followUp],
          ["방문 전 확인사항", d.prepItems],
        ]
          .filter(([, v]) => v)
          .map(([k, v]) => (
            <div key={k}>
              <dt>{k}</dt>
              <dd className="work-prewrap">{v}</dd>
            </div>
          ))}
      </dl>
      {r.scheduleId && (
        <p className="work-hint">일정에서 작성{r.scheduleDate ? ` · ${withWeekday(r.scheduleDate)}` : ""}</p>
      )}
      {showBody && <p className="work-prewrap">{r.body}</p>}
      {r.serviceType === "PM" && (
        <section>
          <h2>PM 점검표</h2>
          {d.pm.map((item) => (
            <div
              className={`work-pm-read ${item.result === "fail" ? "service-section-fail" : item.result === "cant" ? "service-section-warn" : ""}`}
              key={item.name}
            >
              <strong>{item.name}</strong>
              <span>
                {item.options.find((o) => o.v === item.result)?.l || "미입력"}
              </span>
              {item.fields.map((f) => (
                <p key={f.label}>
                  {f.label}:{" "}
                  {f.type === "check"
                    ? f.value === "Y"
                      ? "확인"
                      : "미확인"
                    : f.value || "—"}{" "}
                  {f.suffix}
                </p>
              ))}
              {item.comment && <p>{item.comment}</p>}
            </div>
          ))}
        </section>
      )}
      {r.serviceType === "ACR" && (
        <section>
          <h2>
            ACR{" "}
            {
              (
                { doc: "서류", full: "정밀", pretest: "사전 TEST" } as Record<
                  string,
                  string
                >
              )[d.acrKind]
            }
          </h2>
          <fieldset
            disabled
            className="work-readonly"
          >
            <ServiceFields
              type="ACR"
              details={d}
              onChange={() => {}}
            />
          </fieldset>
        </section>
      )}
      {r.siteId && (
        <AssetRecordSummary
          siteId={r.siteId}
          recordId={r.id}
        />
      )}
      <PhotoGallery recordId={r.id} />
    </article>
  );
}

function HistorySnapshot({ json }: { json: string }) {
  try {
    const s = JSON.parse(json),
      d = parseDetails(s.details_json);
    return (
      <div className="mt-2 space-y-3">
        <dl className="space-y-2">
          {[
            ["title", "제목"],
            ["work_date", "작업일"],
            ["status", "상태"],
            ["body", "내용"],
            ["engineer_name", "담당자"],
            ["service_type", "업무 유형"],
          ]
            .filter(([key]) => s[key])
            .map(([key, label]) => (
              <div key={key}>
                <dt className="text-text-secondary">{label}</dt>
                <dd className="break-words whitespace-pre-wrap">
                  {key === "status"
                    ? statusLabels[s[key]] || s[key]
                    : key === "service_type"
                      ? serviceLabels[s[key]] || s[key]
                      : key === "work_date" ? withWeekday(s[key]) : s[key]}
                </dd>
              </div>
            ))}
        </dl>
        <dl className="space-y-2">
          {(
            [
              [d.symptom, "증상 / 요청"],
              [d.parts, "교체 부품"],
              [d.followUp, "후속 작업"],
              [d.prepItems, "방문 전 확인사항"],
            ] as const
          )
            .filter(([value]) => !!value)
            .map(([value, label]) => (
              <div key={label}>
                <dt className="text-text-secondary">{label}</dt>
                <dd className="whitespace-pre-wrap">{value}</dd>
              </div>
            ))}
        </dl>
        {s.details_json && ["PM", "ACR"].includes(s.service_type) && (
          <fieldset
            disabled
            className="work-readonly"
          >
            <ServiceFields
              type={s.service_type}
              details={d}
              onChange={() => {}}
            />
          </fieldset>
        )}
      </div>
    );
  } catch {
    return <p>이력 내용을 표시할 수 없습니다.</p>;
  }
}
