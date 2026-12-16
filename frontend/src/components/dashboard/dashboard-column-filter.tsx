"use client";

import { useRef, useState } from "react";
import AnimatedDetails from "@/components/common/animated-details";
import type { CompanyMetric } from "@/lib/company-metrics";
import { moveColumn, type DashboardPreferences } from "@/lib/dashboard-preferences";

export default function DashboardColumnFilter({ columns, preferences, onChange }: {
  columns: CompanyMetric[];
  preferences: DashboardPreferences;
  onChange: (next: DashboardPreferences) => void;
}) {
  const dragging = useRef<CompanyMetric["key"] | null>(null);
  const [target, setTarget] = useState<{key:string; edge:"before" | "after"} | null>(null);
  const [notice, setNotice] = useState("");
  const keys = columns.map(column => column.key);
  const selected = new Set<string>(preferences.columns ?? keys);
  const count = keys.filter(key => selected.has(key)).length;

  function move(key: string, index: number) {
    const from = columns.findIndex(column => column.key === key);
    if (from < 0 || from === index || index < 0 || index >= keys.length) return;
    onChange({ ...preferences, columnOrder: moveColumn(keys, from, index) });
    setNotice(`${columns[from].displayName} 열을 ${index + 1}번째로 이동했습니다.`);
  }

  function clearDrag() {
    dragging.current = null;
    setTarget(null);
  }

  return <AnimatedDetails className="dashboard-filter-section column-filter">
    <summary>
      <svg aria-hidden="true" viewBox="0 0 24 24"><rect x="3" y="4" width="18" height="16" rx="3"/><path d="M9 4v16m6-16v16"/></svg>
      표시할 열 <span>{count} / {columns.length}</span>
    </summary>
    <p className="filter-help">병원명은 고정됩니다. <span className="hidden lg:inline">왼쪽 손잡이를 끌거나 </span>화살표로 열을 옮기세요.</p>
    <ol aria-label="표시할 열 선택 및 순서" className="column-options">
      {columns.map(({key, displayName}, index) => (
        <li key={key} data-drop={target?.key === key ? target.edge : undefined}
          onDragOver={event => {
            if (!dragging.current) return;
            event.preventDefault();
            event.dataTransfer.dropEffect = "move";
            if (target?.key !== key) setTarget(dragging.current === key ? null : { key, edge: keys.indexOf(dragging.current) < index ? "after" : "before" });
          }}
          onDrop={event => {
            if (!dragging.current) return;
            event.preventDefault();
            move(dragging.current, index);
            clearDrag();
          }}>
          <span className="column-grip" draggable aria-hidden="true" title="끌어서 순서 변경"
            onDragStart={event => {
              dragging.current = key;
              event.dataTransfer.effectAllowed = "move";
              event.dataTransfer.setData("text/plain", key);
              event.dataTransfer.setDragImage(event.currentTarget.parentElement!, 14, 20);
            }} onDragEnd={clearDrag}>
            <svg width="14" height="20" viewBox="0 0 14 20" fill="currentColor">
              {[4,10,16].map(y => <g key={y}><circle cx="4" cy={y} r="1.5"/><circle cx="10" cy={y} r="1.5"/></g>)}
            </svg>
          </span>
          <label><input type="checkbox" checked={selected.has(key)} onChange={event => {
            const next = new Set(selected);
            if (event.target.checked) next.add(key);
            else next.delete(key);
            onChange({...preferences, columns: [...next]});
          }}/>{displayName}</label>
          {[-1, 1].map(step => (
            <button key={step} type="button" aria-label={`${displayName} ${step < 0 ? "위로" : "아래로"} 이동`}
              disabled={!columns[index + step]} onClick={event => {
                const row = event.currentTarget.closest("li");
                move(key, index + step);
                requestAnimationFrame(() => row?.scrollIntoView({block:"nearest"}));
              }}>
              <svg aria-hidden="true" viewBox="0 0 24 24"><path d={step < 0 ? "m6 15 6-6 6 6" : "m6 9 6 6 6-6"}/></svg>
            </button>
          ))}
        </li>
      ))}
    </ol>
    <span className="sr-only" role="status">{notice}</span>
    <div className="column-reset">
      <button type="button" disabled={!preferences.columnOrder} onClick={() => onChange({columns:preferences.columns})}>기본 순서</button>
      <button type="button" disabled={count === columns.length} onClick={() => onChange({...preferences, columns:null})}>전체 열 표시</button>
    </div>
  </AnimatedDetails>;
}
