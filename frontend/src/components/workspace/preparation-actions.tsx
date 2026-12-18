"use client";

import { useEffect, useId, useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";

import { useAuth } from "@/components/provider/auth-provider";
import { apiFetch } from "@/lib/api";
import { errorText, type Preparation } from "./workspace-data";

export default function PreparationActions({ item }: { item: Preparation }) {
  const { session, isAdmin } = useAuth();
  const [mode, setMode] = useState<"edit" | "remove" | null>(null);
  const id = useId();
  const trigger = useRef<HTMLButtonElement>(null);
  const popup = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = popup.current;
    return () => el?.hidePopover();
  }, []);
  function select(action: "edit" | "remove") {
    popup.current?.hidePopover();
    setMode(action);
  }
  if (!session || (!isAdmin && item.authorId !== session.id)) return null;
  return (
    <>
      <button
        type="button"
        className="prep-more"
        popoverTarget={id}
        ref={trigger}
        aria-label={item.content + " 더보기"}
      >
        <svg
          width="18"
          height="18"
          viewBox="0 0 18 18"
          fill="currentColor"
          aria-hidden="true"
        >
          {[3, 9, 15].map((y) => (
            <circle
              key={y}
              cx="9"
              cy={y}
              r="1.6"
            />
          ))}
        </svg>
      </button>
      <div
        popover="auto"
        id={id}
        ref={popup}
        className="action-menu-items prep-popup"
        onToggle={(e) => {
          const panel = e.currentTarget,
            anchor = trigger.current;
          if (!anchor || !panel.matches(":popover-open")) return;
          const place = () => {
            const r = anchor.getBoundingClientRect();
            if (r.bottom < 0 || r.top > innerHeight) {
              panel.hidePopover();
              return;
            }
            panel.style.left =
              Math.max(
                6,
                Math.min(
                  innerWidth - panel.offsetWidth - 6,
                  r.right - panel.offsetWidth,
                ),
              ) + "px";
            panel.style.top =
              Math.max(
                6,
                r.bottom + panel.offsetHeight + 8 > innerHeight
                  ? r.top - panel.offsetHeight - 4
                  : r.bottom + 4,
              ) + "px";
          };
          place();
          const controller = new AbortController();
          for (const event of ["resize", "scroll"])
            window.addEventListener(event, place, {
              capture: true,
              signal: controller.signal,
            });
          panel.addEventListener("beforetoggle", () => controller.abort(), {
            once: true,
          });
        }}
      >
        <button
          type="button"
          onClick={() => select("edit")}
        >
          수정
        </button>
        <button
          type="button"
          className="is-danger"
          onClick={() => select("remove")}
        >
          삭제
        </button>
      </div>
      {mode && (
        <PreparationDialog
          item={item}
          remove={mode === "remove"}
          close={() => setMode(null)}
        />
      )}
    </>
  );
}

function PreparationDialog({
  item,
  remove,
  close,
}: {
  item: Preparation;
  remove: boolean;
  close: () => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const [original] = useState(item.content);
  const [value, setValue] = useState(original);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const cache = useQueryClient();
  useEffect(() => {
    const el = ref.current!;
    el.showModal();
    return () => el.close();
  }, []);
  async function save() {
    if (busy) return;
    setBusy(true);
    try {
      await apiFetch("/workspace/preparations/" + item.id + "/edit", {
        method: "POST",
        body: JSON.stringify({ original, content: value.trim(), remove }),
      });
      await Promise.all(
        [
          "workspace-planning",
          "workspace-records",
          "workspace-record-history",
          "workspace-search",
        ].map((key) => cache.invalidateQueries({ queryKey: [key] })),
      );
      close();
    } catch (e) {
      setError(errorText(e));
      setBusy(false);
    }
  }
  const title = remove ? "준비물을 삭제할까요?" : "준비물 수정";
  return (
    <dialog
      className="pref-confirm"
      ref={ref}
      aria-label={title}
      onCancel={(e) => {
        e.preventDefault();
        if (!busy) close();
      }}
    >
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void save();
        }}
      >
        <h3>{title}</h3>
        {remove ? (
          <p className="mt-3 break-all">{original}</p>
        ) : (
          <input
            aria-label="준비물 내용"
            className="work-input mt-3 w-full"
            value={value}
            onChange={(e) => setValue(e.target.value)}
            maxLength={1000}
            required
            disabled={busy}
          />
        )}
        <p className="work-hint mt-3">
          연결된 업무기록이 있으면 해당 기록의 방문 전 확인사항에도 반영됩니다.
        </p>
        {error && (
          <p
            className="work-error"
            role="alert"
          >
            {error}
          </p>
        )}
        <div className="mt-5 grid grid-cols-2 gap-3">
          <button
            type="button"
            className="work-secondary"
            disabled={busy}
            onClick={close}
          >
            취소
          </button>
          <button
            className={
              remove ? "rounded-lg bg-rose-700 text-white" : "work-primary"
            }
            disabled={
              busy || (!remove && (!value.trim() || value.trim() === original))
            }
          >
            {remove ? "삭제" : "저장"}
          </button>
        </div>
      </form>
    </dialog>
  );
}
