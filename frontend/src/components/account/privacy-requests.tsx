"use client";
import GuideNav from "../legal/guide-nav";
import "./privacy-requests.css";
import DeleteAccountDialog from "../admin/delete-account-dialog";
import AnimatedDetails from "@/components/common/animated-details";

import AutoTextarea from "@/components/common/auto-textarea";
import CircleLoader from "@/components/icons/circle-loader";

import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useAuth } from "@/components/provider/auth-provider";
import { apiFetch } from "@/lib/api";

type Request = {
  id: string;
  userId: number;
  name: string;
  email: string;
  accountStatus: string;
  kind: string;
  content: string;
  status: string;
  response: string | null;
  identityVerified: boolean;
  createdAt: string;
};
const kinds: Record<string, string> = {
  ACCESS: "열람",
  CORRECT: "정정",
  DELETE_ACCOUNT: "계정 삭제",
  ERASURE: "기록·사진 삭제",
  STOP: "처리정지",
};
const statuses: Record<string, string> = {
  RECEIVED: "접수",
  REVIEWING: "확인 중",
  COMPLETED: "처리 완료",
  REJECTED: "처리 불가",
};
const field =
  "mt-2 w-full min-w-0 rounded-xl border border-slate-300 bg-white p-3 text-base dark:border-slate-600 dark:bg-slate-900";
const button =
  "min-h-11 rounded-lg border border-slate-300 px-4 text-sm font-bold disabled:opacity-40 dark:border-slate-600";
export default function PrivacyRequests() {
  const { session, isLoading } = useAuth();
  if (isLoading)
    return (
      <main className="work-page">
        <CircleLoader size="xs" />
      </main>
    );
  if (!session)
    return (
      <main className="work-page">
        <a href="/login?next=/privacy-requests">
          로그인 후 개인정보 요청을 확인하세요.
        </a>
      </main>
    );
  return (
    <Requests
      key={session.id + session.role}
      userId={session.id}
      canManage={
        session.role === "PLATFORM_ADMIN" || session.role === "SUPER_ADMIN"
      }
    />
  );
}
function Requests({
  userId,
  canManage,
}: {
  userId: number;
  canManage: boolean;
}) {
  const qc = useQueryClient();
  const [filter, setFilter] = useState("ALL"),
    [term, setTerm] = useState("");

  const [manage, setManage] = useState(canManage),
    [kind, setKind] = useState("ACCESS"),
    [content, setContent] = useState(""),
    [busy, setBusy] = useState(false),
    [message, setMessage] = useState("");
  const query = useQuery({
    queryKey: ["privacy-requests", userId, manage],
    queryFn: () =>
      apiFetch<Request[]>(`/privacy/requests${manage ? "/manage" : ""}`),
  });
  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setMessage("");
    try {
      await apiFetch(
        "/privacy/requests",
        { method: "POST", body: JSON.stringify({ kind, content }) },
        "inline",
      );
      setContent("");
      setMessage(
        "요청을 접수했습니다. 아래에서 처리 결과를 확인할 수 있습니다.",
      );
      await qc.invalidateQueries({ queryKey: ["privacy-requests"] });
    } catch (e) {
      setMessage(e instanceof Error ? e.message : "접수하지 못했습니다.");
    } finally {
      setBusy(false);
    }
  }
  const items = query.data ?? [];
  const visible = manage
    ? items.filter(
        (r) =>
          (filter === "ALL" || r.status === filter) &&
          [r.name, r.email, kinds[r.kind], r.content]
            .join(" ")
            .toLowerCase()
            .includes(term.trim().toLowerCase()),
      )
    : items;
  return (
    <main className="work-page request-guide">
      <GuideNav />
      <div className="pr-head">
        <h1>개인정보 요청</h1>
        {canManage && (
          <div
            className="pr-tabs"
            role="group"
            aria-label="요청 구분"
          >
            {[true, false].map((value) => (
              <button
                key={String(value)}
                type="button"
                aria-pressed={manage === value}
                onClick={() => setManage(value)}
              >
                {value ? "회사 요청 관리" : "내 요청"}
              </button>
            ))}
          </div>
        )}
      </div>
      {manage ? (
        <div className="pr-tools">
          <div
            className="pr-filters"
            role="group"
            aria-label="처리 상태 필터"
          >
            {Object.entries({ ALL: "전체", ...statuses }).map(
              ([key, title]) => (
                <button
                  key={key}
                  aria-pressed={filter === key}
                  onClick={() => setFilter(key)}
                >
                  {title}{" "}
                  <b>
                    {key === "ALL"
                      ? items.length
                      : items.filter((r) => r.status === key).length}
                  </b>
                </button>
              ),
            )}
          </div>
          <input
            type="search"
            className="work-input"
            value={term}
            onChange={(e) => setTerm(e.target.value)}
            aria-label="요청 검색"
            placeholder="이름, 이메일, 요청 내용 검색"
          />
        </div>
      ) : (
        <p>
          요청을 접수하고 처리 결과를 확인하세요. 로그인이 어려우면{" "}
          <a href="mailto:ihcho@pentaworks.net">ihcho@pentaworks.net</a>으로
          문의해 주세요.
        </p>
      )}
      <div className={manage ? "pr-manage" : "request-layout"}>
        {!manage && (
          <div>
            <form
              onSubmit={submit}
              className="work-panel space-y-4"
            >
              <h2>새 요청</h2>
              <fieldset>
                <legend className="font-bold">요청 종류</legend>
                <div className="mt-2 flex flex-wrap gap-2">
                  {Object.entries(kinds).map(([value, label]) => (
                    <label
                      key={value}
                      className={`${button} flex cursor-pointer items-center gap-2 ${kind === value ? "border-sky-600 bg-sky-50 text-sky-900 dark:bg-sky-950 dark:text-sky-100" : ""}`}
                    >
                      <input
                        type="radio"
                        name="privacy-kind"
                        value={value}
                        checked={kind === value}
                        onChange={() => setKind(value)}
                      />
                      {label}
                    </label>
                  ))}
                </div>
              </fieldset>
              <label className="block font-bold">
                요청 내용
                <AutoTextarea
                  required
                  maxLength={3000}
                  rows={3}
                  value={content}
                  onChange={(e) => setContent(e.target.value)}
                  className={field}
                  placeholder="어떤 정보를 어떻게 처리할지 적어주세요."
                />
              </label>
              <p className="request-note">
                신분증이나 비밀번호는 입력하지 마세요. 접수만으로 계정이나
                기록이 삭제되지 않습니다. 담당자가 본인·회사 권한과 삭제 범위를
                확인한 뒤 처리합니다. 계정 삭제와 회사 업무기록 삭제는
                별도입니다.
              </p>
              <button
                disabled={busy || !content.trim()}
                className={`work-primary ${button} bg-sky-700 text-white`}
              >
                {busy ? (
                  <CircleLoader
                    size="xs"
                    inline
                  />
                ) : (
                  "요청 접수"
                )}
              </button>
            </form>
            {message && (
              <p
                role="status"
                className="my-3 text-sm"
              >
                {message}
              </p>
            )}
          </div>
        )}
        <section className="request-history work-panel">
          <div className="pr-list-head">
            <h2>{manage ? "회사 요청 목록" : "내 요청 내역"}</h2>
            <span>{visible.length}건</span>
          </div>
          {manage && items.length >= 300 && (
            <p>서버에서 불러온 300건 안에서 검색합니다.</p>
          )}
          {query.isPending ? (
            <p className="pr-empty">
              <CircleLoader size="xs" />
            </p>
          ) : query.isError ? (
            <div
              className="pr-empty"
              role="alert"
            >
              요청 내역을 불러오지 못했습니다.{" "}
              <button
                className="work-secondary"
                onClick={() => query.refetch()}
              >
                다시 시도
              </button>
            </div>
          ) : (
            <>
              {!visible.length && (
                <p className="pr-empty">
                  {items.length
                    ? "조건에 맞는 요청이 없습니다."
                    : "접수된 요청이 없습니다."}
                </p>
              )}
              {items.map((r) => (
                <div
                  key={r.id}
                  hidden={!visible.includes(r)}
                >
                  <RequestCard
                    request={r}
                    manage={manage}
                  />
                </div>
              ))}
            </>
          )}
        </section>
      </div>
    </main>
  );
}
function RequestCard({
  request: r,
  manage,
}: {
  request: Request;
  manage: boolean;
}) {
  const qc = useQueryClient();
  const [status, setStatus] = useState("REVIEWING"),
    [response, setResponse] = useState(r.response || ""),
    [verified, setVerified] = useState(Boolean(r.identityVerified)),
    [confirm, setConfirm] = useState(false),
    [busy, setBusy] = useState(false),
    [message, setMessage] = useState("");
  const terminal = r.status === "COMPLETED" || r.status === "REJECTED";
  const canDelete =
    r.kind === "DELETE_ACCOUNT" && r.accountStatus !== "DELETED";
  async function save(email?: string) {
    setBusy(true);
    setMessage("");
    try {
      await apiFetch(
        "/privacy/requests/" + r.id + (email ? "/delete-account" : ""),
        {
          method: email ? "POST" : "PATCH",
          body: JSON.stringify(
            email
              ? { confirmationEmail: email, identityVerified: verified }
              : { status, response, identityVerified: verified },
          ),
        },
        "inline",
      );
      await qc.invalidateQueries({ queryKey: ["privacy-requests"] });
      setMessage(email ? "계정을 삭제했습니다." : "처리 내용을 저장했습니다.");
    } catch (e) {
      if (email) throw e;
      setMessage(e instanceof Error ? e.message : "처리하지 못했습니다.");
    } finally {
      setBusy(false);
    }
  }
  const date = new Date(r.createdAt).toLocaleString("ko-KR", {
    timeZone: "Asia/Seoul",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    weekday: "short",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  });
  return (
    <AnimatedDetails className="pr-row">
      <summary>
        <span className="pr-type">
          <strong>{kinds[r.kind] || r.kind}</strong>
          <time>{date}</time>
        </span>
        <span className="pr-copy">
          {manage && <b>{r.name}</b>}
          <span>{r.content}</span>
        </span>
        <span
          className="request-state"
          data-status={r.status}
        >
          {statuses[r.status] || r.status}
        </span>
      </summary>
      <div className="pr-detail">
        {manage && (
          <p>
            {r.name} · {r.email}
          </p>
        )}
        <h3>요청 내용</h3>
        <p>{r.content}</p>
        {r.response && (
          <>
            <h3>처리 안내</h3>
            <p>{r.response}</p>
          </>
        )}
        {manage && !terminal && (
          <div className="pr-review">
            <fieldset>
              <legend>처리 상태</legend>
              <div className="pr-choices">
                {["REVIEWING", "COMPLETED", "REJECTED"].map((value) => (
                  <label key={value}>
                    <input
                      type="radio"
                      name={"privacy-status-" + r.id}
                      checked={status === value}
                      onChange={() => setStatus(value)}
                    />
                    {statuses[value]}
                  </label>
                ))}
              </div>
            </fieldset>
            <label>
              요청자에게 보여줄 처리 내용
              <AutoTextarea
                maxLength={3000}
                rows={3}
                value={response}
                onChange={(e) => setResponse(e.target.value)}
                className={field}
                placeholder="확인한 내용과 다음 단계를 작성하세요."
              />
            </label>
            <label className="pr-check">
              <input
                type="checkbox"
                checked={verified}
                onChange={(e) => setVerified(e.target.checked)}
              />
              본인 및 요청 권한과 처리 범위를 확인했습니다.
            </label>
            <div className="pr-save">
              <small>
                완료 상태로 저장해도 계정이나 기록은 삭제되지 않습니다.
              </small>
              <button
                type="button"
                className="work-primary"
                disabled={
                  busy ||
                  !response.trim() ||
                  (status === "COMPLETED" && !verified)
                }
                onClick={() => save()}
              >
                처리 내용 저장
              </button>
            </div>
            {canDelete && (
              <div className="pr-danger">
                <h3>계정 삭제</h3>
                <p>
                  계정 식별정보를 익명화하고 로그인·알림·Google 연결을
                  중지합니다. 회사 업무기록과 감사기록은 유지됩니다. 본인 확인
                  후 삭제하고 결과를 별도로 안내해 주세요.
                </p>
                <button
                  type="button"
                  disabled={busy || !verified}
                  onClick={() => setConfirm(true)}
                >
                  계정 삭제 확인
                </button>
                {confirm && (
                  <DeleteAccountDialog
                    name={r.name}
                    email={r.email}
                    onClose={() => setConfirm(false)}
                    onConfirm={save}
                  />
                )}
              </div>
            )}
          </div>
        )}
        {message && <p role="status">{message}</p>}
      </div>
    </AnimatedDetails>
  );
}
