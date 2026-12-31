"use client";
import CircleLoader from "@/components/icons/circle-loader";
import { withWeekday } from "@/lib/relative-day";
import { useQuery } from "@tanstack/react-query";
import { useAuth } from "@/components/provider/auth-provider";
import { apiFetch } from "@/lib/api";
import { serviceLabels, type WorkRecord } from "./workspace-data";

export default function InspectionSourceRecord({
  siteId,
  type,
  onOpen,
  previous,

  lastPmDate,
  before,
}: {
  before?: string;

  lastPmDate?: string;
  previous?: boolean;
  siteId: string;
  type: string;
  onOpen: (href: string) => void;
}) {
  const { session } = useAuth();
  const query = useQuery({
    queryKey: ["workspace-records", "inspection-source", session?.id, before],
    queryFn: () =>
      apiFetch<WorkRecord[]>(
        `/workspace/inspection-sources${before ? "?before=" + before : ""}`,
      ),
    staleTime: 30_000,
    enabled: !!session,
  });
  const records = query.data
    ?.filter((row) => {
      const kind = row.acrKind;
      return (
        row.siteId === siteId &&
        row.status === "COMPLETED" &&
        (type === "PM"
          ? row.serviceType === "PM" || !!row.countsAsPm
          : row.serviceType === "ACR" &&
            (type.includes("정밀")
              ? kind === "full"
              : ["doc", "full"].includes(kind || "")))
      );
    })
    .sort((a, b) => b.workDate.localeCompare(a.workDate) || b.id - a.id);
  const record = records?.[0];
  if (query.isPending)
    return <CircleLoader inline size="s" label="기준 업무 불러오는 중" />;
  if (query.error)
    return (
      <button
        type="button"
        className="inspection-source-record"
        onClick={() => void query.refetch()}
      >
        기준 업무 다시 불러오기
      </button>
    );
  const baseline =
    lastPmDate && (!before || lastPmDate < before) ? lastPmDate : "";
  if (previous && type === "PM" && baseline > (record?.workDate ?? ""))
    return (
      <span className="inspection-source-date">
        이전 점검　{withWeekday(baseline, baseline.replaceAll("-", ". "))}
      </span>
    );
  if (!record) return <p className="work-hint">연결된 완료 업무기록 없음</p>;
  const category =
    record.serviceType === "PM"
      ? "PM"
      : serviceLabels[record.serviceType || ""] || record.serviceType || "업무";
  const description = `${withWeekday(record.workDate)} · ${serviceLabels[record.serviceType || ""] || record.serviceType || "업무"} · ${record.title}`;
  if (previous)
    return (
      <button
        type="button"
        className="inspection-source-record"
        title={description}
        aria-label={`${description} 업무기록 상세 보기`}
        onClick={() => onOpen(`/work/${record.id}`)}
      >
        <span className="inspection-source-date">
          이전 점검　
          {withWeekday(record.workDate, record.workDate.replaceAll("-", ". "))}
        </span>
        <span className="inspection-source-copy">
          <RecordDocumentIcon />
          {record.title}
          {record.status !== "COMPLETED" &&
            (record.status === "REVISIT" ? " · 재방문" : " · 진행 중")}
        </span>
      </button>
    );
  return (
    <button
      type="button"
      className="inspection-source-record"
      title={description}
      aria-label={`${description} 업무기록 상세 보기`}
      onClick={() => onOpen(`/work/${record.id}`)}
    >
      <span className="inspection-source-date">
        {withWeekday(record.workDate)}
      </span>
      <span className="inspection-source-badge">{category}</span>
      <span className="inspection-source-copy">{record.title}</span>
      <span
        className="inspection-source-arrow"
        aria-hidden="true"
      >
        ›
      </span>
    </button>
  );
}

export function RecordDocumentIcon() {
  return (
    <svg
      aria-hidden="true"
      width="15"
      height="15"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.7"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8zM14 2v6h6M8 12h8M8 16h6" />
    </svg>
  );
}
