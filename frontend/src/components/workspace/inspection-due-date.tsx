"use client";
import { withWeekday } from "@/lib/relative-day";
import { useEffect, useId, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { apiFetch } from "@/lib/api";
import { errorText } from "./workspace-data";
export default function InspectionDueDate({
  siteId,
  type,
  date,
  overridden,
  automaticDate,
  children,
}: {
  siteId: string;
  type: string;
  date: string;
  overridden: boolean;
  automaticDate: string | null;
  children?: React.ReactNode;
}) {
  const id = useId(),
    qc = useQueryClient();
  const [value, setValue] = useState(date),
    [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  useEffect(() => setValue(date), [date]);
  async function save(next: string, automatic = false) {
    if (
      busy ||
      (automatic && !automaticDate) ||
      (!automatic && (!next || next === date))
    )
      return;
    setBusy(true);
    setError("");
    setValue(next);
    try {
      await apiFetch(
        `/workspace/planning/${encodeURIComponent(siteId)}/due-date`,
        {
          method: "PATCH",
          body: JSON.stringify({
            type,
            date: automatic ? null : next,
            automatic,
          }),
        },
      );
      await Promise.all([
        qc.invalidateQueries({ queryKey: ["workspace-planning"] }),
        qc.invalidateQueries({ queryKey: ["workspace-search"] }),
        qc.invalidateQueries({ queryKey: ["workspace-schedules"] }),
      ]);
    } catch (e) {
      setValue(date);
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  }
  const reset = overridden && automaticDate && automaticDate !== date && (
    <button
      type="button"
      className="inspection-due-auto"
      title={`자동 계산일 ${withWeekday(automaticDate)}로 되돌리기`}
      aria-label={`자동 계산일 ${withWeekday(automaticDate)}로 되돌리기`}
      disabled={busy}
      onClick={() => void save(date, true)}
    >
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
        <path d="M3 10a9 9 0 1 1 2.6 8.4M3 4v6h6" />
      </svg>
      <span>자동 계산</span>
    </button>
  );
  return (
    <div className="inspection-due-date">
      {!children && reset}
      <label htmlFor={id}>예정일</label>
      <input
        id={id}
        type="date"
        aria-label={`${type} 예정일`}
        value={value}
        disabled={busy}
        onClick={(e) => {
          try {
            e.currentTarget.showPicker?.();
          } catch {
            /* Native input remains available when showPicker is unsupported. */
          }
        }}
        onChange={(e) => void save(e.target.value)}
      />
      {children && (
        <div className="inspection-due-links">
          {reset}
          {children}
        </div>
      )}
      {busy && <small role="status">변경 중…</small>}
      {error && (
        <p
          className="work-error"
          role="alert"
        >
          {error}
        </p>
      )}
    </div>
  );
}
