"use client";

import { useEffect, useState } from "react";
import { useMobileWorkspace } from "@/hooks/use-mobile-workspace";
import { WorkIcon } from "../workspace/workspace-shell";
import AccountClient from "./account-client";
import ChevronRightIcon from "@/components/icons/chevron-right-icon";
import PageLoader from "@/components/common/page-loader";

import Link from "@/components/common/app-link";
import { useAuth } from "@/components/provider/auth-provider";
import { useTheme } from "@/components/provider/theme-provider";
import { ChoiceGroup } from "@/components/workspace/choice-group";
import CalendarConnection from "./calendar-connection";
import LogoutControls from "./logout-controls";
import { useQuery } from "@tanstack/react-query";
import { apiFetch } from "@/lib/api";
import { useMeetingAccess } from "@/components/workspace/meetings-data";

const categories = [
  "display",
  "notifications",
  "google-calendar",
  "management",
  "service",
  "menu",
] as const;
type Category = (typeof categories)[number];

function initialCategory(): Category {
  if (typeof window === "undefined") return "display";
  if (new URLSearchParams(location.search).has("googleCalendar"))
    return "google-calendar";
  return categories.find((hash) => location.hash === "#" + hash) ?? "display";
}

export default function SettingsClient() {
  const { session, isAdmin, isLoading } = useAuth();
  const meetingAccess = useMeetingAccess();
  const { theme, setTheme, isLargeText, toggleLargeText } = useTheme();
  const company = useQuery({
    queryKey: ["settings-company", session?.id],
    queryFn: () => apiFetch<{ name: string }>("/admin/accounts/company"),
    enabled: !!session && isAdmin,
  });
  const mobile = useMobileWorkspace();
  const [account, setAccount] = useState(false);
  const [category, setCategory] = useState(initialCategory);
  useEffect(() => {
    const restore = () => setCategory(initialCategory());
    restore();
    if (!location.hash) {
      const url = new URL(location.href);
      url.hash = initialCategory();
      window.history.replaceState(null, "", url.href);
    }
    window.addEventListener("popstate", restore);
    window.addEventListener("hashchange", restore);
    return () => {
      window.removeEventListener("popstate", restore);
      window.removeEventListener("hashchange", restore);
    };
  }, []);
  function chooseCategory(next: Category) {
    const url = new URL(window.location.href);
    url.hash = next;
    if (next !== "google-calendar") {
      url.searchParams.delete("googleCalendar");
      url.searchParams.delete("calendarError");
    }
    if (url.href !== window.location.href)
      window.history.pushState(null, "", url.href);
    setCategory(next);
  }
  if (isLoading) return <PageLoader as="main" />;
  if (!session)
    return (
      <main className="work-page">
        <Link href="/login?next=/settings">로그인 후 설정을 이용하세요.</Link>
      </main>
    );
  const role = {
    PLATFORM_ADMIN: "플랫폼 관리자",
    SUPER_ADMIN: "최고관리자",
    ADMIN: "관리자",
    USER: "사용자",
  }[session.role];
  const groups = [
    {
      id: "display" as const,
      label: "화면 설정",
      icon: "monitor",
      body: (
        <section className="work-panel settings-section settings-display">
          <h2>화면 설정</h2>
          <ChoiceGroup
            legend="화면 테마"
            value={theme}
            onChange={(value) => setTheme(value as "light" | "dark" | "system")}
            options={[
              ["light", "밝게"],
              ["dark", "어둡게"],
              ["system", "기기 설정"],
            ]}
          />
          <button
            type="button"
            role="switch"
            aria-checked={isLargeText}
            className="settings-switch"
            onClick={toggleLargeText}
          >
            <strong>큰 글씨</strong>
            <span
              aria-hidden="true"
              className="reference-switch-track"
            >
              <span />
            </span>
          </button>
        </section>
      ),
    },
    {
      id: "notifications" as const,
      label: "알림",
      icon: "bell",
      body: (
        <section className="work-panel settings-section">
          <h2>알림</h2>
          <SettingsLink
            href="/baselines"
            title="도착한 알림"
            description="알림 확인과 일시 중지"
          />
          <SettingsLink
            href="/baselines?view=settings"
            title="알림 설정"
            description="병원별 기준과 수신 시간, 반복 주기"
          />
        </section>
      ),
    },
    {
      id: "google-calendar" as const,
      label: "캘린더 연동",
      icon: "calendar",
      body: (
        <>
          <CalendarConnection userId={session.id} />
          {(session.role === "SUPER_ADMIN" ||
            session.role === "PLATFORM_ADMIN") && (
            <section className="work-panel settings-section">
              <SettingsLink
                href="/settings/calendar-history"
                title="캘린더 변경 이력·복구"
                description="삭제한 일정과 업무기록 찾기 · 변경 전후 비교"
              />
            </section>
          )}
        </>
      ),
    },
    {
      id: "management" as const,
      label: "업무 및 관리",
      icon: "record",
      hidden: !isAdmin && !meetingAccess.data?.allowed,
      body: (
        <section className="work-panel settings-section settings-work">
          <h2>업무 및 관리</h2>
          {meetingAccess.data?.allowed && (
            <SettingsLink
              href="/meetings"
              title="회의록"
              description="지난주 진행 내용과 이번 주 계획"
            />
          )}
          {isAdmin && (
            <SettingsLink
              href="/admin"
              title="관리 설정"
              description="사용자 초대, 병원과 측정항목 관리, 활동 기록"
            />
          )}
          {session.role === "PLATFORM_ADMIN" && (
            <SettingsLink
              href="/companies"
              title="회사 관리"
              description="고객 회사 등록과 소속 관리"
            />
          )}
        </section>
      ),
    },
    {
      id: "service" as const,
      label: "서비스 안내",
      icon: "info",
      body: (
        <section className="work-panel settings-section">
          <h2>서비스 안내</h2>
          <SettingsLink
            href="/about"
            title="MReyes 소개"
          />
          <SettingsLink
            href="/terms"
            title="이용약관"
          />
          <SettingsLink
            href="/privacy"
            title="개인정보 처리방침"
          />
          <SettingsLink
            href="/privacy-requests"
            title="개인정보 요청"
            description="열람·정정·삭제 요청과 처리 결과"
          />
        </section>
      ),
    },
  ].filter((group) => !group.hidden);
  const active =
    groups.find((g) => g.id === category) ?? (mobile ? undefined : groups[0]);
  return (
    <main className="work-page settings-page">
      <h1>설정</h1>
      <button
        onClick={() => setAccount(true)}
        className="settings-account settings-link work-panel"
      >
        <span
          className="settings-avatar"
          aria-hidden="true"
        >
          {session.name.slice(0, 1)}
        </span>
        <span className="settings-account-details">
          <span className="settings-identity">
            <strong>{session.name}</strong>
            <small>
              {company.data?.name ? `${company.data.name} · ` : ""}
              {role}
            </small>
          </span>
          <small>{session.email}</small>
        </span>
        <span className="settings-account-action">내 정보 · 비밀번호 관리</span>
        <ChevronRightIcon />
      </button>

      {account && (
        <AccountClient
          onClose={() => setAccount(false)}
          company={company.data?.name}
          role={role}
        />
      )}
      <div className="preferences">
        <div className="pref-menu">
          {groups.map((group) => (
            <div key={group.label}>
              <button
                className="pref-tab"
                aria-expanded={active === group}
                onClick={() =>
                  chooseCategory(mobile && active === group ? "menu" : group.id)
                }
              >
                <WorkIcon name={group.icon} />
                {group.label}
                <ChevronRightIcon />
              </button>
              {mobile && active === group && (
                <div className="pref-body">{group.body}</div>
              )}
            </div>
          ))}
          <LogoutControls />
        </div>
        {!mobile && (
          <div
            className="pref-body"
            key={active?.label}
          >
            {active?.body}
          </div>
        )}
      </div>
    </main>
  );
}

function SettingsLink({
  href,
  title,
  description,
}: {
  href: string;
  title: string;
  description?: string;
}) {
  return (
    <Link
      href={href}
      className="settings-link"
    >
      <span>
        <strong>{title}</strong>
        {description && <small>{description}</small>}
      </span>
      <ChevronRightIcon />
    </Link>
  );
}
