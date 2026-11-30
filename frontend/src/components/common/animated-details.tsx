"use client";

import { forwardRef, useEffect, useImperativeHandle, useRef, type ComponentPropsWithoutRef } from "react";
import { transitionHeight } from "@/lib/height-transition";

/** Keep native summary keyboard behavior, while animating both opening and closing. */
const AnimatedDetails = forwardRef<HTMLDetailsElement, ComponentPropsWithoutRef<"details">>(function AnimatedDetails({ onClick, onToggle, children, ...props }, forwardedRef) {
  const ref = useRef<HTMLDetailsElement>(null);
  const running = useRef<{ open: boolean; cancel: () => void } | null>(null);
  useImperativeHandle(forwardedRef, () => ref.current!, []);
  useEffect(() => () => running.current?.cancel(), []);
  return <details {...props} ref={ref} onToggle={event => {
    // Date selection or Escape can close an inline calendar during its opening animation.
    if (!event.currentTarget.open && running.current) {
      running.current.cancel();
      running.current = null;
    }
    onToggle?.(event);
  }} onClick={event => {
    onClick?.(event);
    if (event.defaultPrevented || !(event.target instanceof Element)) return;
    const element = event.currentTarget;
    const summary = event.target.closest("summary");
    if (!summary || summary.parentElement !== element) return;
    // Links and help/menu buttons inside the header retain their own actions.
    if (event.target.closest("a,button,input,select,textarea")) return;
    event.preventDefault();
    const open = !(running.current?.open ?? element.open);
    const from = element.getBoundingClientRect().height;
    running.current?.cancel();
    running.current = null;
    element.open = open;
    const to = element.getBoundingClientRect().height;
    // Leave content present until the closing transition has finished.
    element.open = true;
    const cancel = transitionHeight(element, from, to, () => { element.open = open; running.current = null; });
    running.current = cancel ? { open, cancel } : null;
  }}>{children}</details>;
});

export default AnimatedDetails;
