const koreanDate = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Seoul", year: "numeric", month: "2-digit", day: "2-digit" });

/** Weekday and calendar-day difference in Korea, independent of browser time zone. */
export function relativeDayLabel(value: string, now = new Date()): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(value);
  if (!match) return "";
  const parts = koreanDate.formatToParts(now);
  const part = (key: string) => Number(parts.find(p => p.type === key)?.value);
  const day = Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
  const today = Date.UTC(part("year"), part("month") - 1, part("day"));
  const days = Math.round((today - day) / 86_400_000);
  const weekday = "일월화수목금토"[new Date(day).getUTCDay()];
  const age = days === 0 ? "오늘" : days > 0 ? `${days}일 전` : `${-days}일 후`;
  return `(${weekday}) (${age})`;
}

const koreanWeekday = new Intl.DateTimeFormat("ko-KR", { timeZone: "Asia/Seoul", weekday: "short" });

/** A date-only string represents the recorded calendar day. Instants use Seoul time. */
export function weekdayLabel(value: string | Date): string {
  const date = value instanceof Date ? value : new Date(value + "T00:00:00+09:00");
  return Number.isNaN(date.getTime()) ? "" : `(${koreanWeekday.format(date)})`;
}

export function withWeekday(value?: string | null, label = value): string {
  if (!value) return "";
  const weekday = weekdayLabel(value);
  return weekday ? `${label} ${weekday}` : value;
}

export function koreanTimestamp(value: string | number): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  return `${koreanDate.format(date)} ${weekdayLabel(date)} ${date.toLocaleTimeString("en-GB", { timeZone: "Asia/Seoul", hourCycle: "h23" })}`;
}
