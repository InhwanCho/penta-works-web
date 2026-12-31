"use client";
import CircleLoader from "@/components/icons/circle-loader";
import { useSearchTerm } from "@/hooks/use-search-term";
import { hospitalNameMatcher } from "@/lib/hospital-search";
import { useForegroundLocation } from "@/components/provider/foreground-location";
import XIcon from "@/components/icons/x-icon";
import ChevronDownIcon from "@/components/icons/chevron-down-icon";
import { Fragment, useEffect, useId, useRef, useState } from "react";
import type { Hospital } from "./workspace-data";
type Location = Pick<GeolocationCoordinates, "latitude" | "longitude">;

function distanceMeters(origin: Location, site: Hospital) {
  const { latitude, longitude } = site;
  if (latitude == null || longitude == null) return Infinity;
  const radians = Math.PI / 180;
  const latDelta = (latitude - origin.latitude) * radians;
  const lonDelta = (longitude - origin.longitude) * radians;
  const a = Math.sin(latDelta / 2) ** 2 +
    Math.cos(origin.latitude * radians) * Math.cos(latitude * radians) * Math.sin(lonDelta / 2) ** 2;
  return 12_742_000 * Math.asin(Math.sqrt(Math.min(1, a)));
}

export default function HospitalPicker({
  sites,
  value,
  onChange,
  optional = false,
}: {
  sites: Hospital[];
  value: string;
  onChange: (id: string) => void;
  optional?: boolean;
}) {
  const [open, setOpen] = useState(false),
    [active, setActive] = useState(-1);
  const {input:query,change:setQuery,term,submit} = useSearchTerm();
  const [mobile, setMobile] = useState(false);
  const [askingAgain, setAskingAgain] = useState(false);
  const { consent, decline, location, pending, message, refresh } = useForegroundLocation();
  useEffect(() => { setActive(-1); }, [location]);
  const id = useId(),
    input = useRef<HTMLInputElement>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const node = dialog.current;
    if (!open) { node?.close(); return; }
    const previous = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    node?.showModal();
    node?.focus({ preventScroll: true });
    return () => { node?.close(); document.body.style.overflow = previous; };
  }, [open]);
  function close() {
    dialog.current?.close();
    setOpen(false);
    setQuery("");
    setActive(-1);
  }
  const matches = hospitalNameMatcher(term);
  const pendingSearch = query.trim() !== term;
  const filtered = pendingSearch ? [] : sites.filter(s => matches(s.name || s.siteDb));
  const nearby = location && !query
    ? sites.map(site => ({ site, meters: distanceMeters(location, site) }))
        .filter(item => item.meters <= 2000)
        .sort((a, b) => a.meters - b.meters)
    : [];
  const distances = new Map(nearby.map(({ site, meters }) => [site.siteDb, meters]));
  const regular = optional && !query.trim()
    ? [{ siteDb: "", name: "병원과 관계없는 업무·일정" }, ...filtered]
    : filtered;
  const options = [...nearby.map(item => item.site), ...regular.filter(site => !distances.has(site.siteDb))];
  function choose(v: string) {
    close();
    onChange(v);
  }
  return (
    <div
      className="work-hospital-picker"
    >
      <button
        type="button"
        className="work-input work-picker-trigger"
        aria-label="병원 선택"
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-controls={`${id}-dialog`}
        onClick={(e) => {
          e.preventDefault();
          setMobile(window.matchMedia("(max-width: 767px), (pointer: coarse)").matches);
          setAskingAgain(false);
          setOpen(!open);
          setQuery("");
          setActive(-1);
        }}
      >
        <span className="work-picker-label">{sites.find((s) => s.siteDb === value)?.name ||
          (optional ? "병원과 관계없는 업무·일정" : "병원을 선택해주세요")}</span>
        <ChevronDownIcon className="work-picker-chevron" />
      </button>
      <dialog id={`${id}-dialog`} ref={dialog} tabIndex={-1} className="work-picker-panel work-picker-dialog" aria-label="병원 선택" data-ptr-ignore
        onCancel={(e) => { e.preventDefault(); close(); }}
        onClose={() => setOpen(false)}
        onClick={(e) => { if(e.target !== e.currentTarget) return; const b=e.currentTarget.getBoundingClientRect(); if(e.clientX<b.left || e.clientX>b.right || e.clientY<b.top || e.clientY>b.bottom) close(); }}>
        {open && <>
          <div className="work-section picker-heading"><h2>병원 선택</h2><button type="button" className="x-icon-button" aria-label="병원 선택 닫기" onClick={(e) => { e.preventDefault(); e.stopPropagation(); close(); }}><XIcon className="size-6" /></button></div>
          <input
            ref={input}
            className="work-input"
            placeholder="병원명 검색"
            aria-label="병원명 검색"
            role="combobox"
            aria-expanded="true"
            aria-controls={id}
            aria-activedescendant={
              options[active] ? `${id}-${active}` : undefined
            }
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setActive(-1);
            }}
            onKeyDown={(e) => {
              if (e.nativeEvent.isComposing) return;
              if (e.key === "Escape") {
                e.preventDefault();
                close();
              }
              if (e.key === "ArrowDown" || e.key === "ArrowUp") {
                e.preventDefault();
                setActive((i) =>
                  Math.max(
                    0,
                    Math.min(
                      options.length - 1,
                      i + (e.key === "ArrowDown" ? 1 : -1),
                    ),
                  ),
                );
              }
              if (e.key === "Enter") {
                e.preventDefault();
                if (query.trim() !== term) { submit(); return; }
                if (options[active]) choose(options[active].siteDb);
              }
            }}
          />
          {mobile && (consent === null || askingAgain) ? (
            <div className="py-3 text-sm" role="group" aria-label="위치 사용 동의">
              <p className="font-semibold">가까운 병원을 먼저 보여드릴까요?</p>
              <p className="mt-1 text-xs leading-5 text-text-secondary">
                현재 위치를 한 번 확인해 반경 2km 이내 병원을 거리순으로 표시합니다.
                동의하지 않아도 이름으로 검색할 수 있어요.
              </p>
              <div className="mt-3 flex gap-2">
                <button type="button" className="min-h-11 flex-1 rounded-lg border border-current/20"
                  onClick={() => { setAskingAgain(false); decline(); }}>비동의</button>
                <button type="button" className="min-h-11 flex-1 rounded-lg bg-neutral-800 font-semibold text-white dark:bg-neutral-100 dark:text-neutral-900"
                  onClick={() => { setAskingAgain(false); refresh(); }}>동의</button>
              </div>
            </div>
          ) : (
            <div className="flex items-center justify-between gap-2 text-xs text-text-secondary">
              {pending ? <CircleLoader size="s" inline label="위치 확인 중" /> : <span role="status">{message}</span>}
              <button type="button" disabled={pending}
                onClick={() => mobile && consent === false ? setAskingAgain(true) : refresh()}
                className="min-h-11 shrink-0 px-2 font-semibold underline underline-offset-4 disabled:opacity-50">
                {mobile && consent === false ? "가까운 병원 찾기" : "현재 위치 새로고침"}
              </button>
            </div>
          )}
          <ul
            id={id}
            role="listbox"
            aria-label="병원 목록"
          >
            {options.map((s, i) => {
              const meters = distances.get(s.siteDb);
              return <Fragment key={s.siteDb}>
              {nearby.length > 0 && (i === 0 || i === nearby.length) && (
                <li role="presentation" className="px-3 pt-3 pb-1 text-xs font-bold text-text-secondary">
                  {i === 0 ? "가까운 병원 · 2km 이내" : "그 외 선택 항목"}
                </li>
              )}
              <li
                id={`${id}-${i}`}
                role="option"
                aria-selected={s.siteDb === value}
                className={active === i ? "active" : ""}
              >
                <button
                  type="button"
                  onClick={(e) => { e.preventDefault(); e.stopPropagation(); choose(s.siteDb); }}
                >
                  <span className="flex items-center justify-between gap-2">
                    <span>{s.name || s.siteDb}{s.siteDb === value ? " ✓" : ""}</span>
                    {meters !== undefined && <strong className="shrink-0 text-sm text-sky-700 dark:text-sky-300">
                      {meters < 1000 ? Math.round(meters) + "m" : (meters / 1000).toFixed(1) + "km"}
                    </strong>}
                  </span>
                </button>
              </li>
              </Fragment>;
            })}
            {!options.length && (
              <li className="work-hint">{pendingSearch ? <CircleLoader size="s" inline label="병원 검색 중" /> : "검색 결과가 없습니다."}</li>
            )}
          </ul>
        </>}
      </dialog>
    </div>
  );
}
