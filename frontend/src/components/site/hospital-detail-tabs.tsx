"use client";

import { useId, useLayoutEffect, useRef, useState, type ReactNode } from "react";

const MANAGEMENT_ANCHORS = new Set(["#hospital-info", "#hospital-alert-summary", "#hospital-equipment", "#inspection-plan"]);
type Tab = "measurements" | "history" | "management";

export default function HospitalDetailTabs({ monitoringConnected, management, history, children }: {
  monitoringConnected: boolean;
  management: ReactNode;
  history: ReactNode;
  children: ReactNode;
}) {
  const [active, select] = useState<Tab>("measurements");
  // Defer hidden panels but preserve edits and pagination once opened.
  const [visited, setVisited] = useState<Partial<Record<Tab,boolean>>>({});
  function setActive(tab: Tab) {
    select(tab);
    setVisited(previous => previous[tab] ? previous : {...previous, [tab]:true});
  }
  const id = useId();
  const buttons = useRef<(HTMLButtonElement | null)[]>([]);
  useLayoutEffect(() => {
    const reveal = () => {
      const hash = window.location.hash;
      if (hash === "#hospital-history") setActive("history");
      else if (MANAGEMENT_ANCHORS.has(hash)) setActive("management");
      else if (hash === "#measurement-chart") setActive("measurements");
    };
    reveal();
    window.addEventListener("hashchange", reveal);
    return () => window.removeEventListener("hashchange", reveal);
  }, []);
  if (!monitoringConnected) return <>{history}{management}</>;
  const tabs = [{ key: "measurements", label: "측정값" }, { key: "history", label: "정비이력" }, { key: "management", label: <>병원 정보<span className="hidden sm:inline">·관리</span></> }] as const;
  return <>
    <div className="hospital-detail-tabs" role="tablist" aria-label="병원 상세 보기">
      {tabs.map((tab, index) => <button key={tab.key} ref={node => { buttons.current[index] = node; }}
        type="button" role="tab" id={`${id}-${tab.key}-tab`} aria-controls={`${id}-${tab.key}-panel`}
        aria-selected={active === tab.key} tabIndex={active === tab.key ? 0 : -1}
        onClick={() => setActive(tab.key)} onKeyDown={event => {
          if (!["ArrowLeft", "ArrowRight", "Home", "End"].includes(event.key)) return;
          event.preventDefault();
          const next = event.key === "Home" ? 0 : event.key === "End" ? tabs.length - 1 : (index + (event.key === "ArrowRight" ? 1 : -1) + tabs.length) % tabs.length;
          setActive(tabs[next].key);
          buttons.current[next]?.focus({ preventScroll: true });
        }}>{tab.label}</button>)}
    </div>
    <div role="tabpanel" id={`${id}-measurements-panel`} aria-labelledby={`${id}-measurements-tab`} hidden={active !== "measurements"} tabIndex={0}>
      {active === "measurements" && children}
    </div>
    <div role="tabpanel" id={`${id}-history-panel`} aria-labelledby={`${id}-history-tab`} hidden={active !== "history"} tabIndex={0}>
      {visited.history && history}
    </div>
    <div role="tabpanel" id={`${id}-management-panel`} aria-labelledby={`${id}-management-tab`} hidden={active !== "management"} tabIndex={0}>
      {visited.management && management}
    </div>
  </>;
}
