"use client";
import { useEffect, useState } from "react";

export function useSearchTerm(onApply?: () => void) {
  const [input, setInput] = useState("");
  const [term, setTerm] = useState("");
  const next = input.trim();

  useEffect(() => {
    if (next === term) return;
    const timer = window.setTimeout(() => {
      setTerm(next);
      onApply?.();
    }, 250);
    return () => window.clearTimeout(timer);
  }, [next, term, onApply]);

  function change(value: string) {
    setInput(value);
    if (!value.trim() && term) {
      setTerm("");
      onApply?.();
    }
  }
  function submit() {
    setTerm(next);
    onApply?.();
  }
  return { input, term, change, submit };
}
