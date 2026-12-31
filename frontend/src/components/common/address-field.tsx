"use client";
import CircleLoader from "@/components/icons/circle-loader";

import { useEffect, useId, useRef, useState } from "react";

export type AddressCodes = { bcode: string; sigunguCode: string; roadnameCode: string; buildingCode: string };
type PostcodeResult = AddressCodes & { address: string; roadAddress: string; jibunAddress: string; userSelectedType: "R" | "J" };
type Postcode = new (options: {
  oncomplete: (result: PostcodeResult) => void;
  width: string;
  height: string;
}) => { embed: (container: HTMLElement) => void };

const POSTCODE_SCRIPT = "https://t1.kakaocdn.net/mapjsapi/bundle/postcode/prod/postcode.v2.js";
let postcodeLoading: Promise<Postcode> | undefined;

function loadPostcode() {
  const kakao = () => (window as Window & { kakao?: { Postcode?: Postcode } }).kakao?.Postcode;
  const existing = kakao();
  if (existing) return Promise.resolve(existing);

  postcodeLoading ??= new Promise<Postcode>((resolve, reject) => {
    const script = document.createElement("script");
    script.src = POSTCODE_SCRIPT;
    script.async = true;
    const fail = () => {
      script.remove();
      reject(new Error("Postcode widget unavailable"));
    };
    script.onload = () => {
      const postcode = kakao();
      if (postcode) resolve(postcode);
      else fail();
    };
    script.onerror = fail;
    document.head.append(script);
  }).catch(error => {
    postcodeLoading = undefined;
    throw error;
  });

  return postcodeLoading;
}

export default function AddressField({ value, onChange, detail, onDetailChange, inputClassName, className }: {
  value: string;
  onChange: (address: string, codes: AddressCodes) => void;
  detail: string;
  onDetailChange: (detail: string) => void;
  inputClassName: string;
  className?: string;
}) {
  const id = useId();
  const container = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const change = useRef(onChange);
  const changeDetail = useRef(onDetailChange);
  const [open, setOpen] = useState(false);
  const [state, setState] = useState<"loading" | "ready" | "error">("loading");

  useEffect(() => { change.current = onChange; changeDetail.current = onDetailChange; }, [onChange, onDetailChange]);

  useEffect(() => {
    if (!open || !container.current) return;
    const element = container.current;
    let active = true;

    void loadPostcode().then(PostcodeWidget => {
      if (!active) return;
      new PostcodeWidget({
        width: "100%",
        height: "100%",
        oncomplete: result => {
          if (!active) return;
          const { bcode, sigunguCode, roadnameCode, buildingCode } = result;
          change.current(result.roadAddress || result.address, { bcode, sigunguCode, roadnameCode, buildingCode });
          changeDetail.current("");
          setOpen(false);
          input.current?.focus();
        },
      }).embed(element);
      setState("ready");
    }).catch(() => { if (active) setState("error"); });

    return () => {
      active = false;
      element.replaceChildren();
    };
  }, [open]);

  return (
    <div className={className}>
      <label htmlFor={id}>기본주소</label>
      <div className="mt-1.5 flex items-center gap-2">
        <input id={id} ref={input} className={`${inputClassName} min-w-0`} maxLength={255} value={value}
          placeholder="주소를 검색해 선택하세요" readOnly />
        <button type="button" className="work-secondary shrink-0 whitespace-nowrap"
          aria-expanded={open} aria-controls={open ? `${id}-search` : undefined}
          onClick={() => {
            if (!open) setState("loading");
            setOpen(!open);
          }}>
          {open ? "검색 닫기" : "주소 검색"}
        </button>
      </div>
      {open && <div id={`${id}-search`} className="mt-2">
        {state === "loading" && <CircleLoader size="m" label="주소 검색을 불러오는 중" />}
        {state === "error" && <p role="alert" className="work-error">주소 검색을 불러오지 못했습니다. 검색을 닫고 다시 열어주세요.</p>}
        <div ref={container} className={state === "error" ? "hidden" : "h-[22rem] max-h-[55dvh] overflow-hidden rounded-lg border"} />
      </div>}
      <label className="mt-3 block" htmlFor={`${id}-detail`}>상세주소 (선택)</label>
      <input id={`${id}-detail`} className={`${inputClassName} mt-1.5`} value={detail} maxLength={255}
        disabled={!value} placeholder="층, 호수 등" onChange={event => onDetailChange(event.target.value)} />
    </div>
  );
}
