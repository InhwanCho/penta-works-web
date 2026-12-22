import type { HoursWindow } from "@/lib/site-operating-hours";
export function windowLabel(v: HoursWindow) {
  return v.closed
    ? "휴무"
    : v.allDay
      ? "24시간"
      : (v.start?.slice(0, 5) || "—") + "–" + (v.end?.slice(0, 5) || "—");
}
