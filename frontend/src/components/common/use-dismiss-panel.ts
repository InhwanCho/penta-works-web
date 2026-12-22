"use client";
import { useEffect, type RefObject } from "react";

export function useDismissPanel(
  panel: RefObject<HTMLElement | null>,
  trigger?: RefObject<HTMLButtonElement | null>,
  close?: () => void,
) {
  useEffect(() => {
    const dismiss = (event: Event) => {
      const element = panel.current;
      if (!element || element.hidden || (element instanceof HTMLDetailsElement && !element.open)) return;
      const key = event instanceof KeyboardEvent ? event.key : null;
      if (key === "Escape" ? event.type !== "keydown" : event.type === "keydown") return;
      if (key === "Escape") {
        if (event.defaultPrevented) return;
        (trigger?.current ?? element.querySelector("summary"))?.focus();
      } else {
        if (key && key !== "Tab") return;
        const path = event.composedPath();
        if (path.includes(element) || (trigger?.current && path.includes(trigger.current))) return;
      }
      if (close) close();
      else if (element instanceof HTMLDetailsElement) element.open = false;
    };
    // Wait for click so collapsing inline content cannot move the target before pointerup.
    document.addEventListener("click", dismiss, true);
    document.addEventListener("keydown", dismiss);
    document.addEventListener("keyup", dismiss);
    return () => {
      document.removeEventListener("click", dismiss, true);
      document.removeEventListener("keydown", dismiss);
      document.removeEventListener("keyup", dismiss);
    };
  }, [panel, trigger, close]);
}
