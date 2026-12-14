"use client";

import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import ChevronDownIcon from "@/components/icons/chevron-down-icon";
import { apiFetch } from "@/lib/api";

type Snapshot = {
  site: string | null;
  title: string;
  body: string | null;
  start: string | null;
  end: string | null;
  deleted: boolean;
};

type Change = {
  id: number;
  sourceKey: string;
  hospitalName: string | null;
  operation: "CREATE" | "UPDATE" | "DELETE" | "RESTORE" | "RECREATE";
  origin: "WEB" | "GOOGLE" | "RESTORE";
  actor: string | null;
  createdAt: string;
  previous: Snapshot;
  current: Snapshot;
};

const endpoint = "/integrations/google-calendar/history";
const actions = {
  CREATE: "등록",
  UPDATE: "변경",
  DELETE: "삭제",
  RESTORE: "복구",
  RECREATE: "자동 기한 유지",
};
const kinds: Record<string, string> = {
  pm: "PM",
  acr_full: "ACR 정밀",
  acr_doc: "ACR 서류",
};

const seoulTime = new Intl.DateTimeFormat("sv-SE", {
  timeZone: "Asia/Seoul",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
});

function describe(value: Snapshot, due: boolean) {
  if (value.deleted) return "삭제됨";
  if (due) return value.start || "지정일 없음 (자동 계산)";
  return [
    value.title,
    [value.start, value.end].filter(Boolean).join(" ~ ").replaceAll(".0", ""),
    value.body,
  ]
    .filter(Boolean)
    .join("\n");
}

export default function CalendarHistory({ userId }: { userId: number }) {
  const [open, setOpen] = useState(false);
  const [pages, setPages] = useState([0]);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const cache = useQueryClient();
  const cursor = pages[pages.length - 1];
  const query = useQuery({
    queryKey: ["calendar-history", userId, cursor],
    queryFn: () => apiFetch<Change[]>(endpoint + "?before=" + cursor),
    enabled: open,
  });

  const nextCursor = query.data?.[19]?.id;

  async function restore(change: Change) {
    if (
      !window.confirm(
        "이 변경 직전의 날짜·제목·내용과 삭제 상태를 복구할까요? 복구 내역도 기록됩니다.",
      )
    )
      return;
    setBusy(true);
    setMessage("");
    try {
      await apiFetch(endpoint + "/" + change.id + "/restore", {
        method: "POST",
      });
      setPages([0]);
      await cache.invalidateQueries();
      setMessage("복구했습니다. 연결된 캘린더에도 자동 반영됩니다.");
    } catch (error) {
      setMessage(
        error instanceof Error ? error.message : "복구하지 못했습니다.",
      );
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="work-panel settings-section">
      <button
        type="button"
        className="settings-link"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
      >
        <strong>캘린더 변경 이력·복구</strong>
        <ChevronDownIcon className={open ? "rotate-180" : ""} />
      </button>
      {open && (
        <div className="space-y-3 border-t border-[var(--work-line)] px-[var(--settings-pad,16px)] py-4 text-sm leading-relaxed">
          <p className="text-[0.8125rem] break-keep text-[var(--work-muted)]">
            회사 전체의 변경 이력입니다. 항목을 펼쳐 일정·업무기록의 제목, 내용,
            날짜, 삭제 상태와 점검기한의 지정일을 복구할 수 있습니다.
          </p>
          {message && <p role="status">{message}</p>}
          {query.isPending ? (
            <p>조회 중…</p>
          ) : query.isError ? (
            <button onClick={() => query.refetch()}>
              조회 실패 · 다시 시도
            </button>
          ) : !query.data.length ? (
            <p>변경 이력이 없습니다.</p>
          ) : (
            query.data.map((change) => {
              const [kind, , type] = change.sourceKey.split(":");
              const due = kind === "due";
              const label = due
                ? kinds[type] + " 점검기한"
                : kind === "record"
                  ? "업무기록"
                  : "일정";
              return (
                <details
                  key={change.id}
                  className="group overflow-hidden rounded-xl border border-[var(--work-line)]"
                >
                  <summary className="flex cursor-pointer list-none items-center gap-3 p-3 hover:bg-[var(--work-soft)] [&::-webkit-details-marker]:hidden">
                    <span className="min-w-0 flex-1 [overflow-wrap:anywhere]">
                      <span className="flex flex-wrap items-center gap-2">
                        <strong>{label}</strong>
                        <span className="rounded-md bg-[var(--work-soft)] px-2 py-0.5 text-xs font-semibold text-[var(--work-ink)]">
                          {actions[change.operation]}
                        </span>
                      </span>
                      <span className="mt-1 block">
                        {[
                          change.hospitalName || change.current.site,
                          !due && change.current.title,
                        ]
                          .filter(Boolean)
                          .join(" · ")}
                      </span>
                      <span className="mt-1 block text-xs leading-relaxed text-[var(--work-muted)]">
                        <time dateTime={change.createdAt}>
                          {seoulTime.format(new Date(change.createdAt))}
                        </time>
                        {" · "}
                        {change.origin === "GOOGLE"
                          ? "Google 연결 계정"
                          : "웹앱"}
                        {" · "}
                        {change.actor || "탈퇴 계정"}
                      </span>
                    </span>
                    <ChevronDownIcon className="shrink-0 text-[var(--work-muted)] group-open:rotate-180" />
                  </summary>
                  <div className="space-y-3 border-t border-[var(--work-line)] bg-[var(--work-soft)] p-3 [overflow-wrap:anywhere]">
                    <dl className="space-y-3">
                      {(
                        [
                          ["변경 전", change.previous],
                          ["변경 후", change.current],
                        ] as const
                      ).map(([name, value]) => (
                        <div key={name}>
                          <dt className="mb-1 text-xs font-semibold text-[var(--work-muted)]">
                            {name}
                          </dt>
                          <dd className="whitespace-pre-wrap">
                            {describe(value, due)}
                          </dd>
                        </div>
                      ))}
                    </dl>
                    {change.operation === "RECREATE" ? (
                      <p>
                        완료 기록에서 계산한 기한이라 Google 삭제 후 다시
                        반영했습니다.
                      </p>
                    ) : (
                      <button
                        type="button"
                        disabled={busy}
                        className="work-primary min-h-11 w-full rounded-lg px-4 font-semibold"
                        onClick={() => restore(change)}
                      >
                        변경 전으로 복구
                      </button>
                    )}
                  </div>
                </details>
              );
            })
          )}
          {(pages.length > 1 || nextCursor !== undefined) && (
            <div className="flex justify-between">
              {pages.length > 1 && (
                <button
                  className="min-h-11"
                  onClick={() => setPages(pages.slice(0, -1))}
                >
                  최신 이력
                </button>
              )}
              {nextCursor !== undefined && (
                <button
                  className="min-h-11"
                  onClick={() => setPages([...pages, nextCursor])}
                >
                  이전 이력
                </button>
              )}
            </div>
          )}
        </div>
      )}
    </section>
  );
}
