"use client";
import AnimatedDetails from "@/components/common/animated-details";

import Select from "@/components/common/select";
import CircleLoader from "@/components/icons/circle-loader";
import PageLoader from "@/components/common/page-loader";

import HelpButton from "@/components/common/context-help";
import {useEffect,useState} from "react";
import {useQuery,useQueryClient} from "@tanstack/react-query";
import Link from "@/components/common/app-link";
import {apiFetch,type SiteAlertSettings} from "@/lib/api";
import {useAuth} from "@/components/provider/auth-provider";
import {WEEKDAYS,useOperatingHours,nextMonitoringLabel,type OperatingHours,type HoursWindow} from "@/lib/site-operating-hours";
import SiteCoolingControl from "./site-cooling-control";

const preset=():HoursWindow=>({closed:false,allDay:false,start:'09:00',end:'18:00'});
function WindowFields({label,value,onChange,disabled}:{label:string;value:HoursWindow;onChange:(value:HoursWindow)=>void;disabled:boolean}){
 return (
  <fieldset disabled={disabled} className="grid min-w-0 gap-2 border-b border-slate-100 py-3 dark:border-white/10 sm:grid-cols-[7rem_minmax(0,1fr)] sm:items-center">
   <legend className="float-left w-full text-sm font-bold sm:w-28">{label}</legend>
   <div className="operating-window min-w-0">
    <Select aria-label={`${label} 운영 방식`} value={value.closed?'CLOSED':value.allDay?'ALL_DAY':'HOURS'} onChange={e=>onChange({...value,closed:e.target.value==='CLOSED',allDay:e.target.value==='ALL_DAY',start:value.start||'09:00',end:value.end||'18:00'})} className="min-h-11 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm dark:border-white/15 dark:bg-background-dark-card">
     <option value="HOURS">시간 지정</option>
     <option value="ALL_DAY">24시간 운영</option>
     <option value="CLOSED">운영 안 함</option>
    </Select>
    {!value.closed&&!value.allDay&&(
     <div className="operating-window-times mt-2 grid grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-center gap-2 text-sm">
      <span className="operating-time-label" aria-hidden="true">시작</span>
      <input aria-label={`${label} 시작`} required type="time" value={value.start?.slice(0,5)||''} onInput={e=>onChange({...value,start:e.currentTarget.value})} onChange={e=>onChange({...value,start:e.target.value})} className="min-h-11 min-w-0 w-full rounded-lg border border-slate-200 bg-transparent px-2 text-sm dark:border-white/15"/>
      <span className="operating-time-separator" aria-hidden="true">~</span>
      <span className="operating-time-label" aria-hidden="true">종료</span>
      <input aria-label={`${label} 종료`} required type="time" value={value.end?.slice(0,5)||''} onInput={e=>onChange({...value,end:e.currentTarget.value})} onChange={e=>onChange({...value,end:e.target.value})} className="min-h-11 min-w-0 w-full rounded-lg border border-slate-200 bg-transparent px-2 text-sm dark:border-white/15"/>
     </div>
    )}
   </div>
  </fieldset>
 );
}
export default function HospitalSettingsPage({siteId}:{siteId:string}){
 const {session}=useAuth();const hours=useOperatingHours(),client=useQueryClient();
 const sites=useQuery({queryKey:['alert-thresholds'],queryFn:()=>apiFetch<SiteAlertSettings[]>('/alerts/thresholds'),staleTime:60_000});
 const calendar=useQuery({queryKey:['public-holiday-calendar'],queryFn:()=>apiFetch<{dates:Record<string,string>;throughYear:number}>('/alerts/operating-hours/calendar'),staleTime:3_600_000});
 const [draft,setDraft]=useState<OperatingHours|null>(null),[saving,setSaving]=useState(false),[error,setError]=useState(''),[saved,setSaved]=useState(false),[date,setDate]=useState('');
 const entry=hours.data?.[siteId];const canEdit=['PLATFORM_ADMIN','SUPER_ADMIN','ADMIN'].includes(session?.role||'');
 useEffect(()=>{if(entry&&!draft)setDraft(structuredClone(entry.settings));},[entry,draft]);
 const name=sites.data?.find(s=>s.siteid===siteId)?.name||siteId;
 async function save(e:React.FormEvent){e.preventDefault();if(!draft)return;setSaving(true);setError('');setSaved(false);
  try{await apiFetch(`/alerts/operating-hours/${encodeURIComponent(siteId)}`,{method:'PATCH',body:JSON.stringify(draft)});await Promise.all([client.invalidateQueries({queryKey:['site-operating-hours']}),client.invalidateQueries({queryKey:['dashboard']}),client.invalidateQueries({queryKey:['alert-events']})]);setSaved(true);}
  catch(e){setError(e instanceof Error?e.message:'저장하지 못했습니다.');}finally{setSaving(false);}
 }
 const button='min-h-11 rounded-lg border border-slate-200 px-3 text-sm font-bold dark:border-white/15';
 if (hours.isPending) return <PageLoader as="main" />;
 return <main className="mx-auto w-full max-w-3xl px-3 py-4 sm:px-6"><Link href="/baselines?view=sites" className="work-back inline-flex min-h-11 items-center font-bold text-sky-700 dark:text-sky-300">← 병원 운영시간·표시 목록</Link><h1 className="mt-3 text-xl font-extrabold">{name} · 병원 공통 설정</h1><p className="mt-2 text-sm text-text-secondary">모든 담당자에게 적용 · 한국 시간 기준</p>
 {!draft?<p role={hours.isError?'alert':'status'} className="mt-5">{hours.isError?'운영 시간을 불러오지 못했습니다.':hours.isSuccess?'접근 가능한 병원이 아닙니다.':<CircleLoader size="xs" />}{hours.isError&&<button onClick={()=>hours.refetch()} className={button}>다시 시도</button>}</p>:<form onChange={()=>setSaved(false)} onSubmit={save} className="mt-5 rounded-xl border border-slate-200 bg-white p-4 dark:border-white/15 dark:bg-background-dark-card">
 <div className="flex items-center justify-between gap-2"><h2 className="text-lg font-bold">운영 시간 · 알림 감시</h2><HelpButton title="운영시간과 알림" message="운영시간 밖에는 새 알림과 카카오톡·문자 발송을 중지합니다. 다시 운영하면 유예 시간 후 새 데이터로 감시합니다. 개인 수신 시간 설정도 함께 적용됩니다."/></div><p className="mt-2 hidden text-sm leading-6 text-text-secondary lg:block">운영시간 밖에는 새 알림과 카카오톡·문자 발송을 중지합니다. 다시 운영하면 유예 시간 후 새 데이터로 감시합니다. 개인 수신 시간 설정도 함께 적용됩니다.</p>
 <fieldset disabled={!canEdit||saving} className="my-4 flex flex-wrap gap-x-5 gap-y-2">{[{value:false,label:'24시간 감시'},{value:true,label:'운영 시간에만 감시'}].map(v=><label key={v.label} className="flex min-h-11 items-center gap-2 text-sm font-bold"><input type="radio" name="schedule-mode" checked={draft.enabled===v.value} onChange={()=>{setSaved(false);setDraft({...draft,enabled:v.value});}} className="h-4 w-4 accent-sky-700"/>{v.label}</label>)}</fieldset>
 {draft.enabled&&<><div className="border-t border-slate-100 dark:border-white/10"><div className="flex flex-wrap items-center justify-between gap-2 py-3"><h3 className="font-bold">요일별 운영 시간</h3><button type="button" disabled={!canEdit||saving} onClick={()=>setDraft({...draft,days:Object.fromEntries(WEEKDAYS.map(([key])=>[key,{...draft.days.MONDAY}]))})} className={`work-secondary ${button}`}>월요일 시간을 모든 요일에 적용</button></div>{WEEKDAYS.map(([key,label])=><WindowFields key={key} label={label} value={draft.days[key]} disabled={!canEdit||saving} onChange={v=>{setSaved(false);setDraft({...draft,days:{...draft.days,[key]:v}});}}/>)}</div>
 <section className="mt-5"><h3 className="font-bold">공휴일</h3><label className="mt-2 block text-sm">공휴일 운영 방식<Select disabled={!canEdit||saving} value={draft.holidayMode} onChange={e=>setDraft({...draft,holidayMode:e.target.value as OperatingHours['holidayMode']})} className="mt-2 min-h-11 w-full rounded-lg border border-slate-200 bg-transparent px-3 dark:border-white/15"><option value="WEEKDAY">해당 요일 시간대로 운영</option><option value="CUSTOM">공휴일은 별도 시간으로 운영</option><option value="CLOSED">공휴일은 운영 안 함</option></Select></label>{draft.holidayMode==='CUSTOM'&&<WindowFields label="공휴일 시간" value={draft.holidayWindow} disabled={!canEdit||saving} onChange={v=>setDraft({...draft,holidayWindow:v})}/>}<p className="mt-2 text-xs leading-5 text-text-secondary">대한민국 공휴일 캘린더 기준 · 대체공휴일 포함. 병원 사정이 다르면 날짜별 예외를 지정하세요.{calendar.isError?' 공휴일 목록을 불러오지 못했습니다.':calendar.data?` 현재 ${calendar.data.throughYear}년까지 반영되어 있습니다.`:''}</p>
 <AnimatedDetails className="mt-2"><summary className="min-h-11 cursor-pointer py-3 text-sm font-bold">올해 공휴일 확인</summary><ul className="max-h-52 overflow-y-auto text-sm leading-7">{Object.entries(calendar.data?.dates||{}).filter(([d])=>d.startsWith(String(new Date().getFullYear()))).sort().map(([d,n])=><li key={d}>{d} · {n}</li>)}</ul></AnimatedDetails></section>
 <section className="mt-5 border-t border-slate-100 pt-4 dark:border-white/10"><h3 className="font-bold">날짜별 예외</h3><p className="mt-1 text-sm text-text-secondary">임시 휴무·단축 운영은 요일과 공휴일보다 우선합니다.</p><div className="mt-3 flex min-w-0 flex-wrap gap-2"><input aria-label="예외 날짜" disabled={!canEdit||saving} type="date" value={date} onInput={e=>setDate(e.currentTarget.value)} onChange={e=>setDate(e.target.value)} className="min-h-11 min-w-0 max-w-full flex-[1_1_10rem] rounded-lg border border-slate-200 bg-transparent px-2 dark:border-white/15"/><button type="button" disabled={!canEdit||saving||!date||Object.keys(draft.exceptions).length>=100} className={`work-secondary ${button}`} onClick={()=>{setDraft({...draft,exceptions:{...draft.exceptions,[date]:{...preset(),closed:true}}});setDate('');}}>날짜 추가</button></div>{Object.entries(draft.exceptions).sort().map(([d,w])=><div key={d} className="mt-2"><WindowFields label={d} value={w} disabled={!canEdit||saving} onChange={v=>setDraft({...draft,exceptions:{...draft.exceptions,[d]:v}})}/><button type="button" disabled={!canEdit||saving} className={`${button} mt-2`} onClick={()=>{const exceptions={...draft.exceptions};delete exceptions[d];setDraft({...draft,exceptions});}}>예외 삭제</button></div>)}</section>
 <label className="mt-5 block text-sm font-bold">운영 시작 후 감시 유예(분)<input type="number" min={0} max={120} required disabled={!canEdit||saving} value={draft.graceMinutes} onChange={e=>setDraft({...draft,graceMinutes:Number(e.target.value)})} className="mt-2 min-h-11 w-full rounded-lg border border-slate-200 bg-transparent px-3 dark:border-white/15"/></label><p className="mt-2 text-sm leading-6 text-text-secondary">예: 09:00 시작·10분 유예 → 09:10부터 감시합니다. 수집 중단은 이후 설정한 연속 누락 기준도 충족해야 알립니다.</p></>}
 {entry?.status.enabled&&<p className="mt-4 text-sm font-semibold">현재 {entry.status.label}{entry.status.nextMonitoringAt?` · 다음 감시 ${nextMonitoringLabel(entry.status.nextMonitoringAt)}`:''}</p>}
 {error&&<p role="alert" className="mt-4 text-sm text-red-700">{error}</p>}{saved&&<p role="status" className="mt-4 text-sm text-emerald-700">저장했습니다. 모든 담당자에게 공통 적용됩니다.</p>}
 <button type="submit" disabled={!canEdit||saving} className="action-save mt-5 min-h-12 w-full rounded-lg bg-sky-700 px-4 font-bold text-white disabled:opacity-50">{saving?<CircleLoader size="xs" inline />:'병원 공통 설정 저장'}</button></form>}
 <section className="mt-5 rounded-xl border border-slate-200 bg-white p-4 dark:border-white/15 dark:bg-background-dark-card"><h2 className="mb-3 font-bold">냉각 방식</h2><SiteCoolingControl siteId={siteId} name={name}/>{session?.role!=='PLATFORM_ADMIN'&&<p className="text-sm text-text-secondary">냉각 방식은 플랫폼 관리자가 변경합니다.</p>}</section>
 <Link href={`/alert-settings/${encodeURIComponent(siteId)}?return=/baselines?view=thresholds`} className="mt-4 inline-flex min-h-11 items-center text-sm font-bold text-sky-700 dark:text-sky-300">회사 공통 수치·누락 기준 보기 →</Link>
 </main>;
}
