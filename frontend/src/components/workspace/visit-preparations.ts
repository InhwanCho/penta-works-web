import type { Preparation, WorkSchedule } from "./workspace-data";

type Visit = Pick<
  WorkSchedule,
  "id" | "siteId" | "targetKind" | "personalKind" | "startAt" | "endAt"
>;
export function nextVisits(
  schedules: Visit[],
  items: Preparation[],
  now: string,
) {
  const bySite = new Map<string, Preparation[]>();
  for (const item of items) {
    if (!item.siteId) continue;
    const group = bySite.get(item.siteId) ?? [];
    group.push(item);
    bySite.set(item.siteId, group);
  }
  const nearest = new Map<string, Visit>();
  for (const s of schedules) {
    if (
      !s.siteId ||
      !bySite.has(s.siteId) ||
      s.targetKind === "GENERAL" ||
      s.personalKind === "leave" ||
      s.personalKind === "annual" ||
      s.endAt.slice(0, 16) < now
    )
      continue;
    const prev = nearest.get(s.siteId);
    // An undated-time automatic PM is a fallback for its day, after booked visits.
    const day = s.startAt.slice(0, 10);
    const previousDay = prev?.startAt.slice(0, 10);
    if (
      !prev ||
      day < previousDay! ||
      (day === previousDay &&
        ((s.id > 0 && prev.id < 0) ||
          (s.id > 0 === prev.id > 0 &&
            (s.startAt < prev.startAt ||
              (s.startAt === prev.startAt && s.id < prev.id)))))
    )
      nearest.set(s.siteId, s);
  }
  const today = now.slice(0, 10);
  const visits = new Map<number, { date: string; items: Preparation[] }>();
  const dates = new Set<string>();
  for (const [site, s] of nearest) {
    const group = bySite.get(site)!;
    if (!group.some((i) => !i.done)) continue;
    const date =
      s.startAt.slice(0, 10) < today ? today : s.startAt.slice(0, 10);
    visits.set(s.id, { date, items: group });
    dates.add(date);
  }
  return { visits, dates };
}
