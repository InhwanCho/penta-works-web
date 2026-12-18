import { Children, isValidElement, type ReactNode } from "react";
import GuideNav from "./guide-nav";

export default function LegalPage({
  title,
  description,
  effectiveDate,
  children,
}: {
  title: string;
  description: string;
  effectiveDate: string;
  children: ReactNode;
}) {
  const sections = Children.toArray(children).map((section, i) => {
    const heading = isValidElement<{ children: ReactNode }>(section)
      ? Children.toArray(section.props.children)[0]
      : null;
    return {
      id: "article-" + (i + 1),
      label: isValidElement<{ children: ReactNode }>(heading)
        ? heading.props.children
        : i + 1,
      section,
    };
  });
  const toc = (
    <nav aria-label="조항 바로가기">
      {sections.map(({ id, label }) => (
        <a
          key={id}
          href={"#" + id}
        >
          {label}
        </a>
      ))}
    </nav>
  );
  return (
    <main
      className="guide"
      id="guide-top"
    >
      <div className="guide-inner">
        <GuideNav />
        <header>
          <small>
            시행일{" "}
            <time dateTime={effectiveDate}>
              {effectiveDate.replaceAll("-", ". ")}
            </time>
          </small>
          <h1>{title}</h1>
          <p>{description}</p>
        </header>
        <div className="guide-document">
          <aside>
            <strong>목차</strong>
            {toc}
          </aside>
          <details>
            <summary>목차 보기</summary>
            {toc}
          </details>
          <article>
            {sections.map(({ id, section }) => (
              <div
                key={id}
                id={id}
              >
                {section}
              </div>
            ))}
            <a href="#guide-top">맨 위로 ↑</a>
          </article>
        </div>
      </div>
    </main>
  );
}
