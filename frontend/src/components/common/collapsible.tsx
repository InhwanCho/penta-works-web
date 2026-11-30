"use client";

import { useEffect, useLayoutEffect, useRef, useState, type ComponentPropsWithoutRef } from "react";
import { transitionHeight } from "@/lib/height-transition";

/** Button-controlled cards stay mounted, preserving edits while their height changes. */
export default function Collapsible({ open, unmountOnClose = false, children, ...props }: ComponentPropsWithoutRef<"div"> & { open: boolean; unmountOnClose?: boolean }) {
  const [present, setPresent] = useState(open);
  const ref = useRef<HTMLDivElement>(null);
  const initialOpen = useRef(open);
  const previousOpen = useRef(open);
  const cancel = useRef<(() => void) | null>(null);
  useLayoutEffect(() => {
    const element = ref.current;
    if (!element || previousOpen.current === open) return;
    previousOpen.current = open;
    if (open && unmountOnClose) setPresent(true);
    const from = element.getBoundingClientRect().height;
    cancel.current?.();
    element.hidden = false;
    const to = open ? element.getBoundingClientRect().height : 0;
    cancel.current = transitionHeight(element, from, to, () => { element.hidden = !open; if (!open && unmountOnClose) setPresent(false); });
  }, [open, unmountOnClose]);
  useEffect(() => () => cancel.current?.(), []);
  return <div {...props} ref={ref} data-collapsible hidden={!initialOpen.current} inert={!open}>{!unmountOnClose || open || present ? children : null}</div>;
}
