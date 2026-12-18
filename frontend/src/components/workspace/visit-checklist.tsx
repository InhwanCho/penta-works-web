import PreparationActions from "./preparation-actions";
import { useState } from "react";
import ChevronDownIcon from "@/components/icons/chevron-down-icon";
import type { Preparation } from "./workspace-data";
import styles from "./visit-checklist.module.css";

export function VisitMark({ legend = false }: { legend?: boolean }) {
  return (
    <i
      className={legend ? styles.key : styles.mark}
      aria-hidden="true"
    >
      <svg
        width="16"
        height="16"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.9"
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        <path d="M8 5H5v16h14V5h-3M9 3h6v4H9zM9 14l2 2 4-5" />
      </svg>
      {legend && "준비물"}
    </i>
  );
}

export function VisitChecklist({
  items,
  today,
  check,
  busy,
}: {
  items: Preparation[];
  today: boolean;
  check: (id: number, done: boolean) => void;
  busy: number | null;
}) {
  const [open, setOpen] = useState(today);
  const remaining = items.filter((i) => !i.done);
  if (!remaining.length) return null;
  return (
    <div
      className={styles.list}
      data-open={open}
    >
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
      >
        <VisitMark legend />
        {open ? (
          <strong>{remaining.length}건 남음</strong>
        ) : (
          <>
            <strong>{remaining.length}건</strong>
            <span>{remaining[0].content}</span>
            {remaining.length > 1 && <small>외 {remaining.length - 1}건</small>}
          </>
        )}
        <ChevronDownIcon />
      </button>
      {open &&
        [...remaining, ...items.filter((i) => i.done)].map((item) => (
          <div
            className="preparation-row"
            key={item.id}
          >
            <label>
              <input
                type="checkbox"
                checked={item.done}
                disabled={busy !== null}
                onChange={(e) => check(item.id, e.target.checked)}
              />
              <span>{item.content}</span>
            </label>
            <PreparationActions item={item} />
          </div>
        ))}
    </div>
  );
}
