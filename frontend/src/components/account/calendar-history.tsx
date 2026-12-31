"use client";
import CircleLoader from "@/components/icons/circle-loader";
import { useSearchTerm } from "@/hooks/use-search-term";

import XIcon from "@/components/icons/x-icon";

import { useCallback, useState, useRef, useEffect } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import Link from "@/components/common/app-link";
import { useAuth } from "@/components/provider/auth-provider";
import PageLoader from "@/components/common/page-loader";
import styles from "./calendar-history.module.css";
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
  available: boolean;
  hospitalName: string | null;
  operation: "CREATE" | "UPDATE" | "DELETE" | "RESTORE" | "RECREATE";
  origin: "WEB" | "GOOGLE" | "RESTORE" | "LEGACY";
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

const origins = {
  WEB: "웹앱",
  GOOGLE: "Google",
  RESTORE: "관리자 복구",
  LEGACY: "과거 삭제",
};
const defaults = { action: "", kind: "", origin: "", from: "", to: "" };
const dateValue = (value: string | null) =>
  value?.replace(/\.0+$/, "").replace(" ", "T") ?? "";
function typeName(c: Change) {
  const [kind, , type] = c.sourceKey.split(":");
  return kind === "due"
    ? kinds[type] + " 점검기한"
    : kind === "record"
      ? "업무기록"
      : "일정";
}
function titleOf(c: Change) {
  return c.sourceKey.startsWith("due:")
    ? c.hospitalName || c.current.site || typeName(c)
    : c.current.title;
}
function summary(c: Change) {
  const { previous: p, current: n } = c;
  if (c.operation === "RECREATE") return "자동 계산 유지";
  if (n.deleted) return c.available ? "삭제됨 · 복구 가능" : "삭제됨";
  if (p.deleted) return c.operation === "CREATE" ? "신규 등록" : "다시 등록됨";
  if (c.sourceKey.startsWith("due:"))
    return (p.start || "자동") + " → " + (n.start || "자동");
  return (
    [
      p.title !== n.title && "제목",
      p.body !== n.body && "내용",
      p.start !== n.start && "날짜",
      p.end !== n.end && "종료",
    ]
      .filter(Boolean)
      .join(" · ") + " 변경"
  );
}
function target(c: Change) {
  if (c.previous.deleted) return "삭제 상태로 되돌리기";
  if (c.current.deleted) return "삭제한 항목 복구";
  return "변경 전으로 복구";
}
type Draft = { title: string; body: string; start: string; end: string };
type Command = "trash" | "untrash" | "restore" | "restore-edited";

function Compare({
  change: c,
  trash,
  busy,
  close,
  submit,
  error,
}: {
  change: Change;
  trash: boolean;
  busy: boolean;
  close: () => void;
  submit: (cmd: Command, draft?: Draft) => void;
  error: string;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [editing, setEditing] = useState(false);
  const due = c.sourceKey.startsWith("due:");
  const record = c.sourceKey.startsWith("record:");
  const [draft, setDraft] = useState<Draft>({
    title: c.previous.title,
    body: c.previous.body || "",
    start: dateValue(c.previous.start),
    end: dateValue(c.previous.end),
  });
  useEffect(() => {
    const el = dialog.current!;
    el.showModal();
    return () => el.close();
  }, []);
  const fields: [keyof Draft, string][] = due
    ? [["start", "지정일"]]
    : [
        ["title", "제목"],
        ["start", record ? "업무일" : "시작"],
      ];
  if (!due) {
    if (!record) fields.push(["end", "종료"]);
    fields.push(["body", "내용"]);
  }
  function cell(s: Snapshot, key: keyof Draft) {
    if (s.deleted) return "삭제됨";
    if (key === "start" || key === "end")
      return (
        s[key]?.replace(/\.0+$/, "") || (due ? "지정일 없음 (자동 계산)" : "—")
      );
    return s[key] || "—";
  }
  return (
    <dialog
      ref={dialog}
      className={styles.dialog + " calendar-change-modal"}
      aria-labelledby="change-title"
      onCancel={(e) => {
        e.preventDefault();
        if (!busy) close();
      }}
    >
      <header>
        <div>
          <small>
            {typeName(c)} · {actions[c.operation]} · #{c.id}
          </small>
          <h2 id="change-title">{titleOf(c)}</h2>
        </div>
        <button
          type="button"
          aria-label="상세 닫기"
          disabled={busy}
          onClick={close}
        >
          <XIcon className="size-5" />
        </button>
      </header>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (!busy && c.available && !trash)
            submit(
              editing ? "restore-edited" : "restore",
              editing ? draft : undefined,
            );
        }}
      >
        <div className={styles.body}>
          <p>
            {seoulTime.format(new Date(c.createdAt))} · {origins[c.origin]} ·{" "}
            {c.actor || "정보 없음"}
          </p>
          <p>
            {c.hospitalName || c.current.site || "일반 업무"}
          </p>
          <table className={styles.compare}>
            <thead>
              <tr>
                <th>항목</th>
                <th>{editing ? "복구할 값" : "변경 전"}</th>
                <th>변경 후</th>
              </tr>
            </thead>
            <tbody>
              {fields.map(([key, name]) => (
                <tr
                  key={key}
                  data-diff={
                    c.current.deleted !== c.previous.deleted ||
                    c.previous[key] !== c.current[key]
                  }
                >
                  <th scope="row">{name}</th>
                  <td data-label={editing?"복구할 값":"변경 전"}>
                    {cell(c.previous, key) === cell(c.current, key) &&
                    c.current.deleted
                      ? "—"
                      : editing
                        ? draft[key] || "—"
                        : cell(c.previous, key)}
                  </td>
                  <td data-label="변경 후">{cell(c.current, key)}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {trash ? (
            <p>목록으로 꺼내면 원본 복구 가능 여부를 확인할 수 있습니다.</p>
          ) : !c.available ? (
            <p>
              {c.operation === "RECREATE"
                ? "완료 이력에 따라 기한을 유지한 기록입니다."
                : "이후 변경됐거나 원본이 없어 이 시점으로 바로 복구할 수 없습니다. 같은 항목의 최신 이력을 확인하세요."}
            </p>
          ) : (
            <>
              {!due && !c.previous.deleted && (
                <label className={styles.edit}>
                  <input
                    type="checkbox"
                    checked={editing}
                    onChange={(e) => setEditing(e.target.checked)}
                  />
                  복구할 값 편집
                </label>
              )}
              {editing && (
                <div className={styles.fields}>
                  {fields.map(([key, name]) => (
                    <label key={key}>
                      {name}
                      {key === "body" ? (
                        <textarea
                          required={record}
                          rows={4}
                          maxLength={record ? 100000 : 10000}
                          value={draft.body}
                          onChange={(e) =>
                            setDraft({ ...draft, body: e.target.value })
                          }
                        />
                      ) : (
                        <input
                          type={
                            key === "title"
                              ? "text"
                              : record
                                ? "date"
                                : "datetime-local"
                          }
                          step={key === "title" || record ? undefined : 1}
                          required
                          maxLength={200}
                          value={draft[key]}
                          onChange={(e) =>
                            setDraft({ ...draft, [key]: e.target.value })
                          }
                        />
                      )}
                    </label>
                  ))}
                </div>
              )}
              <p>
                {c.previous.deleted
                  ? "이 작업을 실행하면 회사와 연결된 캘린더에서 해당 항목이 삭제됩니다."
                  : "복구한 값은 회사와 연결된 캘린더에 반영되며 복구 이력도 남습니다."}
              </p>
            </>
          )}
          {error && <p role="alert">{error}</p>}
        </div>
        <footer>
          <button
            type="button"
            disabled={busy}
            onClick={() => submit(trash ? "untrash" : "trash")}
          >
            {trash ? "이력 목록으로 이동" : "이력만 휴지통으로"}
          </button>
          {c.available && !trash && (
            <button
              type="submit"
              className={c.previous.deleted ? styles.danger : styles.primary}
              disabled={busy}
            >
              {editing ? "편집한 값으로 복구" : target(c)}
            </button>
          )}
        </footer>
      </form>
    </dialog>
  );
}

export default function CalendarHistory() {
  const { session, isLoading } = useAuth();
  if (isLoading) return <PageLoader as="main" />;
  if (!session || !["SUPER_ADMIN", "PLATFORM_ADMIN"].includes(session.role))
    return (
      <main className="work-page">
        <Link href="/settings#google-calendar">‹ 캘린더 연동</Link>
        <p>최고관리자만 이용할 수 있습니다.</p>
      </main>
    );
  return (
    <HistoryTable
      key={session.id}
      userId={session.id}
    />
  );
}

function HistoryTable({ userId }: { userId: number }) {
  const cache = useQueryClient();
  const [draft, setDraft] = useState(defaults);
  const [filters, setFilters] = useState(defaults);
  const [expanded,setExpanded]=useState(false);
  const [trash, setTrash] = useState(false);
  const [page, setPage] = useState(1);
  const [selected, select] = useState<Change | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const search = useSearchTerm(useCallback(() => {setPage(1);setNotice("");}, []));
  const params = new URLSearchParams({
    ...filters, q:search.term,
    trash: String(trash),
    page: String(page),
  });
  if (!filters.from) params.delete("from");
  if (!filters.to) params.delete("to");
  const query = useQuery({
    queryKey: ["calendar-history", userId, params.toString()],
    queryFn: () =>
      apiFetch<{ items: Change[]; total: number }>(
        endpoint + "/search?" + params.toString(),
      ),
  });
  const total = query.data?.total || 0;
  const pages = Math.max(1, Math.ceil(total / 20));
  function apply(value: typeof defaults) {
    if (value === defaults) search.change("");
    else search.submit();
    setDraft(value);
    setFilters(value);
    setPage(1);
    setNotice("");
  }
  async function submit(cmd: Command, values?: Draft) {
    if (!selected || busy) return;
    const moving = cmd === "trash" || cmd === "untrash";
    const prompt = moving
      ? trash
        ? "이 이력을 목록으로 꺼낼까요? 원본은 변하지 않습니다."
        : "이 이력만 휴지통으로 이동할까요? 원본과 Google 일정에는 영향이 없습니다."
      : (values ? "편집한 값으로 복구" : target(selected)) +
        " 작업을 실행할까요?";
    if (
      !window.confirm(
        "[" + typeName(selected) + "] " + titleOf(selected) + "\n" + prompt,
      )
    )
      return;
    setError("");
    setBusy(true);
    try {
      await apiFetch(
        endpoint + "/" + selected.id + "/" + (moving ? "trash" : cmd),
        {
          method: "POST",
          body: moving
            ? JSON.stringify({ trashed: !trash })
            : values
              ? JSON.stringify(values)
              : undefined,
        },
      );
      select(null);
      setNotice(
        moving
          ? trash
            ? "이력을 목록으로 옮겼습니다."
            : "이력만 휴지통으로 옮겼습니다."
          : "복구했습니다. 연결된 캘린더에도 자동 반영됩니다.",
      );
      if (moving && query.data?.items.length === 1 && page > 1)
        setPage(page - 1);
      await cache.invalidateQueries(
        moving ? { queryKey: ["calendar-history", userId] } : {},
      );
    } catch (e) {
      setError(e instanceof Error ? e.message : "처리하지 못했습니다.");
    } finally {
      setBusy(false);
    }
  }
  return (
    <main className={"work-page calendar-history-page " + styles.page}>
      <Link
        href="/settings#google-calendar"
        className={styles.back}
      >
        ‹ 캘린더 연동
      </Link>
      <div className={styles.heading + " calendar-history-heading"}>
        <h1>캘린더 변경 이력·복구</h1>
        <div className={styles.tabs}>
          {[false, true].map((t) => (
            <button
              key={String(t)}
              aria-pressed={t === trash}
              onClick={() => {
                setTrash(t);
                apply(defaults);
              }}
            >
              {t ? "휴지통" : "전체 이력"}
            </button>
          ))}
        </div>
      </div>
      <p>
        {trash
          ? "이력만 보관하는 휴지통입니다. 목록으로 꺼내도 원본은 바뀌지 않습니다."
          : "항목을 선택해 변경 전후를 비교하고 복구하세요. 오래된 삭제 건은 보관된 원본이 있는 경우에 조회됩니다."}
      </p>
      <form
        className={"work-panel " + styles.filters}
        onSubmit={(e) => {
          e.preventDefault();
          apply(draft);
        }}
      >
        <div className={styles.search}>
          <input
            type="search"
            aria-label="이력 검색"
            maxLength={200}
            value={search.input}
            onChange={(e) => search.change(e.target.value)}
            placeholder="병원명, 제목, 내용, 변경자, 업무일 검색"
          />
          <button className={styles.primary}>검색</button>
          <button
            type="button"
            onClick={() => apply(defaults)}
          >
            초기화
          </button>
        </div>
        <button type="button" className={styles.filterToggle} aria-expanded={expanded} onClick={()=>setExpanded(!expanded)}>
          상세 필터 {Object.entries(filters).filter(([key,v])=>key!=="q"&&v).length||""} {expanded?"⌃":"⌄"}
        </button>
        <div className={styles.controls} hidden={!expanded}>
          {(
            [
              [
                "kind",
                "대상",
                { record: "업무기록", schedule: "일정", due: "점검기한" },
              ],
              ["action", "변경 유형", actions],
              ["origin", "변경 출처", origins],
            ] as const
          ).map(([key, name, options]) => (
            <label key={key}>
              {name}
              <select
                value={draft[key]}
                onChange={(e) => setDraft({ ...draft, [key]: e.target.value })}
              >
                <option value="">전체</option>
                {Object.entries(options).map(([v, l]) => (
                  <option
                    key={v}
                    value={v}
                  >
                    {l}
                  </option>
                ))}
              </select>
            </label>
          ))}
          <label>
            변경 시작일
            <input
              type="date"
              max={draft.to || undefined}
              value={draft.from}
              onChange={(e) => setDraft({ ...draft, from: e.target.value })}
            />
          </label>
          <label>
            변경 종료일
            <input
              type="date"
              min={draft.from || undefined}
              value={draft.to}
              onChange={(e) => setDraft({ ...draft, to: e.target.value })}
            />
          </label>
        </div>
      </form>
      <div className={styles.result}>
        <strong>
          {query.data
            ? "검색 결과 " + total.toLocaleString() + "건"
            : "검색 결과"}
        </strong>
        <button
          aria-pressed={filters.action === "DELETE"}
          onClick={() =>
            apply({
              ...draft,
              action: filters.action === "DELETE" ? "" : "DELETE",
            })
          }
        >
          삭제 이력만 보기
        </button>
      </div>
      {notice && <p role="status">{notice}</p>}
      <div className={"work-panel "+styles.records}>
        {query.isPending ? (
          <CircleLoader size="m" label="캘린더 이력 조회 중" />
        ) : query.isError ? (
          <p className={styles.empty}>
            조회하지 못했습니다.{" "}
            <button onClick={() => query.refetch()}>다시 시도</button>
          </p>
        ) : !total ? (
          <p className={styles.empty}>조건에 맞는 이력이 없습니다.</p>
        ) : (
          <table
            className={styles.list}
            aria-label={trash ? "휴지통" : "캘린더 변경 이력"}
          >
            <thead>
              <tr>
                <th>변경 시각</th>
                <th>유형</th>
                <th>대상 · 업무일</th>
                <th>변경 내용</th>
                <th>변경자 · 출처</th>
                <th>관리</th>
              </tr>
            </thead>
            <tbody>
              {query.data.items.map((c) => {
                const open = () => {
                  setError("");
                  select(c);
                };
                const when = seoulTime.format(new Date(c.createdAt));
                return (
                  <tr
                    key={c.id}
                    onClick={open}
                  >
                    <td>
                      <time dateTime={c.createdAt}>
                        {when.slice(0, 10)}
                        <span>{when.slice(11)}</span>
                      </time>
                    </td>
                    <td>
                      <span
                        className={styles.badge}
                        data-action={c.operation}
                      >
                        {actions[c.operation]}
                      </span>
                    </td>
                    <td>
                      <small>
                        {typeName(c)}
                        {!c.sourceKey.startsWith("due:") && c.hospitalName
                          ? " · " + c.hospitalName
                          : ""}
                      </small>
                      <strong>{titleOf(c)}</strong>
                      <small>
                        {(c.current.start || c.previous.start)?.slice(0, 10)}
                      </small>
                    </td>
                    <td>{summary(c)}</td>
                    <td>
                      {c.actor || "정보 없음"}
                      <small>{origins[c.origin]}</small>
                    </td>
                    <td>
                      <button
                        type="button"
                        aria-label={titleOf(c) + " 상세 보기"}
                      >
                        {trash
                          ? "꺼내기"
                          : !c.available
                            ? "상세"
                            : c.previous.deleted
                              ? "되돌리기"
                              : "비교·복구"}
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </div>
      {pages > 1 && (
        <nav
          className={styles.pager}
          aria-label="이력 페이지"
        >
          <button
            disabled={page === 1}
            onClick={() => setPage(1)}
          >
            처음
          </button>
          <button
            disabled={page === 1}
            onClick={() => setPage(page - 1)}
          >
            이전
          </button>
          <span>
            {page} / {pages}
          </span>
          <button
            disabled={page >= pages}
            onClick={() => setPage(page + 1)}
          >
            다음
          </button>
          <button
            disabled={page >= pages}
            onClick={() => setPage(pages)}
          >
            끝
          </button>
        </nav>
      )}
      {selected && (
        <Compare
          change={selected}
          trash={trash}
          busy={busy}
          close={() => select(null)}
          submit={submit}
          error={error}
        />
      )}
    </main>
  );
}
