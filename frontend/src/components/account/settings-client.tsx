"use client";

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

export default function SettingsClient() {
  const { session, isAdmin, isLoading } = useAuth();
  const meetingAccess = useMeetingAccess();
  const { theme, setTheme, isLargeText, toggleLargeText } = useTheme();
  const company = useQuery({
    queryKey: ["settings-company", session?.id],
    queryFn: () => apiFetch<{ name: string }>("/admin/accounts/company"),
    enabled: !!session && isAdmin,
  });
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
  return (
    <main className="work-page settings-page">
      <h1>설정</h1>
      <Link href="/account" className="settings-account settings-link work-panel">
        <span className="settings-avatar" aria-hidden="true">{session.name.slice(0, 1)}</span>
        <span className="settings-account-details">
          <span className="settings-identity">
            <strong>{session.name}</strong>
            <small>{company.data?.name ? `${company.data.name} · ` : ""}{role}</small>
          </span>
          <small>{session.email}</small>
        </span>
        <span className="settings-account-action">내 정보 · 비밀번호 관리</span>
        <ChevronRightIcon />
      </Link>

      <div className="settings-columns">
        <div className="settings-column">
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
              <span aria-hidden="true" className="reference-switch-track"><span /></span>
            </button>
          </section>
          <section className="work-panel settings-section">
            <h2>알림</h2>
            <SettingsLink href="/baselines" title="도착한 알림" description="알림 확인과 일시 중지" />
            <SettingsLink href="/baselines?view=settings" title="알림 설정" description="병원별 기준과 수신 시간, 반복 주기" />
          </section>
          <CalendarConnection userId={session.id} />
          {(session.role === "SUPER_ADMIN" || session.role === "PLATFORM_ADMIN") && (
            <section className="work-panel settings-section">
              <SettingsLink href="/settings/calendar-history" title="캘린더 변경 이력·복구" description="삭제한 일정과 업무기록 찾기 · 변경 전후 비교" />
            </section>
          )}
        </div>
        <div className="settings-column">
          {(isAdmin || meetingAccess.data?.allowed) && (
            <section className="work-panel settings-section settings-work">
              <h2>업무 및 관리</h2>
              {meetingAccess.data?.allowed && (
                <SettingsLink href="/meetings" title="회의록" description="지난주 진행 내용과 이번 주 계획" />
              )}
              {isAdmin && (
                <SettingsLink href="/admin" title="관리 설정" description="사용자 초대, 병원과 측정항목 관리, 활동 기록" />
              )}
              {session.role === "PLATFORM_ADMIN" && (
                <SettingsLink href="/companies" title="회사 관리" description="고객 회사 등록과 소속 관리" />
              )}
            </section>
          )}
          <section className="work-panel settings-section">
            <h2>서비스 안내</h2>
            <SettingsLink href="/about" title="MReyes 소개" />
            <SettingsLink href="/terms" title="이용약관" />
            <SettingsLink href="/privacy" title="개인정보 처리방침" />
            <SettingsLink href="/privacy-requests" title="개인정보 요청" description="열람·정정·삭제 요청과 처리 결과" />
          </section>
          <LogoutControls />
        </div>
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
    <Link href={href} className="settings-link">
      <span>
        <strong>{title}</strong>
        {description && <small>{description}</small>}
      </span>
      <ChevronRightIcon />
    </Link>
  );
}
