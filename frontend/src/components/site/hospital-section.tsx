"use client";
import Collapsible from "@/components/common/collapsible";
import { useMobileWorkspace } from "@/hooks/use-mobile-workspace";
import { useEffect, useState, type ReactNode } from "react";

/** Shared disclosure; selected sections can be expanded by default on every screen. */
export default function HospitalSection({ title, anchor, children, allScreens = false, defaultOpen = false, lazy = false }: { title: string; anchor: string; children: ReactNode; allScreens?: boolean; lazy?: boolean; defaultOpen?: boolean }) {
  const mobile = useMobileWorkspace();
  const [open, setOpen] = useState(defaultOpen);
  useEffect(() => {
    const reveal = () => { if (window.location.hash === `#${anchor}`) setOpen(true); };
    reveal();
    window.addEventListener("hashchange", reveal);
    return () => window.removeEventListener("hashchange", reveal);
  }, [anchor]);
  return <section className={`hospital-mobile-section${allScreens ? " hospital-always-section" : ""}`}>
    <button type="button" className="hospital-section-toggle" aria-expanded={open} aria-controls={`section-${anchor}`} onClick={() => setOpen(!open)}>
      <span>{title}</span><svg className="hospital-section-chevron" viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m6 9 6 6 6-6" /></svg>
    </button>
    <Collapsible unmountOnClose={lazy} id={`section-${anchor}`} className="hospital-section-content" open={open || (!allScreens && !mobile)}>{children}</Collapsible>
  </section>;
}
