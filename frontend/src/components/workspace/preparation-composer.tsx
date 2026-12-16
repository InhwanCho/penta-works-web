"use client";
import { createPortal, flushSync } from "react-dom";
import { useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { apiFetch } from "@/lib/api";
import HospitalPicker from "./hospital-picker";
import WorkspaceDrawer from "./workspace-drawer";
import { errorText, type Hospital } from "./workspace-data";

export default function PreparationComposer({ sites }: { sites: Hospital[] }) {
  const [open, setOpen] = useState(false);
  const [siteId, setSiteId] = useState("");
  const [items, setItems] = useState([""]);
  const itemInputs = useRef<(HTMLInputElement | null)[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const lock = useRef(false);
  const trigger = useRef<HTMLButtonElement>(null);
  const qc = useQueryClient();
  const filled = items.filter(item => item.trim().replace(/^(?:[-*+] +|• *|-$)/, "").trim());
  function replaceItems(index: number, count: number, values: string[], focusIndex: number) {
    // Keep focus within the keyboard gesture so mobile keyboards stay open.
    flushSync(() => setItems(current => [
      ...current.slice(0, index), ...values, ...current.slice(index + count),
    ]));
    itemInputs.current[focusIndex]?.focus();
  }
  function removeItem(index: number) {
    replaceItems(index, 1, items.length === 1 ? [""] : [], Math.max(0, index - 1));
  }

  return <>
    <button ref={trigger} type="button" className="overview-preparation-write" aria-label="방문 전 확인사항 작성" title="방문 전 확인사항 작성" aria-haspopup="dialog" onClick={event => { event.preventDefault(); event.stopPropagation(); setError(""); setOpen(true); }}>
      <svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d="M12 4H5a2 2 0 0 0-2 2v13a2 2 0 0 0 2 2h13a2 2 0 0 0 2-2v-7M9 15l1-4 9-9 3 3-9 9z" />
      </svg>
    </button>
    {open && createPortal(<WorkspaceDrawer className="preparation-composer-dialog" title="방문 전 확인사항 작성" onClose={() => { if (!lock.current) setOpen(false); }}>
      <form className="work-form prep-form" onSubmit={async event => {
        event.preventDefault();
        if (lock.current) return;
        const content = filled.join("\n");
        if (!siteId || !filled.length) { setError("병원과 확인사항을 입력해주세요."); return; }
        lock.current = true; setBusy(true); setError("");
        try {
          await apiFetch("/workspace/preparations", { method: "POST", body: JSON.stringify({ siteId, content: content.trim() }) });
          await qc.invalidateQueries({ queryKey: ["workspace-planning"] });
          setOpen(false); setSiteId(""); setItems([""]);
        } catch (cause) { setError(errorText(cause)); }
        finally { lock.current = false; setBusy(false); }
      }}>
        <fieldset disabled={busy} className="grid gap-4">
          <div className="prep-site"><p>병원</p><HospitalPicker sites={sites} value={siteId} onChange={setSiteId} /></div>
          <div role="group" aria-label="확인사항">
            <p className="prep-label">확인사항 <span aria-live="polite">{filled.length}건</span></p>
            <ul className="prep-items">
              {items.map((item, index) => (
                <li key={index}>
                  <input
                    ref={node => { itemInputs.current[index] = node; }}
                    enterKeyHint="next"
                    aria-label={`확인사항 ${index + 1}`}
                    placeholder={index === 0 ? "확인할 내용을 입력하세요" : undefined}
                    value={item}
                    onChange={event => {
                      const value = event.target.value.replace(/^[-*+] +/, "");
                      setItems(current => current.map((text, i) => i === index ? value : text));
                    }}
                    onKeyDown={event => {
                      if (event.nativeEvent.isComposing || event.keyCode === 229) return;
                      if (event.key === "Enter") {
                        event.preventDefault();
                        const { selectionStart, selectionEnd } = event.currentTarget;
                        replaceItems(index, 1, [item.slice(0, selectionStart ?? item.length), item.slice(selectionEnd ?? item.length)], index + 1);
                      } else if (event.key === "Backspace" && !item && items.length > 1) {
                        event.preventDefault();
                        removeItem(index);
                      }
                    }}
                    onPaste={event => {
                      const pasted = event.clipboardData.getData("text").split(/\r\n|[\r\n]/)
                        .map(line => line.replace(/^\s*(?:[-*+] +|•\s*)/, ""));
                      if (pasted.length < 2) return;
                      event.preventDefault();
                      const { selectionStart, selectionEnd } = event.currentTarget;
                      pasted[0] = item.slice(0, selectionStart ?? item.length) + pasted[0];
                      pasted[pasted.length - 1] += item.slice(selectionEnd ?? item.length);
                      replaceItems(index, 1, pasted, index + pasted.length - 1);
                    }}
                  />
                  <button type="button" className="prep-remove" aria-label={`확인사항 ${index + 1} 삭제`} onClick={() => removeItem(index)}>
                    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18" /></svg>
                  </button>
                </li>
              ))}
            </ul>
            <div className="prep-tools">
              <button type="button" onClick={() => replaceItems(items.length, 0, [""], items.length)}>＋ 항목 추가</button>
              <span>여러 줄을 붙여넣으면 항목별로 나뉩니다.</span>
            </div>
          </div>
          {error && <p role="alert" className="work-error">{error}</p>}
          <div className="work-form-actions"><button type="button" className="work-secondary" onClick={() => setOpen(false)}>취소</button><button type="submit" className="work-primary">{busy ? "저장 중…" : "저장"}</button></div>
        </fieldset>
      </form>
    </WorkspaceDrawer>, trigger.current!.closest(".workspace-frame")!)}
  </>;
}
