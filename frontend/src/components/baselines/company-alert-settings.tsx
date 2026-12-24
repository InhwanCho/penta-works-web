"use client";
import { useSearchTerm } from "@/hooks/use-search-term";
import { hospitalNameMatcher } from "@/lib/hospital-search";
import AnimatedDetails from "@/components/common/animated-details";

import { useState, type FormEvent, type ReactNode } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import Link from "@/components/common/app-link";
import { apiFetch, ApiError } from "@/lib/api";
import CircleLoader from "@/components/icons/circle-loader";
import ChevronDownIcon from "@/components/icons/chevron-down-icon";
import ChevronRightIcon from "@/components/icons/chevron-right-icon";

type Hospital = { enabled: boolean; intervalMinutes: number };
type Policy = {
  tolerancePercent: number; pressureWarning: number; pressureCritical: number; gradientCritical: number;
  missingWarning: number; missingCritical: number; collectionWarning: number; collectionCritical: number;
  coldChillerEnabled: boolean; hospitals: Record<string, Hospital>;
};
export type PolicyView = {
  revision: number; canEdit: boolean; policy: Policy;
  hospitals: {siteId: string; name: string; settings: Hospital; coldHeadReplacedAt: string | null; quietUntil: string | null}[];
};
const field = "mt-2 min-h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm font-bold dark:border-slate-600 dark:bg-slate-900 disabled:opacity-70";
const card = "work-panel p-3 sm:p-4";

const muted = "text-sm leading-6 text-(--work-muted)";

export function NotificationSettingsLink({compact=false}:{compact?:boolean}) {
  return (
    <Link href="/baselines?view=personal" className="alert-notification-link work-secondary">
      <svg aria-hidden="true" viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
        <circle cx="12" cy="12" r="9" />
        <path d="M12 7v5l3 2" />
      </svg>
      <span>{compact?"내 수신 시간":"내 카톡 수신 시간 설정"}</span>
      <ChevronRightIcon />
    </Link>
  );
}

function SettingsSection({ title, summary, children, open }: {
  title: string;
  summary?: ReactNode;
  children: ReactNode;
  open?: boolean;
}) {
  return (
    <AnimatedDetails open={open} className="alert-settings-section">
      <summary className="flex min-h-12 cursor-pointer list-none items-center justify-between gap-3 px-3 py-3 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-sky-600 sm:px-4 [&::-webkit-details-marker]:hidden">
        <span className="min-w-0">
          <span className="block break-words text-[.9375rem] leading-snug font-bold">{title}</span>
          {summary && <span className="criterion-summary mt-1 block text-[.8125rem] leading-relaxed text-(--work-muted) tabular-nums">{summary}</span>}
        </span>
        <ChevronDownIcon className="alert-settings-chevron size-5 shrink-0" />
      </summary>
      <div className="alert-settings-section-content space-y-3 px-3 py-3.5 sm:px-4">{children}</div>
    </AnimatedDetails>
  );
}

function AlertCriterion({ focused, inline, title, summary, description, warning, kakao, note, editor }: {
  focused?: boolean;
  inline?: boolean;
  title: string;
  summary: string;
  description?: string;
  warning?: ReactNode;
  kakao?: ReactNode;
  note?: ReactNode;
  editor?: ReactNode;
}) {
  if (focused) return <section className="hub-criterion">
    <h2>{title}</h2>
    <p>회사 공통 · 모든 담당자에게 적용됩니다.</p>
    {editor}
    <div className="hub-note">{kakao ? <>현재 발송 기준 · {kakao}</> : "카카오톡 발송 없이 화면에만 표시합니다."}</div>
    {warning && <AnimatedDetails><summary>화면 주의 기준 보기</summary>{warning}</AnimatedDetails>}
    {note}
  </section>;
  return (
    <SettingsSection title={title} summary={summary} open={inline || undefined}>
      {description && <p className={muted}>{description}</p>}
      <dl className="alert-criterion-facts">
        {warning && <div>
          <dt className="text-amber-800 dark:text-amber-300">화면 주의</dt>
          <dd>{warning}</dd>
        </div>}
        <div>
          <dt className="text-rose-800 dark:text-rose-300">카톡 기준</dt>
          <dd>{kakao || "발송 없음"}</dd>
        </div>
      </dl>
      {editor}
      {note && <div className="text-[.8125rem] leading-relaxed text-(--work-muted)">{note}</div>}
    </SettingsSection>
  );
}

function PressureNote() {
  const title = "콜드헤드 교체 후 5일간 헬륨 압력 카톡 중지";
  const body = <>
        <p className="mt-1">교체 작업일부터 압력 평균을 다시 계산합니다. 5일 동안은 압력 이상과 누락을 화면에 표시합니다. 이후에도 문제가 이어지면 카톡을 한 번 보냅니다.</p>
        <p className="mt-1">소수점 누락이 의심되는 단발성 압력값은 평균에서만 제외합니다. 제외 후 유효한 측정값이 12개 이상이면 평균을 표시합니다.</p>
  </>;
  return (
    <AnimatedDetails className="rounded-lg bg-slate-50 px-3 py-2 dark:bg-slate-800/70">
      <summary className="cursor-pointer py-1 font-bold">{title}</summary>
      {body}
    </AnimatedDetails>
  );
}

function duration(minutes: number) {
  if (!Number.isFinite(minutes)) return "—";
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  return hours ? `${hours}시간${rest ? ` ${rest}분` : ""}` : `${rest}분`;
}

export const companyAlertPolicyQuery = {
  queryKey: ["company-alert-policy"],
  queryFn: () => apiFetch<PolicyView>("/alerts/company-policy"),
  staleTime: 30_000,
};

export default function CompanyAlertSettings({ section, onDone, siteId, metricKey, siteIds, criteriaOnly=false, inline = false }: { section?:string; onDone?:()=>void; criteriaOnly?:boolean; inline?: boolean; siteId?: string; metricKey?: string; siteIds?: string[] }) {
  const client = useQueryClient();
  const query = useQuery(companyAlertPolicyQuery);
  const [editor, setEditor] = useState<{section: string; revision: number; policy: Policy} | null>(()=>section && query.data?.canEdit ? {section,revision:query.data.revision,policy:query.data.policy}:null);
  const [saving, setSaving] = useState(false);
  const {input:search,change:setSearch,term:keywordTerm} = useSearchTerm();
  const matchName = hospitalNameMatcher(keywordTerm);
  const [error, setError] = useState("");
  if (query.isPending) return <div className="p-6"><CircleLoader size="xs" /></div>;
  const view = query.data;
  if (!view) return <div role="alert" className={card}>설정을 불러오지 못했습니다.<button type="button" className="ml-3 min-h-10 underline" onClick={()=>query.refetch()}>다시 시도</button></div>;
  const p = view.policy;
  const averageKey = metricKey === "cctemp" ? "cc-in" : metricKey === "ccflow" ? "cc-out" : metricKey;

  function change(patch: Partial<Policy>) {
    setEditor(current => current && {...current, policy: {...current.policy, ...patch}});
  }

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!editor || !view?.canEdit || saving) return;
    setSaving(true);
    setError("");
    try {
      const saved = await apiFetch<PolicyView>("/alerts/company-policy", {
        method: "PATCH",
        body: JSON.stringify({revision: editor.revision, policy: editor.policy}),
      });
      client.setQueryData(["company-alert-policy"], saved);
      setEditor(null);
      onDone?.();
      await Promise.all(["alert-thresholds", "dashboard", "siteDetail", "alert-events"].map(key=>client.invalidateQueries({queryKey:[key]})));
    } catch (e) {
      setError(e instanceof Error ? e.message : "저장하지 못했습니다.");
      if (e instanceof ApiError && e.status === 409) { await query.refetch(); setEditor(null); }
    } finally {
      setSaving(false);
    }
  }

  function sectionEditor(section: string, fields: (policy: Policy) => ReactNode) {
    if (inline || !view?.canEdit) return null;
    if (editor?.section !== section) return (
      <button type="button" disabled={saving} onClick={() => {
        setError("");
        setEditor({section, revision: view.revision, policy: view.policy});
      }} className="work-secondary inline-flex disabled:opacity-50">
        설정 변경
      </button>
    );
    return (
      <form onSubmit={save} className="alert-policy-editor space-y-3">
        <fieldset disabled={saving} className="grid min-w-0 items-end gap-3 sm:grid-cols-2">
          {fields(editor.policy)}
        </fieldset>
        {error && <p role="alert" className="text-sm font-semibold text-rose-800 dark:text-rose-300">{error}</p>}
        <div className="flex flex-wrap justify-end gap-2">
          <button type="button" disabled={saving} onClick={() => onDone ? onDone() : setEditor(null)} className="action-cancel disabled:opacity-50">취소</button>
          <button type="submit" disabled={saving} className="action-save disabled:opacity-50">{saving ? "저장 중…" : "저장"}</button>
        </div>
      </form>
    );
  }

  const number = (policy: Policy, label: string, key: keyof Omit<Policy, "hospitals" | "coldChillerEnabled">, unit: string, min: number, max: number, step = 1) =>
    <label className="block min-w-0 text-sm font-semibold">{label} ({unit})<input type="number" required min={min} max={max} step={step} className={field} value={Number.isNaN(policy[key]) ? "" : policy[key]} onChange={e=>change({[key]:e.target.valueAsNumber})}/></label>;

  const hospitals = view.hospitals.filter(h => (!siteId || h.siteId === siteId) &&
    (!siteIds || siteIds.includes(h.siteId)) && (matchName(h.name) || editor?.section === `hospital:${h.siteId}`));
  const selectedHospital = siteId ? view.hospitals.find(hospital => hospital.siteId === siteId)?.name : undefined;
  return <div className={`alert-policy space-y-3 text-sm leading-relaxed ${inline ? "inline-policy" : ""}`}>
    {process.env.NEXT_PUBLIC_DEPLOY_ENV === "development" && <p className="rounded-lg bg-slate-100 p-4 font-bold text-slate-700 dark:bg-slate-800 dark:text-slate-200">개발용 화면 · 실제 카톡은 발송되지 않습니다.</p>}
    {!inline && !section && <section className={`${card} flex flex-wrap items-center justify-between gap-3`}>
      <div className="min-w-0">
        <h2 className="text-base font-bold">{metricKey ? "선택 항목 알림 기준" : "우리 회사 알림 기준"}</h2>
        {selectedHospital && <p className="mt-1 font-semibold [overflow-wrap:anywhere]">{selectedHospital}</p>}
        <p className="mt-0.5 text-[.8125rem] text-(--work-muted)">회사 공통 · 관리자만 변경</p>
      </div>
      {(siteId || siteIds) && <NotificationSettingsLink />}
    </section>}
    <div className="work-panel divide-y divide-(--work-line)">
    {(!section || section==="pressure") && (!metricKey || metricKey === "hepres") && <AlertCriterion focused={!!section && view.canEdit} inline={inline || !!section}
      title="헬륨 압력"
      summary={`카톡 · ${p.pressureCritical} psi 초과 2회`}
      description={inline ? undefined : "7일 평균 · 고정 압력 기준"}
      warning={<ul className="list-disc space-y-1 pl-5">
        <li><strong>{p.pressureWarning}~{p.pressureCritical} psi</strong> 범위</li>
        <li>7일 평균보다 <strong>{p.tolerancePercent}% 넘게</strong> 높거나 낮음</li>
        <li>7일 평균을 웃도는 <strong>10건</strong>이 연속으로 매번 상승</li>
        <li>{p.pressureCritical} psi를 처음 초과</li>
      </ul>}
      kakao={<><strong>{p.pressureCritical} psi 초과</strong>가 <strong>2회 연속</strong></>}
      note={<PressureNote />}
      editor={sectionEditor("pressure", policy => <>
        {number(policy, "화면 주의 시작 압력", "pressureWarning", "psi", 0.01, 100, 0.01)}
        {number(policy, "알림 발송 상한", "pressureCritical", "psi", 0.01, 100, 0.01)}
      </>)}
    />}
    {(!section || section==="missing") && (!metricKey || (inline ? metricKey === "missing" : metricKey === "hepres")) && <AlertCriterion focused={!!section && view.canEdit} inline={inline || !!section}
      title="헬륨 압력 측정 누락"
      summary={`카톡 · ${p.missingCritical}회 연속 누락부터`}
      description={inline ? undefined : "압력값만 누락된 경우"}
      warning={<><strong>{p.missingWarning}~{p.missingCritical - 1}회</strong> 연속 누락</>}
      kakao={<><strong>{p.missingCritical}회</strong> 연속 누락부터</>}
      note="유효한 압력값이 들어오면 화면의 누락 횟수는 0으로 돌아갑니다."
      editor={sectionEditor("missing", policy => <>
        {number(policy, "화면 주의 시작 횟수", "missingWarning", "회", 1, 287)}
        {number(policy, "카톡을 보낼 연속 누락", "missingCritical", "회", 2, 288)}
      </>)}
    />}
    {(!section || section==="average") && (!averageKey || ["heleve", "gctemp", "cc-in", "cc-out", "actemp", "achumi"].includes(averageKey)) && <AlertCriterion focused={!!section && view.canEdit} inline={inline || !!section}
      title={averageKey ? ({heleve:"헬륨 잔량",gctemp:"그래디언트칠러", "cc-in":"실드쿨러 IN","cc-out":"실드쿨러 OUT",actemp:"항온항습 온도",achumi:"항온항습 습도"}[averageKey] ?? "평균 비교") : "온도·습도·헬륨 잔량"}
      description="24시간 평균 기준"
      summary={averageKey === "heleve" ? `화면 주의 · 평균 대비 ±${p.tolerancePercent}% 초과` :
        averageKey ? `화면 주의 · 평균보다 ${p.tolerancePercent}% 초과 상승` : "온도·습도는 상한만, 헬륨 잔량은 상·하한 적용"}
      warning={<ul className="list-disc space-y-1 pl-5">
        {averageKey !== "heleve" && <li>온도·습도는 24시간 평균보다 <strong>{p.tolerancePercent}% 넘게 높을 때만</strong> 주의</li>}
        {(!averageKey || averageKey === "heleve") && <li>헬륨 잔량은 24시간 평균보다 <strong>{p.tolerancePercent}% 넘게</strong> 높거나 낮을 때 주의</li>}
      </ul>}
      note="헬륨 압력의 7일 평균에도 같은 비율을 적용합니다. 미측정 값은 평균에서 제외합니다."
      editor={sectionEditor("average", policy => number(policy, "평균에서 벗어나는 비율", "tolerancePercent", "%", 0.1, 100, 0.1))}
    />}
    {(!section || section==="gradient") && (!metricKey || metricKey === "gctemp") && <AlertCriterion focused={!!section && view.canEdit} inline={inline || !!section}
      title="그래디언트칠러 고온"
      summary={`카톡 · ${p.gradientCritical}°C 초과 2회`}
      warning={<><strong>{p.gradientCritical}°C</strong>를 처음 초과</>}
      kakao={<><strong>{p.gradientCritical}°C 초과</strong>가 <strong>2회 연속</strong></>}
      editor={sectionEditor("gradient", policy => number(policy, "카톡을 보내는 초과 온도", "gradientCritical", "°C", 0.1, 100, 0.1))}
    />}
    {(!section || section==="chiller") && (!metricKey || ["cc-in", "cc-out"].includes(averageKey ?? "")) && <AlertCriterion focused={!!section && view.canEdit} inline={inline || !!section}
      title="콜드칠러 정지 의심"
      summary={p.coldChillerEnabled ? "카톡 · 온도 차이 0.1°C 이하" : "알림 꺼짐"}
      description={p.coldChillerEnabled ? "알림 켜짐 · 공냉식 병원은 제외됩니다." : "알림 꺼짐"}
      kakao={p.coldChillerEnabled ? <>IN·OUT 온도 차이가 <strong>0.1°C 이하</strong></> : "알림 꺼짐"}
      editor={sectionEditor("chiller", policy => <label className="flex min-h-11 items-center gap-3 font-semibold">
        <input type="checkbox" className="size-5" checked={policy.coldChillerEnabled} onChange={e=>change({coldChillerEnabled:e.target.checked})}/>
        정지 의심 알림 사용
      </label>)}
    />}
    {(!section || section==="collection") && (!metricKey || metricKey === "__data__") && <AlertCriterion focused={!!section && view.canEdit} inline={inline || !!section}
      title="병원 전체 데이터 수집 지연"
      summary={`카톡 · 수집 주기의 ${p.collectionCritical}배 지연`}
      description="마지막 데이터가 들어온 시점부터 계산합니다. 병원별 수집 주기는 병원별 감시 설정에서 확인할 수 있습니다."
      warning={<>수집 주기의 <strong>{p.collectionWarning}배</strong> 동안 미수신</>}
      kakao={<>수집 주기의 <strong>{p.collectionCritical}배</strong> 동안 미수신</>}
      note="수집 이력이 있는 병원에 운영시간을 기준으로 적용합니다. 전체 수집이 중단된 동안에는 측정항목 누락 카톡을 함께 보내지 않습니다."
      editor={sectionEditor("collection", policy => <>
        {number(policy, "화면 주의 시작 지연", "collectionWarning", "수집 주기의 배수", 1, 23)}
        {number(policy, "카톡을 보낼 지연", "collectionCritical", "수집 주기의 배수", 2, 24)}
      </>)}
    />}
    </div>
    {!criteriaOnly && <section className="hospital-policy-list">
        {!siteId && <h2 className="font-semibold">병원별 알림 설정</h2>}
        {!siteId && <label className="block max-w-sm font-semibold">병원 찾기
          <input type="search" value={search} onChange={e=>setSearch(e.target.value)} placeholder="병원 이름 입력" className={field}/>
        </label>}
        <div className="divide-y divide-(--work-line)">
          {hospitals.map(h => {
            const config = p.hospitals[h.siteId] ?? h.settings;
            return (
              <SettingsSection
                key={h.siteId}
                title={inline ? "병원 수집 설정" : h.name}
                summary={<>알림 {config.enabled ? "켜짐" : <strong className="font-bold">꺼짐</strong>} · {duration(config.intervalMinutes)} 주기</>}
                open={siteId && (!metricKey || (inline && metricKey === "__data__")) ? true : undefined}
              >
                {config.enabled && <dl className="alert-criterion-facts">
                  <div><dt className="text-amber-800 dark:text-amber-300">화면 주의</dt><dd className="font-semibold">{duration(config.intervalMinutes * p.collectionWarning)} 지연</dd></div>
                  <div><dt className="text-rose-800 dark:text-rose-300">카톡 발송</dt><dd className="font-semibold">{duration(config.intervalMinutes * p.collectionCritical)} 지연</dd></div>
                </dl>}
                {sectionEditor(`hospital:${h.siteId}`, policy => {
                  const value = policy.hospitals[h.siteId] ?? config;
                  const update = (patch: Partial<Hospital>) => change({hospitals: {...policy.hospitals, [h.siteId]: {...value, ...patch}}});
                  return <>
                    <label className="flex min-h-11 items-center gap-2 font-semibold">
                      <input type="checkbox" className="size-5" checked={value.enabled} onChange={e=>update({enabled:e.target.checked})}/>
                      알림 사용
                    </label>
                    <label className="block font-semibold">수집 주기 (분)
                      <input type="number" required min={5} max={1440} step={1} value={Number.isNaN(value.intervalMinutes) ? "" : value.intervalMinutes} onChange={e=>update({intervalMinutes:e.target.valueAsNumber})} className={field}/>
                    </label>
                  </>;
                })}
                {h.coldHeadReplacedAt && <p className={muted}>콜드헤드 교체 {h.coldHeadReplacedAt}{h.quietUntil && <> · 압력 카톡 중지 {h.quietUntil} 00시까지</>}</p>}
              </SettingsSection>
            );
          })}
          {hospitals.length === 0 && <p className="p-3 text-text-secondary">해당 병원이 없습니다.</p>}
        </div>
    </section>}
  </div>;
}
