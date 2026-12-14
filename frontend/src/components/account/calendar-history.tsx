"use client";

import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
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
        className="flex min-h-11 w-full items-center justify-between font-bold"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
      >
        캘린더 변경 이력·복구{" "}
        <span className="text-sm">{open ? "닫기" : "열기"}</span>
      </button>
      {open && (
        <div className="space-y-3 text-sm">
          <p>
            회사 전체의 웹앱·Google 변경 이력입니다. 복구 범위는 일정과
            업무기록의 제목·내용·날짜·삭제 상태, 점검기한의 지정일입니다.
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
                  className="rounded-xl border border-slate-300 p-3"
                >
                  <summary className="cursor-pointer break-words">
                    <strong>
                      {label} · {actions[change.operation]}{" "}
                      {change.current.site &&
                        " · " + (change.hospitalName || change.current.site)}
                    </strong>
                    {!due && (
                      <span className="block">{change.current.title}</span>
                    )}
                    <span className="block text-xs">
                      {seoulTime.format(new Date(change.createdAt))} ·{" "}
                      {change.origin === "GOOGLE" ? "Google 연결 계정" : "웹앱"}{" "}
                      · {change.actor || "탈퇴 계정"}
                    </span>
                  </summary>
                  <div className="mt-3 space-y-2 break-words whitespace-pre-wrap">
                    <p>
                      <b>변경 전</b>
                      {"\n"}
                      {describe(change.previous, due)}
                    </p>
                    <p>
                      <b>변경 후</b>
                      {"\n"}
                      {describe(change.current, due)}
                    </p>
                    {change.operation === "RECREATE" ? (
                      <p>
                        완료 기록에서 계산한 기한이라 Google 삭제 후 다시
                        반영했습니다.
                      </p>
                    ) : (
                      <button
                        type="button"
                        disabled={busy}
                        className="work-primary min-h-11 rounded-lg px-4 font-bold"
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
          <div className="flex justify-between">
            {pages.length > 1 && (
              <button
                className="min-h-11"
                onClick={() => setPages(pages.slice(0, -1))}
              >
                최신 쪽으로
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
        </div>
      )}
    </section>
  );
}
