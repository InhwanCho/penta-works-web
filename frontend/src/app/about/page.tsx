import GuideNav from "@/components/legal/guide-nav";
import type { Metadata } from "next";
import AboutImage from "@/components/common/about-image";

export const metadata: Metadata = {
  title: "서비스 소개",
  description:
    "병원 장비 모니터링부터 업무기록, 점검과 팀 일정까지. MReyes로 현장 업무를 한곳에서 관리하세요.",
  alternates: { canonical: "/about" },
};
const features = [
  [
    "01",
    "장비 모니터링",
    "병원별 측정값과 수집 상태를 한 화면에서 확인하고, 변화는 그래프로 살펴보세요.",
  ],
  [
    "02",
    "알림 관리",
    "병원과 항목별 알림 기준을 설정하고, 도착한 알림과 처리 기록을 확인하세요.",
  ],
  [
    "03",
    "업무기록",
    "현장의 증상과 조치 내용, 교체 부품과 사진을 기록해 다음 방문에 활용하세요.",
  ],
  [
    "04",
    "점검 관리",
    "다가오는 일정과 방문 전 확인사항을 함께 살피고, 점검 예정일을 달력에서 조정하세요.",
  ],
  [
    "05",
    "팀 일정",
    "간단한 일정은 메모로, 자세한 현장 내용은 업무기록으로 남기고 달력에서 함께 확인하세요.",
  ],
  [
    "06",
    "구글캘린더 연동",
    "업무기록·일정·점검 기한을 전용 캘린더에 반영하고, 설정에서 연동 상태를 확인하세요.",
  ],
  [
    "07",
    "병원 정비이력",
    "측정값과 정비이력, 병원 정보를 탭으로 나누어 확인하고 이전 작업을 다음 방문에 활용하세요.",
  ],
  [
    "08",
    "회의록",
    "지난주 진행 내용과 주요 이슈, 다음 업무를 정리하고 제목·내용·작성자로 회의록을 찾아보세요.",
  ],
];
export default function AboutPage() {
  return (
    <main className="guide">
      <div className="guide-inner">
        <GuideNav />
        <header className="guide-intro">
          <div>
            <small>MReyes · 엠알아이즈</small>
            <h1>
              병원 장비 관리부터
              <br /> <span>현장 기록까지</span>
            </h1>
            <p>
              병원별 측정값과 방문 일정을 한눈에 확인하고, 현장에서 남긴 사진과
              정비 기록을 다음 점검에 활용하세요.
            </p>
            <a href="#service-screens">주요 기능 살펴보기 ↓</a>
          </div>
          <div className="guide-preview">
            <AboutImage
              src="/images/about/monitoring-desktop.png"
              alt="병원별 장비 측정값과 기준 이탈을 보여주는 모니터링 화면 예시"
              width={1280}
              height={840}
              priority
              unoptimized
            />
            <AboutImage
              src="/images/about/overview-mobile.png"
              alt="모바일 업무 현황 달력 예시"
              width={390}
              height={844}
              priority
              unoptimized
            />
          </div>
        </header>
        <section id="service-screens">
          <h2>주요 기능</h2>
          <div className="guide-features">
            {features.map(([n, title, text]) => (
              <article key={n}>
                <small>{n}</small>
                <h3>{title}</h3>
                <p>{text}</p>
              </article>
            ))}
          </div>
        </section>
        <section>
          <h2>모바일 화면</h2>
          <p>병원과 일정, 측정값은 예시입니다.</p>
          <div className="guide-shots">
            {[
              ["monitoring-mobile-hd", "모니터링"],
              ["overview-mobile", "업무 현황"],
              ["hospitals", "병원 · 장비"],
            ].map(([image, label]) => (
              <figure key={image}>
                <figcaption>{label}</figcaption>
                <AboutImage
                  src={"/images/about/" + image + ".png"}
                  alt={label + " 모바일 화면 예시"}
                  width={390}
                  height={844}
                  unoptimized
                />
              </figure>
            ))}
          </div>
        </section>
        <section>
          <h2>시작하기</h2>
          <p>
            회사 관리자가 보낸 초대 이메일에서 가입한 뒤 로그인하면 담당 병원과
            일정을 확인할 수 있습니다.
          </p>
        </section>
        <section>
          <h2>자주 묻는 질문</h2>
          <div className="guide-faq">
            {[
              [
                "휴대폰에서도 사용할 수 있나요?",
                "네. 휴대폰과 태블릿, PC의 웹 브라우저에서 이용할 수 있습니다.",
              ],
              [
                "모든 병원의 정보를 볼 수 있나요?",
                "회사와 사용자에게 부여된 권한에 따라 접근할 수 있는 병원과 정보가 달라집니다.",
              ],
              [
                "구글캘린더는 꼭 연결해야 하나요?",
                "선택 사항입니다. 연결하면 접근 권한이 있는 업무기록·일정·점검 기한을 MReyes 전용 캘린더에 반영합니다. 기존 개인 캘린더의 일정을 가져오지는 않으며, 설정에서 해제할 수 있습니다.",
              ],
              [
                "서비스 문의는 어디로 하나요?",
                "ihcho@pentaworks.net으로 문의해 주세요.",
              ],
            ].map(([q, a]) => (
              <details key={q}>
                <summary>{q}</summary>
                <p>{a}</p>
              </details>
            ))}
          </div>
        </section>
        <a href="mailto:ihcho@pentaworks.net">
          서비스 문의 · ihcho@pentaworks.net ↗
        </a>
      </div>
    </main>
  );
}
