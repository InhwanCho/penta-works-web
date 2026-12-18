"use client";
import Link from "@/components/common/app-link";
import { useAuth } from "@/components/provider/auth-provider";
import { usePathname } from "next/navigation";
import "./guide.css";

export default function GuideNav() {
  const { session } = useAuth();
  const path = usePathname();
  const links = [
    ["/about", "MReyes 소개"],
    ["/terms", "이용약관"],
    ["/privacy", "개인정보 처리방침"],
  ];
  if (session) links.push(["/privacy-requests", "개인정보 요청"]);
  return (
    <nav
      className="guide-nav"
      aria-label="서비스 안내"
    >
      {session && <Link href="/settings#service">‹ 설정으로</Link>}
      <div>
        {links.map(([href, title]) => (
          <Link
            key={href}
            href={href}
            aria-current={path === href ? "page" : undefined}
          >
            {title}
          </Link>
        ))}
      </div>
    </nav>
  );
}
