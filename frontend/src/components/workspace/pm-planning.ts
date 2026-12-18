import type { WorkSchedule } from "./workspace-data";

export function hospitalVisits(rows: WorkSchedule[], now: string) {
  return rows.filter(
    (s) =>
      s.siteId &&
      s.targetKind !== "GENERAL" &&
      s.personalKind !== "annual" &&
      s.personalKind !== "leave" &&
      s.endAt.slice(0, 16) >= now,
  );
}

export function linkedPmDates(visits: WorkSchedule[]) {
  return new Set(
    visits
      .filter((s) => s.serviceType === "PM" && s.pmDue)
      .map((s) => s.siteId + ":" + s.pmDue),
  );
}
