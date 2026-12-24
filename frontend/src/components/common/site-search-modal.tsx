"use client";
import { useSearchTerm } from "@/hooks/use-search-term";
import { hospitalNameMatcher } from "@/lib/hospital-search";

import XIcon from "@/components/icons/x-icon";
import CircleLoader from "@/components/icons/circle-loader";


import CustomModal from "@/components/common/custom-modal";
import ChevronRightIcon from "@/components/icons/chevron-right-icon";
import SearchIcon from "@/components/icons/search-icon";
import { useModal } from "@/components/provider/modal-provider";
import { apiFetch } from "@/lib/api";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";

type SiteItem = {
  siteDb: string;
  siteSlug: string;
  name: string;
};

function toSlug(siteDb: string) {
  if (/^\d+$/.test(siteDb)) return String(Number(siteDb));
  return siteDb;
}

function norm(s: string) {
  return (s ?? "").trim().toLowerCase();
}

export default function SiteSearchModal() {
  const router = useRouter();
  const { close: closeSearchModal } = useModal("SearchModal");

  const {input,change:setQ,term:q} = useSearchTerm();
  const [items, setItems] = useState<SiteItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const inputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    let mounted = true;

    const run = async () => {
      try {
        setLoading(true);
        setErrorMsg(null);

        const data = await apiFetch<{ siteDb: string; name: string | null }[]>(
          "/sites",
          { cache: "no-store" },
        );

        const mapped: SiteItem[] = data.map((x) => ({
          siteDb: x.siteDb,
          siteSlug: toSlug(x.siteDb),
          name: x.name ?? "",
        }));

        if (!mounted) return;
        setItems(mapped);
      } catch (e) {
        if (!mounted) return;
        setErrorMsg(e instanceof Error ? e.message : "Unknown error");
      } finally {
        if (!mounted) return;
        setLoading(false);
      }
    };

    run();

    return () => {
      mounted = false;
    };
  }, []);

  const rank = useCallback((value: string) => {
    if (loading) return [];
    const query = norm(value);
    const matches = hospitalNameMatcher(query);
    if (!query) return items.slice(0, 30);

    const scored = items
      .map((it) => {
        const name = norm(it.name);

        let score = 0;
        if (name === query) score += 100;
        if (name.startsWith(query)) score += 60;
        if (matches(name)) score += 10;

        return { it, score };
      })
      .filter((x) => x.score > 0)
      .sort((a, b) => b.score - a.score)
      .slice(0, 50)
      .map((x) => x.it);

    return scored;
  }, [items, loading]);
  const results = useMemo(() => rank(q), [rank,q]);

  const goToDashboardAndScroll = (siteSlug: string) => {
    closeSearchModal();

    const qs = new URLSearchParams();
    qs.set("scrollTo", siteSlug);

    router.push(`/?${qs.toString()}`);
  };

  const onSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const first = rank(input)[0];
    if (first) goToDashboardAndScroll(first.siteSlug);
  };

  return (
    <CustomModal id="SearchModal" showCloseButton={false}>
      <div className="flex flex-col">
        {/* Command palette 스타일 검색창 */}
        <form onSubmit={onSubmit} className="border-b border-border dark:border-background-dark-secondary">
          <div className="relative flex items-center">
            <SearchIcon className="text-text-secondary/70 dark:text-text-dark-primary/50 absolute left-4 h-4 w-4 pointer-events-none" />
            <input
              ref={inputRef}
              value={input}
              onChange={(e) => setQ(e.target.value)}
              placeholder="병원명으로 검색..."
              className="w-full border-0 bg-transparent py-4 pr-16 pl-11 text-sm outline-none placeholder:text-text-secondary/70 dark:placeholder:text-text-dark-primary/40 dark:text-text-dark-primary"
              inputMode="search"
              autoComplete="off"
            />
            <button
              type="button"
              onClick={() => closeSearchModal()}
              aria-label="닫기"
              className="text-text-secondary hover:bg-background-tertiary dark:text-text-dark-primary/60 dark:hover:bg-background-dark-secondary x-icon-button absolute right-2 h-11 min-w-11 rounded-lg border border-border px-2 text-xs font-semibold sm:right-3 sm:h-7 sm:min-w-0 sm:rounded sm:px-1.5 sm:text-[11px] dark:border-background-dark-secondary"
            >
              <XIcon className="size-5" />
            </button>
          </div>
        </form>

        <div className="max-h-[60vh] overflow-auto p-2">
          {loading && (
            <div className="text-text-secondary dark:text-text-dark-primary/60 p-6 text-center text-sm"><CircleLoader size="xs" /></div>
          )}

          {!loading && errorMsg && (
            <div className="p-6">
              <div className="text-red-600 dark:text-red-400 text-sm font-semibold">
                오류
              </div>
              <div className="text-text-secondary dark:text-text-dark-primary/60 mt-1 text-xs">
                {errorMsg}
              </div>
            </div>
          )}

          {!loading && !errorMsg && results.length === 0 && (
            <div className="text-text-secondary dark:text-text-dark-primary/60 p-6 text-center text-sm">
              검색 결과가 없습니다.
            </div>
          )}

          {!loading && !errorMsg && results.length > 0 && (
            <ul className="space-y-0.5">
              {results.map((it) => (
                <li key={it.siteDb}>
                  <button
                    type="button"
                    onClick={() => goToDashboardAndScroll(it.siteSlug)}
                    className="group neutral-row-hover flex w-full items-center gap-3 rounded-md px-3 py-2.5 text-left transition-colors"
                  >
                    <span className="text-text-major dark:text-text-dark-primary min-w-0 flex-1 truncate text-sm font-medium">
                      {it.name || "-"}
                    </span>
                    <ChevronRightIcon className="text-text-secondary/40 dark:text-text-dark-primary/30 h-4 w-4 shrink-0 transition-opacity group-hover:opacity-100" />
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>

        <div className="hidden border-t border-border/60 bg-background-primary/50 px-4 py-2.5 text-[11px] text-text-secondary sm:block dark:border-background-dark-secondary/60 dark:bg-background-dark-secondary/30 dark:text-text-dark-primary/60">
          <span className="inline-flex items-center gap-1.5">
            <kbd className="rounded border border-border bg-white px-1.5 py-0.5 text-[10px] font-semibold dark:border-background-dark-secondary dark:bg-background-dark-card">
              ↵
            </kbd>
            선택
          </span>
          <span className="mx-2">·</span>
          <span className="inline-flex items-center gap-1.5">
            <kbd className="rounded border border-border bg-white px-1.5 py-0.5 text-[10px] font-semibold dark:border-background-dark-secondary dark:bg-background-dark-card">
              ESC
            </kbd>
            닫기
          </span>
        </div>
      </div>
    </CustomModal>
  );
}
